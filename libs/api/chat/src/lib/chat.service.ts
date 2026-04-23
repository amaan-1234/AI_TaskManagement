import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@org/shared/utils';
import { RagService } from '@org/ai/rag';
import { IntentsService } from '@org/ai/intents';
import { TasksService } from '@org/api/tasks';
import { AuthUser, ChatIntent } from '@org/shared/types';

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rag: RagService,
    private readonly intents: IntentsService,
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
    const messages = await this.prisma.chatMessage.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });

    return messages.map((m) => ({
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
        },
      });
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

    yield* this.rag.streamAnswer(message, user, history, sessionId);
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
        const confirmMsg = `Created task: **"${task.title}"** (ID: \`${task.id}\`)`;
        await this.prisma.chatMessage.create({
          data: { sessionId, role: 'assistant', content: confirmMsg },
        });
        return { task, message: confirmMsg };
      }
      case ChatIntent.UPDATE_TASK: {
        const { taskId, ...rest } = params as { taskId: string };
        const task = await this.tasks.update(taskId, rest as Parameters<typeof this.tasks.update>[1], user);
        return { task, message: `Updated task \`${taskId}\`.` };
      }
      case ChatIntent.DELETE_TASK: {
        const { taskId } = params as { taskId: string };
        await this.tasks.remove(taskId, user);
        return { message: `Deleted task \`${taskId}\`.` };
      }
      default:
        throw new NotFoundException('Unknown intent');
    }
  }

  async getHistory(userId: string, limit = 20, before?: string) {
    const session = await this.prisma.chatSession.findFirst({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
    });

    if (!session) return { messages: [], meta: { total: 0 } };

    const where = {
      sessionId: session.id,
      ...(before ? { createdAt: { lt: new Date(before) } } : {}),
    };

    const [messages, total] = await Promise.all([
      this.prisma.chatMessage.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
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
