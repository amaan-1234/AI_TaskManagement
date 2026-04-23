import { Test } from '@nestjs/testing';
import { AutoTaggingService } from './auto-tagging.service';
import { PrismaService } from '@org/shared/utils';
import { ConfigService } from '@nestjs/config';

jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    chat: { completions: { create: jest.fn() } },
  })),
}));

describe('AutoTaggingService', () => {
  let service: AutoTaggingService;
  let prisma: jest.Mocked<any>;
  let mockCreate: jest.Mock;

  beforeEach(async () => {
    prisma = {
      task: { findMany: jest.fn().mockResolvedValue([]) },
      aiTaggingFeedback: { create: jest.fn(), findMany: jest.fn() },
    };

    const module = await Test.createTestingModule({
      providers: [
        AutoTaggingService,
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

    service = module.get(AutoTaggingService);
    mockCreate = (service as any).openai.chat.completions.create;
  });

  afterEach(() => {
    delete process.env['FEATURE_AUTO_TAGGING'];
  });

  it('should return null when feature flag is off', async () => {
    process.env['FEATURE_AUTO_TAGGING'] = 'false';
    const result = await service.suggest('Task title', undefined, 'o1');
    expect(result).toBeNull();
  });

  it('should return suggestions for valid JSON response', async () => {
    process.env['FEATURE_AUTO_TAGGING'] = 'true';
    mockCreate.mockResolvedValue({
      choices: [{
        message: {
          content: '{"category":"Work","priority":"HIGH","tags":["backend"],"effortEstimate":"Medium","confidence":0.85}',
        },
      }],
    });
    const result = await service.suggest('Fix API bug', 'Database connection issue', 'o1');
    expect(result).toEqual({
      category: 'Work',
      priority: 'HIGH',
      tags: ['backend'],
      effortEstimate: 'Medium',
      confidence: 0.85,
    });
  });

  it('should return null for malformed JSON', async () => {
    process.env['FEATURE_AUTO_TAGGING'] = 'true';
    mockCreate.mockResolvedValue({
      choices: [{ message: { content: 'Not valid JSON at all' } }],
    });
    const result = await service.suggest('Task', undefined, 'o1');
    expect(result).toBeNull();
  });

  it('should return null on error', async () => {
    process.env['FEATURE_AUTO_TAGGING'] = 'true';
    mockCreate.mockRejectedValue(new Error('API error'));
    const result = await service.suggest('Task', undefined, 'o1');
    expect(result).toBeNull();
  });
});
