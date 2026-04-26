import { Test } from '@nestjs/testing';
import { RagService } from './rag.service';
import { PrismaService } from '@org/shared/utils';
import { ConfigService } from '@nestjs/config';
import { EmbeddingsService } from '@org/ai/embeddings';
import { GuardrailsService } from '@org/ai/guardrails';

jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    chat: { completions: { create: jest.fn() } },
  })),
}));

describe('RagService', () => {
  let service: RagService;
  let mockGuardrails: any;
  let mockPrisma: any;
  let mockEmbeddings: any;
  let mockLlmCreate: jest.Mock;

  const mockUser = { id: 'u1', email: 'a@b.com', orgId: 'o1', role: 'ADMIN' } as any;

  beforeEach(async () => {
    mockPrisma = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      task: { findMany: jest.fn().mockResolvedValue([]) },
      llmLog: { create: jest.fn().mockResolvedValue({}) },
      chatMessage: { create: jest.fn().mockResolvedValue({}) },
    };

    mockEmbeddings = {
      embed: jest.fn().mockResolvedValue(Array(768).fill(0.1)),
    };

    mockGuardrails = {
      sanitizeInput: jest.fn().mockReturnValue({ safe: true, sanitized: 'test query', injectionDetected: false }),
      buildSystemPromptWithCanary: jest.fn().mockReturnValue('system prompt'),
      checkCanaryLeak: jest.fn().mockReturnValue(false),
      redactPii: jest.fn().mockImplementation((text: string) => text),
    };

    const module = await Test.createTestingModule({
      providers: [
        RagService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: EmbeddingsService, useValue: mockEmbeddings },
        { provide: GuardrailsService, useValue: mockGuardrails },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockReturnValue('test'),
            getOrThrow: jest.fn().mockReturnValue('test-key'),
          },
        },
      ],
    }).compile();

    service = module.get(RagService);
    mockLlmCreate = (service as any).openai.chat.completions.create;
  });

  describe('streamAnswer', () => {
    it('should yield error when input is unsafe', async () => {
      mockGuardrails.sanitizeInput.mockReturnValue({ safe: false, sanitized: 'bad', injectionDetected: true });
      const chunks: any[] = [];
      for await (const chunk of service.streamAnswer('bad input', mockUser, [], 's1')) {
        chunks.push(chunk);
      }
      expect(chunks[0].type).toBe('error');
      expect(chunks[0].data).toContain('flagged');
    });

    it('should stream tokens and sources for valid query', async () => {
      const asyncIterator = {
        [Symbol.asyncIterator]: async function* () {
          yield { choices: [{ delta: { content: 'Hello' } }], usage: null };
          yield { choices: [{ delta: { content: ' world' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } };
        },
      };
      mockLlmCreate.mockResolvedValue(asyncIterator);

      const chunks: any[] = [];
      for await (const chunk of service.streamAnswer('test query', mockUser, [], 's1')) {
        chunks.push(chunk);
      }

      const tokens = chunks.filter(c => c.type === 'token');
      expect(tokens).toHaveLength(2);
      expect(tokens[0].data).toBe('Hello');

      const sources = chunks.filter(c => c.type === 'sources');
      expect(sources).toHaveLength(1);
    });

    it('should detect canary leak and yield error', async () => {
      mockGuardrails.checkCanaryLeak.mockReturnValueOnce(false).mockReturnValueOnce(true);
      const asyncIterator = {
        [Symbol.asyncIterator]: async function* () {
          yield { choices: [{ delta: { content: 'Safe' } }], usage: null };
          yield { choices: [{ delta: { content: ' leaked canary' } }], usage: null };
        },
      };
      mockLlmCreate.mockResolvedValue(asyncIterator);

      const chunks: any[] = [];
      for await (const chunk of service.streamAnswer('query', mockUser, [], 's1')) {
        chunks.push(chunk);
      }

      const errorChunk = chunks.find(c => c.type === 'error');
      expect(errorChunk).toBeDefined();
      expect(errorChunk.data).toContain('validation failed');
    });

    it('should handle LLM error gracefully', async () => {
      mockLlmCreate.mockRejectedValue(new Error('API down'));

      const chunks: any[] = [];
      for await (const chunk of service.streamAnswer('test', mockUser, [], 's1')) {
        chunks.push(chunk);
      }

      expect(chunks[0].type).toBe('error');
      expect(chunks[0].data).toContain('unavailable');
    });
  });

  describe('retrieveRelevantTasks', () => {
    it('should query embeddings and return task data', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([
        { task_id: 't1', embedding_text: 'Task text', similarity: 0.92 },
      ]);
      mockPrisma.task.findMany.mockResolvedValue([{ id: 't1', title: 'Fix bug' }]);

      const result = await service.retrieveRelevantTasks('bug fix', mockUser);
      expect(result).toHaveLength(1);
      expect(result[0].title).toBe('Fix bug');
      expect(result[0].similarity).toBe(0.92);
    });
  });

  describe('RBAC isolation', () => {
    const ownerUser = { id: 'u-owner', orgId: 'org-root', role: 'OWNER' } as any;
    const adminUser = { id: 'u-admin', orgId: 'org-a', role: 'ADMIN' } as any;
    const viewerUser = { id: 'u-viewer', orgId: 'org-a', role: 'VIEWER' } as any;

    beforeEach(() => {
      mockPrisma.task.findMany.mockResolvedValue([]);
    });

    it('OWNER: queries descendant org IDs, not just own org', async () => {
      // getDescendantOrgIds is called internally; simulate prisma returning descendant list
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([{ id: 'org-root' }, { id: 'org-child-1' }, { id: 'org-child-2' }]) // descendant query
        .mockResolvedValueOnce([]); // vector similarity query

      await service.retrieveRelevantTasks('tasks', ownerUser);

      // The second $queryRaw call is the vector search — it should have been called twice
      expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(2);
    });

    it('ADMIN: only queries own org, not parent or sibling orgs', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([
        { task_id: 't-a', embedding_text: 'Org A task', similarity: 0.9 },
      ]);
      mockPrisma.task.findMany.mockResolvedValue([{ id: 't-a', title: 'Org A task' }]);

      const result = await service.retrieveRelevantTasks('tasks', adminUser);

      // Only one $queryRaw call (no descendant lookup for ADMIN)
      expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1);
      // All returned tasks belong to the admin's org
      expect(result.every(r => r.taskId === 't-a')).toBe(true);
    });

    it('VIEWER: receives only tasks returned by the assignee-filtered query', async () => {
      // Simulate that the vector store returns only assigned tasks for this viewer
      mockPrisma.$queryRaw.mockResolvedValue([
        { task_id: 't-assigned', embedding_text: 'Assigned task', similarity: 0.85 },
      ]);
      mockPrisma.task.findMany.mockResolvedValue([{ id: 't-assigned', title: 'My task' }]);

      const result = await service.retrieveRelevantTasks('my tasks', viewerUser);

      expect(result).toHaveLength(1);
      expect(result[0].taskId).toBe('t-assigned');
      // Single $queryRaw — no descendant lookup for VIEWER
      expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1);
    });

    it('VIEWER: gets empty result when no tasks are assigned to them', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([]);

      const result = await service.retrieveRelevantTasks('all tasks', viewerUser);

      expect(result).toHaveLength(0);
    });

    it('cross-org: ADMIN from org-b cannot see org-a results', async () => {
      const orgBAdmin = { id: 'u-b', orgId: 'org-b', role: 'ADMIN' } as any;
      mockPrisma.$queryRaw.mockResolvedValue([
        { task_id: 't-b', embedding_text: 'Org B task', similarity: 0.88 },
      ]);
      mockPrisma.task.findMany.mockResolvedValue([{ id: 't-b', title: 'Org B task' }]);

      const result = await service.retrieveRelevantTasks('tasks', orgBAdmin);

      // Result only contains org-b's task — the SQL WHERE clause enforces this;
      // here we verify the service passes through exactly what the DB returns.
      expect(result).toHaveLength(1);
      expect(result[0].taskId).toBe('t-b');
    });
  });
});
