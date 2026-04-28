import 'reflect-metadata';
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

function makeConfigService(featureEnabled = true) {
  return {
    get: jest.fn().mockImplementation((key: string, def?: string) => {
      if (key === 'FEATURE_INTENT_DETECTION') return featureEnabled ? 'true' : 'false';
      if (key === 'LLM_MODEL') return 'test-model';
      if (key === 'LLM_BASE_URL') return 'http://localhost:11434/v1';
      return def ?? 'test';
    }),
    getOrThrow: jest.fn().mockReturnValue('test-key'),
  };
}

describe('IntentsService', () => {
  let service: IntentsService;
  let mockCreate: jest.Mock;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        IntentsService,
        { provide: ConfigService, useValue: makeConfigService(true) },
        {
          provide: GuardrailsService,
          useValue: {
            validateToolCallParams: jest.fn().mockImplementation((_schema: unknown, params: unknown) => params),
          },
        },
      ],
    }).compile();

    service = module.get(IntentsService);
    mockCreate = (service as unknown as { openai: { chat: { completions: { create: jest.Mock } } } }).openai.chat.completions.create;
  });

  it('should return QUERY when feature flag is off', async () => {
    const module = await Test.createTestingModule({
      providers: [
        IntentsService,
        { provide: ConfigService, useValue: makeConfigService(false) },
        {
          provide: GuardrailsService,
          useValue: { validateToolCallParams: jest.fn() },
        },
      ],
    }).compile();
    const disabledService = module.get(IntentsService);
    const result = await disabledService.classify('create a task');
    expect(result.intent).toBe(ChatIntent.QUERY);
    expect(result.requiresConfirmation).toBe(false);
  });

  it('should classify as QUERY when no tool call returned', async () => {
    mockCreate.mockResolvedValue({
      choices: [{ message: { content: 'Just a response', tool_calls: null } }],
    });
    const result = await service.classify('what tasks are overdue?');
    expect(result.intent).toBe(ChatIntent.QUERY);
    expect(result.requiresConfirmation).toBe(false);
  });

  it('should classify create_task without confirmation (immediate execution)', async () => {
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
    expect(result.requiresConfirmation).toBe(false);
    expect((result.params as { title: string }).title).toBe('New task');
  });

  it('should classify create_task with full recurrence params including day and time', async () => {
    mockCreate.mockResolvedValue({
      choices: [{
        message: {
          tool_calls: [{
            type: 'function',
            function: {
              name: 'create_task',
              arguments: JSON.stringify({ title: 'Review PRs', recurrence: 'weekly', recurrenceDay: 4, recurrenceTime: '15:00', category: 'Work' }),
            },
          }],
        },
      }],
    });
    const result = await service.classify('Remind me to review PRs every Friday at 3pm');
    expect(result.intent).toBe(ChatIntent.CREATE_TASK);
    expect(result.requiresConfirmation).toBe(false);
    expect((result.params as { recurrence: string }).recurrence).toBe('weekly');
    expect((result.params as { recurrenceDay: number }).recurrenceDay).toBe(4);
    expect((result.params as { recurrenceTime: string }).recurrenceTime).toBe('15:00');
  });

  it('should classify update_task with confirmation', async () => {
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
    expect(result.confirmationMessage).toContain('550e8400-e29b-41d4-a716-446655440000');
  });

  it('should classify delete_task with confirmation and warning', async () => {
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
    expect(result.confirmationMessage).toContain('cannot be undone');
  });

  it('should classify delete_task by taskTitle only', async () => {
    mockCreate.mockResolvedValue({
      choices: [{
        message: {
          tool_calls: [{
            type: 'function',
            function: { name: 'delete_task', arguments: JSON.stringify({ taskTitle: 'Quarterly budget review' }) },
          }],
        },
      }],
    });
    const result = await service.classify('remove the Quarterly budget review task');
    expect(result.intent).toBe(ChatIntent.DELETE_TASK);
    expect(result.requiresConfirmation).toBe(true);
    expect((result.params as { taskTitle: string }).taskTitle).toBe('Quarterly budget review');
    expect(result.confirmationMessage).toContain('Quarterly budget review');
    expect(result.confirmationMessage).toContain('cannot be undone');
  });

  it('should classify status_report without confirmation', async () => {
    mockCreate.mockResolvedValue({
      choices: [{
        message: {
          tool_calls: [{
            type: 'function',
            function: { name: 'status_report', arguments: '{}' },
          }],
        },
      }],
    });
    const result = await service.classify('give me a standup report');
    expect(result.intent).toBe(ChatIntent.STATUS_REPORT);
    expect(result.requiresConfirmation).toBe(false);
  });

  it('should classify query_tasks with filter params', async () => {
    mockCreate.mockResolvedValue({
      choices: [{
        message: {
          tool_calls: [{
            type: 'function',
            function: { name: 'query_tasks', arguments: JSON.stringify({ status: 'BLOCKED', priority: 'HIGH' }) },
          }],
        },
      }],
    });
    const result = await service.classify('show me all blocked high priority tasks');
    expect(result.intent).toBe(ChatIntent.QUERY);
    expect(result.requiresConfirmation).toBe(false);
    expect((result.params as { status: string }).status).toBe('BLOCKED');
  });

  it(
    'should return QUERY on LLM error',
    async () => {
      mockCreate.mockRejectedValue(new Error('API error'));
      const result = await service.classify('test message');
      expect(result.intent).toBe(ChatIntent.QUERY);
      expect(result.requiresConfirmation).toBe(false);
    },
    15_000,
  );
});
