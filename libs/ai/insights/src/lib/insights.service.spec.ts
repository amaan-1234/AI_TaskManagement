import { Test } from '@nestjs/testing';
import { InsightsService } from './insights.service';
import { PrismaService } from '@org/shared/utils';
import { ConfigService } from '@nestjs/config';

jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    chat: { completions: { create: jest.fn() } },
  })),
}));

describe('InsightsService', () => {
  let service: InsightsService;
  let prisma: jest.Mocked<any>;
  let mockCreate: jest.Mock;

  const mockUser = { id: 'u1', email: 'a@b.com', orgId: 'o1', role: 'ADMIN' } as any;

  beforeEach(async () => {
    prisma = {
      task: { findMany: jest.fn(), count: jest.fn() },
    };

    const module = await Test.createTestingModule({
      providers: [
        InsightsService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockReturnValue('test'),
            getOrThrow: jest.fn().mockReturnValue('test-key'),
          },
        },
      ],
    }).compile();

    service = module.get(InsightsService);
    mockCreate = (service as any).openai.chat.completions.create;
  });

  describe('generateStandupReport', () => {
    it('should return no-update message for empty tasks', async () => {
      prisma.task.findMany.mockResolvedValue([]);
      const result = await service.generateStandupReport(mockUser);
      expect(result).toContain('No tasks were updated');
    });

    it('should call LLM and return report', async () => {
      prisma.task.findMany.mockResolvedValue([
        { title: 'Task1', status: 'DONE', assignee: null, activity: [] },
      ]);
      mockCreate.mockResolvedValue({
        choices: [{ message: { content: '## Standup\n- Completed: Task1' } }],
      });
      const result = await service.generateStandupReport(mockUser);
      expect(result).toContain('Standup');
    });
  });

  describe('detectAnomalies (via getInsights)', () => {
    it('should detect stale tasks', async () => {
      prisma.task.count
        .mockResolvedValueOnce(3)  // stale in-progress
        .mockResolvedValueOnce(0)  // overdue
        .mockResolvedValueOnce(0); // blocked
      mockCreate.mockResolvedValue({
        choices: [{ message: { content: 'Focus on stale tasks' } }],
      });

      const insights = await service.getInsights(mockUser);
      const staleInsight = insights.find(i => i.message.includes('In Progress'));
      expect(staleInsight).toBeDefined();
      expect(staleInsight?.severity).toBe('warning');
    });

    it('should return empty when no anomalies', async () => {
      prisma.task.count.mockResolvedValue(0);
      const insights = await service.getInsights(mockUser);
      expect(insights).toEqual([]);
    });
  });
});
