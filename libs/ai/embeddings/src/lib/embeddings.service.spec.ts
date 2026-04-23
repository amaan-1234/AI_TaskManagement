import { Test } from '@nestjs/testing';
import { EmbeddingsService } from './embeddings.service';
import { PrismaService } from '@org/shared/utils';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    embeddings: { create: jest.fn() },
  })),
}));

describe('EmbeddingsService', () => {
  let service: EmbeddingsService;
  let mockEmbedCreate: jest.Mock;

  beforeEach(async () => {
    const prisma = {
      task: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      taskEmbedding: { findUnique: jest.fn() },
      $executeRaw: jest.fn(),
    };

    const module = await Test.createTestingModule({
      providers: [
        EmbeddingsService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, def?: any) => {
              if (key === 'EMBEDDING_MODEL') return 'nomic-embed-text';
              if (key === 'EMBEDDING_DIMENSIONS') return 768;
              return def ?? 'test';
            }),
            getOrThrow: jest.fn().mockReturnValue('test-key'),
          },
        },
      ],
    }).compile();

    service = module.get(EmbeddingsService);
    mockEmbedCreate = (service as any).openai.embeddings.create;
  });

  describe('embed', () => {
    it('should return embedding vector', async () => {
      const vector = Array(768).fill(0.1);
      mockEmbedCreate.mockResolvedValue({ data: [{ embedding: vector }] });
      const result = await service.embed('test text');
      expect(result).toHaveLength(768);
    });
  });

  describe('buildEmbeddingText', () => {
    it('should format task data into text', () => {
      const text = service.buildEmbeddingText({
        title: 'Fix bug',
        description: 'Database issue',
        category: 'Work',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        createdAt: new Date('2024-01-15'),
        tags: ['backend', 'urgent'],
        assignee: { name: 'John' },
        org: { name: 'Acme' },
        activity: [],
      });
      expect(text).toContain('[Title]: Fix bug');
      expect(text).toContain('[Category]: Work');
      expect(text).toContain('[Tags]: backend, urgent');
    });

    it('should omit null fields', () => {
      const text = service.buildEmbeddingText({
        title: 'Simple task',
        status: 'TODO',
        priority: 'LOW',
        createdAt: new Date('2024-01-15'),
        tags: [],
      });
      expect(text).not.toContain('[Description]');
      expect(text).not.toContain('[Category]');
      expect(text).not.toContain('[Tags]');
    });
  });
});
