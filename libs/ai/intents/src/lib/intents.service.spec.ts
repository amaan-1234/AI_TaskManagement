import { Test } from '@nestjs/testing';
import { IntentsService } from './intents.service';
import { ConfigService } from '@nestjs/config';
import { GuardrailsService } from '@org/ai/guardrails';
import { ChatIntent } from '@org/shared/types';

jest.mock('openai', () => {
  return {
    __esModule: true,
    default: jest.fn().mockImplementation(() => ({
      chat: {
        completions: {
          create: jest.fn(),
        },
      },
    })),
  };
});

describe('IntentsService', () => {
  let service: IntentsService;
  let mockCreate: jest.Mock;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        IntentsService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockReturnValue('test'),
            getOrThrow: jest.fn().mockReturnValue('test-key'),
          },
        },
        {
          provide: GuardrailsService,
          useValue: {
            validateToolCallParams: jest.fn().mockImplementation((_schema: any, params: any) => params),
          },
        },
      ],
    }).compile();

    service = module.get(IntentsService);
    mockCreate = (service as any).openai.chat.completions.create;
  });

  afterEach(() => {
    delete process.env['FEATURE_INTENT_DETECTION'];
  });

  it('should return QUERY when feature flag is off', async () => {
    process.env['FEATURE_INTENT_DETECTION'] = 'false';
    const result = await service.classify('create a task');
    expect(result.intent).toBe(ChatIntent.QUERY);
    expect(result.requiresConfirmation).toBe(false);
  });

  it('should classify as QUERY when no tool call returned', async () => {
    process.env['FEATURE_INTENT_DETECTION'] = 'true';
    mockCreate.mockResolvedValue({
      choices: [{ message: { content: 'Just a response', tool_calls: null } }],
    });
    const result = await service.classify('what tasks are overdue?');
    expect(result.intent).toBe(ChatIntent.QUERY);
  });

  it('should classify create_task and require confirmation', async () => {
    process.env['FEATURE_INTENT_DETECTION'] = 'true';
    mockCreate.mockResolvedValue({
      choices: [{
        message: {
          tool_calls: [{
            type: 'function',
            function: { name: 'create_task', arguments: JSON.stringify({ title: 'New task' }) },
          }],
        },
      }],
    });
    const result = await service.classify('Create a task called New task');
    expect(result.intent).toBe(ChatIntent.CREATE_TASK);
    expect(result.requiresConfirmation).toBe(true);
    expect(result.confirmationMessage).toContain('New task');
  });

  it('should classify update_task', async () => {
    process.env['FEATURE_INTENT_DETECTION'] = 'true';
    mockCreate.mockResolvedValue({
      choices: [{
        message: {
          tool_calls: [{
            type: 'function',
            function: { name: 'update_task', arguments: JSON.stringify({ taskId: '550e8400-e29b-41d4-a716-446655440000' }) },
          }],
        },
      }],
    });
    const result = await service.classify('update task 550e8400-e29b-41d4-a716-446655440000');
    expect(result.intent).toBe(ChatIntent.UPDATE_TASK);
    expect(result.requiresConfirmation).toBe(true);
  });

  it('should classify delete_task', async () => {
    process.env['FEATURE_INTENT_DETECTION'] = 'true';
    mockCreate.mockResolvedValue({
      choices: [{
        message: {
          tool_calls: [{
            type: 'function',
            function: { name: 'delete_task', arguments: JSON.stringify({ taskId: '550e8400-e29b-41d4-a716-446655440000' }) },
          }],
        },
      }],
    });
    const result = await service.classify('delete task 550e8400-e29b-41d4-a716-446655440000');
    expect(result.intent).toBe(ChatIntent.DELETE_TASK);
    expect(result.requiresConfirmation).toBe(true);
  });

  it('should fall back to QUERY on error', async () => {
    process.env['FEATURE_INTENT_DETECTION'] = 'true';
    mockCreate.mockRejectedValue(new Error('API error'));
    const result = await service.classify('test');
    expect(result.intent).toBe(ChatIntent.QUERY);
  });
});
