import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, TaskStatus, TaskPriority } from '@prisma/client';
import { randomUUID } from 'crypto';
import { isConfirmationMessage, PrismaService } from '@org/shared/utils';
import { RagService } from '@org/ai/rag';
import { IntentsService, IntentResult } from '@org/ai/intents';
import { InsightsService } from '@org/ai/insights';
import { TasksService } from '@org/api/tasks';
import { AuthUser, ChatIntent } from '@org/shared/types';

interface UndoEntry {
  type: 'UPDATE' | 'DELETE';
  taskId: string;
  orgId: string;
  /** Full pre-mutation task fields we can restore */
  snapshot: Record<string, unknown>;
  expiresAt: number;
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  /** In-memory undo store keyed by token UUID. Entries auto-expire after 15s. */
  private readonly undoStore = new Map<string, UndoEntry>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly rag: RagService,
    private readonly intents: IntentsService,
    private readonly insights: InsightsService,
    private readonly tasks: TasksService,
  ) { }

  async getOrCreateSession(userId: string, orgId: string, sessionId?: string) {
    if (sessionId) {
      const session = await this.prisma.chatSession.findFirst({
        where: { id: sessionId, userId },
      });
      if (session) return session;
    }
    return this.prisma.chatSession.create({ data: { userId, orgId } });
  }

  async getConversationHistory(sessionId: string, currentMessage?: string) {
    const LEGACY_PREFIX = '⚠️ Intent detection is temporarily unavailable. Answering as a general query.\n\n';

    const cleanContent = (content: string | null): string => {
      if (!content) return '';
      return content.startsWith(LEGACY_PREFIX)
        ? content.slice(LEGACY_PREFIX.length).trimStart()
        : content;
    };

    // Always filter by sessionId (user scoping is enforced at session creation).
    const allMessages = await this.prisma.chatMessage.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, role: true, content: true, createdAt: true },
    });

    if (allMessages.length === 0) return [];

    // After 20 turns, compress the oldest half into a single summary message so
    // the context window stays bounded without losing important older context.
    if (allMessages.length > 20) {
      await this.compressOldHistory(sessionId, allMessages as Array<{ id: string; role: string; content: string | null; createdAt: Date }>);
      // Re-fetch after compression
      const refreshed = await this.prisma.chatMessage.findMany({
        where: { sessionId },
        orderBy: { createdAt: 'asc' },
        select: { id: true, role: true, content: true },
      });
      return refreshed.map((m: { role: string; content: string | null }) => ({
        role: m.role as 'user' | 'assistant',
        content: cleanContent(m.content),
      }));
    }

    const total = allMessages.length;
    // Last 6 turns (12 messages = 6 user+assistant pairs)
    const recentWindow = allMessages.slice(Math.max(0, total - 12));
    const olderMessages = allMessages.slice(0, Math.max(0, total - 12));

    type MsgRow = { id: string; role: string; content: string | null; createdAt: Date };
    let semanticOlder: MsgRow[] = [];
    if (olderMessages.length > 0 && currentMessage && currentMessage.length > 0) {
      const queryTerms = new Set(
        currentMessage.toLowerCase().split(/\W+/).filter((t: string) => t.length > 3),
      );
      semanticOlder = olderMessages
        .map((m: MsgRow) => ({
          ...m,
          score: [...queryTerms].filter((t: string) => cleanContent(m.content).toLowerCase().includes(t)).length,
        }))
        .filter((m: MsgRow & { score: number }) => m.score > 0)
        .sort((a: MsgRow & { score: number }, b: MsgRow & { score: number }) => b.score - a.score)
        .slice(0, 4);
    }

    const recentIds = new Set(recentWindow.map((m: MsgRow) => m.id));
    const combined = [
      ...semanticOlder.filter((m: MsgRow) => !recentIds.has(m.id)),
      ...recentWindow,
    ];

    return combined.map((m: { role: string; content: string | null }) => ({
      role: m.role as 'user' | 'assistant',
      content: cleanContent(m.content),
    }));
  }

  private async compressOldHistory(
    sessionId: string,
    messages: Array<{ id: string; role: string; content: string | null; createdAt: Date }>,
  ): Promise<void> {
    // Keep last 12 messages intact; summarise everything before that
    const cutoff = messages.length - 12;
    if (cutoff <= 0) return;

    const toCompress = messages.slice(0, cutoff);
    const summary = toCompress
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${(m.content ?? '').slice(0, 200)}`)
      .join('\n');

    const summaryMessage = `[Conversation summary — earlier context]\n${summary}`;

    // Delete the compressed messages and insert a single summary placeholder
    await this.prisma.chatMessage.deleteMany({
      where: { id: { in: toCompress.map((m) => m.id) } },
    });
    await this.prisma.chatMessage.create({
      data: { sessionId, role: 'assistant', content: summaryMessage },
    });
  }

  private extractRecentTaskId(history: Array<{ role: string; content: string }>): string | undefined {
    const uuidRe = /\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i;
    for (const msg of [...history].reverse()) {
      const match = msg.content?.match(uuidRe);
      if (match) return match[1];
    }
    return undefined;
  }

  private async resolveTaskId(shortOrFullId: string, orgId: string): Promise<string | undefined> {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shortOrFullId)) {
      return shortOrFullId;
    }
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM tasks WHERE org_id = ${orgId}::uuid AND id::text LIKE ${shortOrFullId + '%'} LIMIT 1
    `;
    return rows[0]?.id;
  }

  private async resolveTaskFromParams(
    params: { taskId?: string; taskTitle?: string },
    user: AuthUser,
    sessionId: string,
  ): Promise<{ resolvedId?: string; message?: string }> {
    const { taskId: rawTaskId, taskTitle } = params;
    let resolvedId = rawTaskId;

    if (!resolvedId && taskTitle) {
      const matches = await this.prisma.task.findMany({
        where: { title: { contains: taskTitle, mode: 'insensitive' }, orgId: user.orgId },
        select: { id: true, title: true },
        take: 5,
      });

      if (matches.length === 0) {
        const errMsg = `Could not find a task matching **"${taskTitle}"**. Please check the task name.`;
        await this.prisma.chatMessage.create({ data: { sessionId, role: 'assistant', content: errMsg } });
        return { message: errMsg };
      }

      if (matches.length > 1) {
        const list = matches.map((t: { id: string; title: string }, i: number) => `${i + 1}. **"${t.title}"** (\`${t.id}\`)`).join('\n');
        const disambigMsg = `Found ${matches.length} tasks matching **"${taskTitle}"**:\n${list}\n\nPlease be more specific — use the full title or task ID.`;
        await this.prisma.chatMessage.create({ data: { sessionId, role: 'assistant', content: disambigMsg } });
        return { message: disambigMsg };
      }

      resolvedId = matches[0].id;
    }

    if (!resolvedId) {
      throw new NotFoundException('No taskId or taskTitle provided');
    }

    resolvedId = (await this.resolveTaskId(resolvedId, user.orgId)) ?? resolvedId;
    return { resolvedId };
  }

  private checkDirectPronouns(message: string, taskId: string): IntentResult | null {
    const STATUS_MAP: Record<string, string> = {
      'to do': 'TODO', todo: 'TODO', 'in progress': 'IN_PROGRESS',
      'in review': 'IN_REVIEW', done: 'DONE', completed: 'DONE', blocked: 'BLOCKED',
    };
    const PRIORITY_MAP: Record<string, string> = {
      critical: 'CRITICAL', high: 'HIGH', medium: 'MEDIUM', low: 'LOW',
    };

    const statusMatch = message.match(
      /(?:move|mark|set|update|change|put|transition)\s+(?:this|it|the)?\s*(?:task)?\s*(?:to|as|into)\s+(to do|todo|in progress|in review|done|completed|blocked)/i,
    );
    if (statusMatch) {
      const status = STATUS_MAP[statusMatch[1].toLowerCase()];
      if (status) {
        return {
          intent: ChatIntent.UPDATE_TASK,
          params: { taskId, status },
          requiresConfirmation: true,
          confirmationMessage: `I'll set the status to **${status.replace(/_/g, ' ')}**. Confirm?`,
        };
      }
    }

    const priorityMatch = message.match(
      /(?:set|change|update|make|mark)\s+(?:this|it|the)?\s*(?:task)?\s*(?:priority\s+)?(?:to|as)\s+(critical|high|medium|low)/i,
    );
    if (priorityMatch) {
      const priority = PRIORITY_MAP[priorityMatch[1].toLowerCase()];
      if (priority) {
        return {
          intent: ChatIntent.UPDATE_TASK,
          params: { taskId, priority },
          requiresConfirmation: true,
          confirmationMessage: `I'll set the priority to **${priority}**. Confirm?`,
        };
      }
    }

    return null;
  }

  async *streamResponse(message: string, user: AuthUser, sessionId: string) {
    const history = await this.getConversationHistory(sessionId, message);
    const recentTaskId = this.extractRecentTaskId(history);

    // Fast path: pronoun-based update, bypass LLM entirely.
    if (recentTaskId) {
      const direct = this.checkDirectPronouns(message, recentTaskId);
      if (direct) {
        yield { type: 'token' as const, data: direct.confirmationMessage! };
        yield { type: 'intent' as const, data: JSON.stringify({ intent: direct.intent, params: direct.params }) };
        await this.prisma.chatMessage.create({ data: { sessionId, role: 'user', content: message } });
        await this.prisma.chatMessage.create({
          data: {
            sessionId, role: 'assistant', content: direct.confirmationMessage!,
            sources: JSON.parse(JSON.stringify({ intent: direct.intent, params: direct.params ?? {} })),
          },
        });
        return;
      }
    }

    const intentResult = await this.intents.classify(message, { recentTaskId });

    // Resolve hallucinated taskIds from history context.
    if (
      (intentResult.intent === ChatIntent.UPDATE_TASK || intentResult.intent === ChatIntent.DELETE_TASK) &&
      intentResult.requiresConfirmation &&
      intentResult.params
    ) {
      const p = intentResult.params as Record<string, unknown>;
      let llmTaskId = p['taskId'] as string | undefined;

      if (llmTaskId && !p['taskTitle']) {
        const fullId = await this.resolveTaskId(llmTaskId, user.orgId);
        if (fullId) {
          p['taskId'] = fullId;
          llmTaskId = fullId;
        } else {
          // LLM hallucinated a title into the taskId field
          p['taskTitle'] = llmTaskId;
          delete p['taskId'];
          llmTaskId = undefined;
        }
      }

      if (llmTaskId) {
        const exists = await this.prisma.task.findFirst({
          where: { id: llmTaskId, orgId: user.orgId },
          select: { id: true, title: true },
        });

        if (!exists) {
          if (recentTaskId) {
            const real = await this.prisma.task.findFirst({
              where: { id: recentTaskId, orgId: user.orgId },
              select: { id: true, title: true },
            });
            if (real) {
              p['taskId'] = real.id;
              intentResult.confirmationMessage = intentResult.intent === ChatIntent.UPDATE_TASK
                ? `I'll update task **"${real.title}"**. Confirm?`
                : `⚠️ I'll permanently delete task **"${real.title}"**. This cannot be undone. Confirm?`;
            }
          } else {
            yield { type: 'token' as const, data: "I'm not sure which task you're referring to. Please mention the task name." };
            return;
          }
        }
      }
    }

    if (intentResult.requiresConfirmation) {
      yield { type: 'token' as const, data: intentResult.confirmationMessage! };
      yield { type: 'intent' as const, data: JSON.stringify({ intent: intentResult.intent, params: intentResult.params }) };

      await this.prisma.chatMessage.create({ data: { sessionId, role: 'user', content: message } });
      await this.prisma.chatMessage.create({
        data: {
          sessionId,
          role: 'assistant',
          content: intentResult.confirmationMessage!,
          sources: { intent: intentResult.intent, params: intentResult.params ?? {} },
        },
      });
      return;
    }

    // Immediately execute non-confirmation mutations (CREATE_TASK).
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
      yield { type: 'mutated' as const, data: '' };
      return;
    }

    if (isConfirmationMessage(message)) {
      const lastMessages = await this.prisma.chatMessage.findMany({
        where: { sessionId },
        orderBy: { createdAt: 'desc' },
        take: 5,
      });

      for (const msg of lastMessages) {
        if (msg.role === 'assistant' && msg.content) {
          try {
            const sources = msg.sources as unknown as string;
            if (sources) {
              const parsed = typeof sources === 'string' ? JSON.parse(sources) : sources;
              if (parsed?.intent && parsed?.params) {
                const result = await this.executeMutation(parsed.intent as ChatIntent, parsed.params, user, sessionId);
                yield { type: 'token' as const, data: result.message };
                if (result.undoToken) {
                  yield { type: 'undo' as const, data: JSON.stringify({ token: result.undoToken, description: result.undoDescription ?? '' }) };
                }
                yield { type: 'mutated' as const, data: '' };
                return;
              }
            }
          } catch {
            // not intent data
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

    const filterContext = await this.buildQueryFilterContext(intentResult.params, user);
    yield* this.rag.streamAnswer(message, user, history, sessionId, filterContext);
  }

  async executeMutation(
    intent: ChatIntent,
    params: Record<string, unknown>,
    user: AuthUser,
    sessionId: string,
  ): Promise<{ message: string; task?: unknown; undoToken?: string; undoDescription?: string }> {
    switch (intent) {
      case ChatIntent.CREATE_TASK: {
        const task = await this.tasks.create(params as unknown as Parameters<typeof this.tasks.create>[0], user);
        const recurrenceNote = task.recurrence ? ` · Repeats **${task.recurrence}**` : '';
        const confirmMsg = `Created task: **"${task.title}"** (ID: \`${task.id}\`)${recurrenceNote}`;
        await this.prisma.chatMessage.create({ data: { sessionId, role: 'assistant', content: confirmMsg } });
        return { task, message: confirmMsg };
      }

      case ChatIntent.UPDATE_TASK: {
        const { taskId: rawTaskId, taskTitle, ...rest } = params as { taskId?: string; taskTitle?: string };
        const { resolvedId, message } = await this.resolveTaskFromParams({ taskId: rawTaskId, taskTitle }, user, sessionId);

        if (message) return { message };
        if (!resolvedId) throw new NotFoundException('Task could not be resolved');

        // Snapshot pre-update state for undo
        const before = await this.prisma.task.findFirst({
          where: { id: resolvedId, orgId: user.orgId },
          select: { id: true, status: true, priority: true, title: true, assigneeId: true, dueDate: true, description: true },
        });

        const task = await this.tasks.update(resolvedId, rest as Parameters<typeof this.tasks.update>[1], user);
        const fieldSummary = Object.entries(rest).map(([k, v]) => `${k}: **${v}**`).join(', ');
        const updateMsg = `Updated task **"${task.title}"** — ${fieldSummary}.`;
        await this.prisma.chatMessage.create({ data: { sessionId, role: 'assistant', content: updateMsg } });

        // Register undo: restore previous field values
        let undoToken: string | undefined;
        if (before) {
          undoToken = randomUUID();
          const snapshot: Record<string, unknown> = {};
          for (const key of Object.keys(rest)) {
            snapshot[key] = (before as Record<string, unknown>)[key];
          }
          this.registerUndo(undoToken, { type: 'UPDATE', taskId: resolvedId, orgId: user.orgId, snapshot });
        }

        return { task, message: updateMsg, undoToken, undoDescription: `Undo update of "${task.title}"` };
      }

      case ChatIntent.DELETE_TASK: {
        const { taskId: rawTaskId, taskTitle } = params as { taskId?: string; taskTitle?: string };
        const { resolvedId, message } = await this.resolveTaskFromParams({ taskId: rawTaskId, taskTitle }, user, sessionId);

        if (message) return { message };
        if (!resolvedId) throw new NotFoundException('Task could not be resolved');

        const taskId = resolvedId;

        // Snapshot full task before deletion
        const before = await this.prisma.task.findFirst({
          where: { id: taskId, orgId: user.orgId },
          select: { id: true, title: true, status: true, priority: true, description: true, assigneeId: true, dueDate: true, category: true, tags: true },
        });

        await this.tasks.remove(taskId, user);
        const deleteMsg = `Deleted task **"${before?.title ?? taskId}"**.`;
        await this.prisma.chatMessage.create({ data: { sessionId, role: 'assistant', content: deleteMsg } });

        // Undo for delete = re-create the task
        let undoToken: string | undefined;
        if (before) {
          undoToken = randomUUID();
          this.registerUndo(undoToken, { type: 'DELETE', taskId, orgId: user.orgId, snapshot: before as Record<string, unknown> });
        }

        return { message: deleteMsg, undoToken, undoDescription: `Undo deletion of "${before?.title ?? taskId}"` };
      }

      default:
        throw new NotFoundException('Unknown intent');
    }
  }

  private registerUndo(token: string, entry: Omit<UndoEntry, 'expiresAt'>) {
    const expiresAt = Date.now() + 15_000; // 15 seconds (10s UI + 5s network grace)
    this.undoStore.set(token, { ...entry, expiresAt });
    setTimeout(() => this.undoStore.delete(token), 15_000);
  }

  async undoMutation(token: string, user: AuthUser, sessionId: string) {
    const entry = this.undoStore.get(token);
    if (!entry) {
      return { message: 'Undo window has expired or action not found.' };
    }
    if (entry.expiresAt < Date.now()) {
      this.undoStore.delete(token);
      return { message: 'Undo window has expired.' };
    }
    if (entry.orgId !== user.orgId) {
      this.logger.warn(`Undo attempt by user ${user.id} for token owned by org ${entry.orgId}`);
      return { message: 'Not authorised to undo this action.' };
    }

    this.undoStore.delete(token);

    if (entry.type === 'UPDATE') {
      const task = await this.tasks.update(
        entry.taskId,
        entry.snapshot as Parameters<typeof this.tasks.update>[1],
        user,
      );
      const undoneMsg = `Reverted update on **"${task.title}"**.`;
      await this.prisma.chatMessage.create({ data: { sessionId, role: 'assistant', content: undoneMsg } });
      return { message: undoneMsg };
    }

    if (entry.type === 'DELETE') {
      // Recreate the deleted task
      const { id: _id, ...rest } = entry.snapshot as { id: string;[k: string]: unknown };
      const task = await this.tasks.create(rest as unknown as Parameters<typeof this.tasks.create>[0], user);
      const undoneMsg = `Restored deleted task **"${task.title}"**.`;
      await this.prisma.chatMessage.create({ data: { sessionId, role: 'assistant', content: undoneMsg } });
      return { message: undoneMsg };
    }

    return { message: 'Nothing to undo.' };
  }

  private async buildQueryFilterContext(params: unknown, user: AuthUser): Promise<string | undefined> {
    if (!params || typeof params !== 'object') return undefined;
    const p = params as Record<string, string | undefined>;

    const VALID_STATUSES = new Set(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'BLOCKED']);
    const VALID_PRIORITIES = new Set(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);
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
        .map((t: { id: string; title: string; status: string; priority: string }) =>
          `- [${t.id}] ${t.title} (${STATUS_LABELS[t.status] ?? t.status}, ${PRIORITY_LABELS[t.priority] ?? t.priority})`)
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
      where: { sessionId: { in: sessions.map((s: { id: string }) => s.id) } },
    });
  }
}
