import { Test } from '@nestjs/testing';
import { ChatService } from './chat.service';
import { PrismaService } from '@org/shared/utils';
import { RagService } from '@org/ai/rag';
import { IntentsService } from '@org/ai/intents';
import { TasksService } from '@org/api/tasks';
import { InsightsService } from '@org/ai/insights';
import { ChatIntent } from '@org/shared/types';

describe('ChatService', () => {
  let service: ChatService;
  let mockPrisma: any;
  let mockRag: any;
  let mockIntents: any;
  let mockTasks: any;

  const mockUser = { id: 'u1', email: 'a@b.com', orgId: 'o1', role: 'ADMIN' } as any;

  beforeEach(async () => {
    mockPrisma = {
      chatSession: { findFirst: jest.fn(), create: jest.fn(), findMany: jest.fn() },
      chatMessage: { findMany: jest.fn(), create: jest.fn(), count: jest.fn(), deleteMany: jest.fn() },
      task: { findFirst: jest.fn(), findMany: jest.fn() },
      $queryRaw: jest.fn(),
    };

    mockRag = {
      streamAnswer: jest.fn(),
    };

    mockIntents = {
      classify: jest.fn(),
    };

    mockTasks = {
      create: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
    };

    const module = await Test.createTestingModule({
      providers: [
        ChatService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RagService, useValue: mockRag },
        { provide: IntentsService, useValue: mockIntents },
        { provide: InsightsService, useValue: { generateStandupReport: jest.fn() } },
        { provide: TasksService, useValue: mockTasks },
      ],
    }).compile();

    service = module.get(ChatService);
  });

  describe('getOrCreateSession', () => {
    it('should return existing session', async () => {
      mockPrisma.chatSession.findFirst.mockResolvedValue({ id: 's1', userId: 'u1' });
      const session = await service.getOrCreateSession('u1', 'o1', 's1');
      expect(session.id).toBe('s1');
    });

    it('should create new session when none exists', async () => {
      mockPrisma.chatSession.findFirst.mockResolvedValue(null);
      mockPrisma.chatSession.create.mockResolvedValue({ id: 's2', userId: 'u1' });
      const session = await service.getOrCreateSession('u1', 'o1', 's1');
      expect(session.id).toBe('s2');
    });
  });

  describe('streamResponse', () => {
    it('should stream intent confirmation when requires confirmation', async () => {
      mockPrisma.chatMessage.findMany.mockResolvedValue([]);
      mockIntents.classify.mockResolvedValue({
        intent: ChatIntent.CREATE_TASK,
        requiresConfirmation: true,
        confirmationMessage: 'Create task "Test"? Confirm?',
        params: { title: 'Test' },
      });
      mockPrisma.chatMessage.create.mockResolvedValue({});

      const chunks: any[] = [];
      for await (const chunk of service.streamResponse('create task Test', mockUser, 's1')) {
        chunks.push(chunk);
      }
      expect(chunks[0].type).toBe('token');
      expect(chunks[0].data).toContain('Confirm');
      expect(chunks[1].type).toBe('intent');
    });

    it('should fall through to RAG for query intent', async () => {
      mockPrisma.chatMessage.findMany.mockResolvedValue([]);
      mockIntents.classify.mockResolvedValue({
        intent: ChatIntent.QUERY,
        requiresConfirmation: false,
      });

      async function* mockStream() {
        yield { type: 'token' as const, data: 'Answer' };
        yield { type: 'sources' as const, data: [] };
      }
      mockRag.streamAnswer.mockReturnValue(mockStream());

      const chunks: any[] = [];
      for await (const chunk of service.streamResponse('what tasks are overdue?', mockUser, 's1')) {
        chunks.push(chunk);
      }
      expect(chunks[0].type).toBe('token');
      expect(mockRag.streamAnswer).toHaveBeenCalled();
    });

    it('should execute pending delete when user sends a natural confirmation', async () => {
      const tid = '550e8400-e29b-41d4-a716-446655440000';
      mockPrisma.chatMessage.findMany.mockImplementation((args: { orderBy?: { createdAt: string } }) => {
        if (args.orderBy?.createdAt === 'desc') {
          return Promise.resolve([
            {
              role: 'assistant',
              content: 'Confirm delete?',
              sources: {
                intent: ChatIntent.DELETE_TASK,
                params: { taskId: tid },
              },
            },
          ]);
        }
        return Promise.resolve([]);
      });
      mockIntents.classify.mockResolvedValue({
        intent: ChatIntent.QUERY,
        requiresConfirmation: false,
      });
      mockPrisma.task.findFirst.mockResolvedValue({
        id: tid,
        title: 'My task',
        status: 'TODO',
        priority: 'HIGH',
        description: null,
        assigneeId: null,
        dueDate: null,
        category: null,
        tags: [],
      });
      mockTasks.remove.mockResolvedValue(undefined);
      mockPrisma.chatMessage.create.mockResolvedValue({});

      const chunks: unknown[] = [];
      for await (const chunk of service.streamResponse('yes please', mockUser, 's1')) {
        chunks.push(chunk);
      }

      expect(chunks.some((c: any) => c.type === 'mutated')).toBe(true);
      expect(chunks.some((c: any) => c.type === 'token' && String(c.data).includes('Deleted'))).toBe(true);
      expect(mockTasks.remove).toHaveBeenCalledWith(tid, mockUser);
    });
  });

  describe('executeMutation', () => {
    it('should create task for CREATE_TASK intent', async () => {
      mockTasks.create.mockResolvedValue({ id: 't1', title: 'New task' });
      mockPrisma.chatMessage.create.mockResolvedValue({});

      const result = await service.executeMutation(
        ChatIntent.CREATE_TASK,
        { title: 'New task' } as any,
        mockUser,
        's1',
      );
      expect(result.message).toContain('Created task');
    });

    it('should delete task for DELETE_TASK intent', async () => {
      const tid = '550e8400-e29b-41d4-a716-446655440099';
      mockPrisma.task.findFirst.mockResolvedValue({
        id: tid,
        title: 'T',
        status: 'TODO',
        priority: 'HIGH',
        description: null,
        assigneeId: null,
        dueDate: null,
        category: null,
        tags: [],
      });
      mockTasks.remove.mockResolvedValue(undefined);
      const result = await service.executeMutation(
        ChatIntent.DELETE_TASK,
        { taskId: tid } as any,
        mockUser,
        's1',
      );
      expect(result.message).toContain('Deleted');
    });
  });

  describe('getHistory', () => {
    it('should return empty when no session exists', async () => {
      mockPrisma.chatSession.findFirst.mockResolvedValue(null);
      const result = await service.getHistory('u1');
      expect(result.messages).toEqual([]);
    });
  });

  describe('clearHistory', () => {
    it('should delete all messages for user sessions', async () => {
      mockPrisma.chatSession.findMany.mockResolvedValue([{ id: 's1' }, { id: 's2' }]);
      mockPrisma.chatMessage.deleteMany.mockResolvedValue({ count: 5 });
      await service.clearHistory('u1');
      expect(mockPrisma.chatMessage.deleteMany).toHaveBeenCalledWith({
        where: { sessionId: { in: ['s1', 's2'] } },
      });
    });
  });
});
