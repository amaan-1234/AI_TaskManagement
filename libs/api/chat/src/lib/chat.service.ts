import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TaskStatus, TaskPriority } from '@prisma/client';
import { PrismaService } from '@org/shared/utils';
import { RagService } from '@org/ai/rag';
import { IntentsService } from '@org/ai/intents';
import { InsightsService } from '@org/ai/insights';
import { TasksService } from '@org/api/tasks';
import { AuthUser, ChatIntent } from '@org/shared/types';

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rag: RagService,
    private readonly intents: IntentsService,
    private readonly insights: InsightsService,
    private readonly tasks: TasksService,
  ) {}

  async getOrCreateSession(userId: string, orgId: string, sessionId?: string) {
    if (sessionId) {
      const session = await this.prisma.chatSession.findFirst({
        where: { id: sessionId, userId },
      });
      if (session) return session;
    }
    return this.prisma.chatSession.create({ data: { userId, orgId } });
  }

  async getConversationHistory(sessionId: string) {
    // Fetch exactly the window the LLM will receive (slice(-10) in streamAnswer)
    // to avoid fetching rows we immediately discard.
    const messages = await this.prisma.chatMessage.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    return messages
      .reverse() // restore chronological order for the LLM context
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }));
  }

  async *streamResponse(message: string, user: AuthUser, sessionId: string) {
    const history = await this.getConversationHistory(sessionId);

    const intentResult = await this.intents.classify(message);

    if (intentResult.requiresConfirmation) {
      yield { type: 'token' as const, data: intentResult.confirmationMessage! };
      yield { type: 'intent' as const, data: JSON.stringify({ intent: intentResult.intent, params: intentResult.params }) };

      await this.prisma.chatMessage.create({
        data: {
          sessionId,
          role: 'user',
          content: message,
        },
      });
      await this.prisma.chatMessage.create({
        data: {
          sessionId,
          role: 'assistant',
          content: intentResult.confirmationMessage!,
          // Store intent metadata so confirmation recovery can find it.
          sources: { intent: intentResult.intent, params: intentResult.params ?? {} },
        },
      });
      return;
    }

    // Immediately execute mutations that don't require confirmation (e.g. CREATE_TASK).
    const IMMEDIATE_INTENTS = new Set([ChatIntent.CREATE_TASK]);
    if (IMMEDIATE_INTENTS.has(intentResult.intent) && intentResult.params) {
      await this.prisma.chatMessage.create({ data: { sessionId, role: 'user', content: message } });
      const result = await this.executeMutation(
        intentResult.intent,
        intentResult.params as Record<string, unknown>,
        user,
        sessionId,
      );
      yield { type: 'token' as const, data: result.message };
      return;
    }

    const isConfirmation = /^(yes|confirm|ok|sure|go ahead|do it|proceed)$/i.test(message.trim());
    if (isConfirmation) {
      const lastMessages = await this.prisma.chatMessage.findMany({
        where: { sessionId },
        orderBy: { createdAt: 'desc' },
        take: 5,
      });

      // Look for the most recent assistant message that had intent metadata
      for (const msg of lastMessages) {
        if (msg.role === 'assistant' && msg.content) {
          try {
            const sources = msg.sources as unknown as string;
            if (sources) {
              const parsed = typeof sources === 'string' ? JSON.parse(sources) : sources;
              if (parsed?.intent && parsed?.params) {
                const result = await this.executeMutation(parsed.intent as ChatIntent, parsed.params, user, sessionId);
                yield { type: 'token' as const, data: result.message };
                return;
              }
            }
          } catch {
            // Not intent data, continue searching
          }
        }
      }
    }

    if (intentResult.intent === ChatIntent.STATUS_REPORT) {
      const report = await this.insights.generateStandupReport(user);
      await this.prisma.chatMessage.create({ data: { sessionId, role: 'user', content: message } });
      await this.prisma.chatMessage.create({ data: { sessionId, role: 'assistant', content: report } });
      yield { type: 'token' as const, data: report };
      return;
    }

    if (intentResult.intent === ChatIntent.UNKNOWN) {
      yield { type: 'token' as const, data: '⚠️ Intent detection is temporarily unavailable. Answering as a general query.\n\n' };
    }

    // When query_tasks extracted structured filters, pre-fetch matching tasks
    // and inject them as additional context so the LLM can filter accurately.
    const filterContext = await this.buildQueryFilterContext(intentResult.params, user);
    yield* this.rag.streamAnswer(message, user, history, sessionId, filterContext);
  }

  async executeMutation(
    intent: ChatIntent,
    params: Record<string, unknown>,
    user: AuthUser,
    sessionId: string,
  ) {
    switch (intent) {
      case ChatIntent.CREATE_TASK: {
        const task = await this.tasks.create(params as unknown as Parameters<typeof this.tasks.create>[0], user);
        const recurrenceNote = task.recurrence ? ` · Repeats **${task.recurrence}**` : '';
        const confirmMsg = `Created task: **"${task.title}"** (ID: \`${task.id}\`)${recurrenceNote}`;
        await this.prisma.chatMessage.create({
          data: { sessionId, role: 'assistant', content: confirmMsg },
        });
        return { task, message: confirmMsg };
      }
      case ChatIntent.UPDATE_TASK: {
        const { taskId, ...rest } = params as { taskId: string };
        const task = await this.tasks.update(taskId, rest as Parameters<typeof this.tasks.update>[1], user);
        const updateMsg = `Updated task \`${taskId}\`.`;
        await this.prisma.chatMessage.create({
          data: { sessionId, role: 'assistant', content: updateMsg },
        });
        return { task, message: updateMsg };
      }
      case ChatIntent.DELETE_TASK: {
        const { taskId } = params as { taskId: string };
        await this.tasks.remove(taskId, user);
        const deleteMsg = `Deleted task \`${taskId}\`.`;
        await this.prisma.chatMessage.create({
          data: { sessionId, role: 'assistant', content: deleteMsg },
        });
        return { message: deleteMsg };
      }
      default:
        throw new NotFoundException('Unknown intent');
    }
  }

  private async buildQueryFilterContext(params: unknown, user: AuthUser): Promise<string | undefined> {
    if (!params || typeof params !== 'object') return undefined;
    const p = params as Record<string, string | undefined>;
    if (!p['status'] && !p['priority'] && !p['assigneeId'] && !p['dateRange']) return undefined;

    const VALID_STATUSES = new Set(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'BLOCKED']);
    const VALID_PRIORITIES = new Set(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);

    // Human-readable labels — must match what embeddings.service.ts writes to embedding_text
    // so the LLM sees a consistent vocabulary across semantic context and filter context.
    const STATUS_LABELS: Record<string, string> = {
      TODO: 'To Do', IN_PROGRESS: 'In Progress', IN_REVIEW: 'In Review', DONE: 'Done', BLOCKED: 'Blocked',
    };
    const PRIORITY_LABELS: Record<string, string> = {
      CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low',
    };

    const where: Prisma.TaskWhereInput = { orgId: user.orgId };
    if (p['status'] && VALID_STATUSES.has(p['status'])) where.status = p['status'] as TaskStatus;
    if (p['priority'] && VALID_PRIORITIES.has(p['priority'])) where.priority = p['priority'] as TaskPriority;
    if (p['assigneeId']) where.assigneeId = p['assigneeId'];
    if (p['dateRange']) {
      const since = p['dateRange'] === 'last_week'
        ? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
        : p['dateRange'] === 'this_month'
          ? new Date(new Date().getFullYear(), new Date().getMonth(), 1)
          : null;
      if (since) where.updatedAt = { gte: since };
    }

    try {
      const tasks = await this.prisma.task.findMany({
        where,
        select: { id: true, title: true, status: true, priority: true },
        take: 20,
      });
      if (tasks.length === 0) return 'No tasks matched the specified filters.';
      return tasks
        .map((t) => `- [${t.id}] ${t.title} (${STATUS_LABELS[t.status] ?? t.status}, ${PRIORITY_LABELS[t.priority] ?? t.priority})`)
        .join('\n');
    } catch {
      return undefined;
    }
  }

  async getHistory(userId: string, limit = 20, sessionId?: string, before?: string) {
    const session = sessionId
      ? await this.prisma.chatSession.findFirst({ where: { id: sessionId, userId } })
      : await this.prisma.chatSession.findFirst({ where: { userId }, orderBy: { updatedAt: 'desc' } });

    if (!session) return { messages: [], meta: { total: 0 } };

    const where = { sessionId: session.id };
    const [messages, total] = await Promise.all([
      this.prisma.chatMessage.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        // ID-based cursor avoids skipping/duplicating messages with the same timestamp.
        cursor: before ? { id: before } : undefined,
        skip: before ? 1 : 0,
      }),
      this.prisma.chatMessage.count({ where }),
    ]);

    return { messages: messages.reverse(), meta: { total, sessionId: session.id } };
  }

  async clearHistory(userId: string) {
    const sessions = await this.prisma.chatSession.findMany({ where: { userId } });
    await this.prisma.chatMessage.deleteMany({
      where: { sessionId: { in: sessions.map((s) => s.id) } },
    });
  }
}
