import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { z } from 'zod';
import { ChatIntent } from '@org/shared/types';
import { GuardrailsService } from '@org/ai/guardrails';
import { withRetry } from '@org/shared/utils';

const CreateTaskParamsSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  category: z.enum(['Work', 'Personal', 'Health', 'Finance', 'Other']).optional(),
  priority: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']).optional(),
  assigneeId: z.string().optional(),
  dueDate: z.string().optional(),
  recurrence: z.enum(['none', 'daily', 'weekly', 'monthly']).optional(),
  // Day index for weekly (0=Mon…6=Sun) or day-of-month for monthly (1-31)
  recurrenceDay: z.number().int().min(0).max(31).optional(),
  // HH:MM format, e.g. "15:00"
  recurrenceTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
});

const UpdateTaskParamsSchema = z.object({
  taskId: z.string().min(4).optional(),
  taskTitle: z.string().optional(),
  title: z.string().optional(),
  status: z.enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'BLOCKED']).optional(),
  priority: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']).optional(),
  assigneeId: z.string().optional(),
  dueDate: z.string().optional(),
}).refine((d) => d.taskId || d.taskTitle, { message: 'taskId or taskTitle required' });

const DeleteTaskParamsSchema = z.object({
  taskId: z.string().min(4).optional(),
  taskTitle: z.string().optional(),
}).refine((d) => d.taskId || d.taskTitle, { message: 'taskId or taskTitle required' });

export interface IntentResult {
  intent: ChatIntent;
  params?: unknown;
  confirmationMessage?: string;
  requiresConfirmation: boolean;
}

const TOOLS: OpenAI.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'create_task',
      description: 'Create a new task when the user explicitly asks to add, create, or schedule a task',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Task title' },
          description: { type: 'string', description: 'Task description' },
          category: { type: 'string', enum: ['Work', 'Personal', 'Health', 'Finance', 'Other'] },
          priority: { type: 'string', enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] },
          assigneeId: { type: 'string', description: 'UUID of assignee' },
          dueDate: { type: 'string', description: 'ISO date string (YYYY-MM-DD)' },
          recurrence: { type: 'string', enum: ['none', 'daily', 'weekly', 'monthly'], description: 'Repeat schedule frequency' },
          recurrenceDay: { type: 'integer', minimum: 0, maximum: 31, description: 'For weekly: day of week (0=Monday, 1=Tuesday … 6=Sunday). For monthly: day of month (1-31).' },
          recurrenceTime: { type: 'string', description: 'Time of day in HH:MM 24-hour format, e.g. "15:00" for 3pm' },
        },
        required: ['title'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_task',
      description: 'Update an existing task when the user asks to change, modify, or update it',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string', description: 'UUID of task to update (if known)' },
          taskTitle: { type: 'string', description: 'Title or name of the task to update (use when UUID is not known)' },
          title: { type: 'string' },
          status: { type: 'string', enum: ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'BLOCKED'] },
          priority: { type: 'string', enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] },
          assigneeId: { type: 'string' },
          dueDate: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_task',
      description: 'Delete a task only when the user explicitly asks to delete or remove it',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string', description: 'UUID or prefix of the task if known' },
          taskTitle: { type: 'string', description: 'Task title or name when the UUID is not known' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'status_report',
      description: 'Generate a standup or status report summarising recent task activity',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'query_tasks',
      description: 'Search or filter tasks based on user query criteria',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'BLOCKED'] },
          priority: { type: 'string', enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] },
          assigneeId: { type: 'string' },
          dateRange: { type: 'string', description: 'e.g. "last_week", "this_month"' },
        },
      },
    },
  },
];

@Injectable()
export class IntentsService {
  private readonly logger = new Logger(IntentsService.name);
  private readonly openai: OpenAI;
  private readonly model: string;

  constructor(
    private readonly config: ConfigService,
    private readonly guardrails: GuardrailsService,
  ) {
    this.openai = new OpenAI({
      apiKey: config.getOrThrow('LLM_API_KEY'),
      baseURL: config.get('LLM_BASE_URL', 'http://localhost:11434/v1'),
    });
    this.model = config.get('LLM_MODEL', 'llama3.1');
  }

  private classifyLocal(message: string, context?: { recentTaskId?: string }): IntentResult | null {
    const PRIORITY_MAP: Record<string, string> = {
      critical: 'CRITICAL', high: 'HIGH', medium: 'MEDIUM', low: 'LOW',
    };
    const STATUS_MAP: Record<string, string> = {
      'to do': 'TODO', todo: 'TODO', 'in progress': 'IN_PROGRESS',
      'in review': 'IN_REVIEW', done: 'DONE', completed: 'DONE', blocked: 'BLOCKED',
    };
    const PRONOUN_RE = /^(this task|the task|this|it)$/i;

    // Matches: "convert/change/set [title] [priority] [from X] to [priority]"
    // Handles trailing "priority" as optional, and "from low" suffix
    const priorityMatch = message.match(
      /^(?:convert|change|set|update|make|mark)\s+["']?(.+?)["']?\s+(?:priority\s+)?(?:from\s+\w+\s+)?to\s+(critical|high|medium|low)(?:\s+priority)?(?:\s*please)?\.?$/i,
    );
    if (priorityMatch) {
      const rawTitle = priorityMatch[1].trim();
      const priority = PRIORITY_MAP[priorityMatch[2].toLowerCase()];
      if (PRONOUN_RE.test(rawTitle)) {
        if (!context?.recentTaskId) return null;
        return {
          intent: ChatIntent.UPDATE_TASK,
          params: { taskId: context.recentTaskId, priority },
          requiresConfirmation: true,
          confirmationMessage: `I'll set the priority to **${priority}**. Confirm?`,
        };
      }
      return {
        intent: ChatIntent.UPDATE_TASK,
        params: { taskTitle: rawTitle, priority },
        requiresConfirmation: true,
        confirmationMessage: `I'll set the priority of **"${rawTitle}"** to **${priority}**. Confirm?`,
      };
    }

    // Matches: "move/mark/set/update [title] to/as [status]"
    const statusMatch = message.match(
      /^(?:move|mark|set|update|change)\s+["']?(.+?)["']?\s+(?:task\s+)?(?:as|to)\s+(to do|todo|in progress|in review|done|completed|blocked)(?:\s*please)?\.?$/i,
    );
    if (statusMatch) {
      const rawTitle = statusMatch[1].trim();
      const status = STATUS_MAP[statusMatch[2].toLowerCase()];
      if (status) {
        if (PRONOUN_RE.test(rawTitle)) {
          if (!context?.recentTaskId) return null;
          return {
            intent: ChatIntent.UPDATE_TASK,
            params: { taskId: context.recentTaskId, status },
            requiresConfirmation: true,
            confirmationMessage: `I'll set the status to **${status.replace(/_/g, ' ')}**. Confirm?`,
          };
        }
        return {
          intent: ChatIntent.UPDATE_TASK,
          params: { taskTitle: rawTitle, status },
          requiresConfirmation: true,
          confirmationMessage: `I'll set the status of **"${rawTitle}"** to **${status.replace(/_/g, ' ')}**. Confirm?`,
        };
      }
    }

    return null;
  }

  async classify(message: string, context?: { recentTaskId?: string }): Promise<IntentResult> {
    if (this.config.get('FEATURE_INTENT_DETECTION', 'true') !== 'true') {
      return { intent: ChatIntent.QUERY, requiresConfirmation: false };
    }

    // Rule-based classifier — works without LLM, handles common update/status patterns
    const localResult = this.classifyLocal(message, context);
    if (localResult) return localResult;

    try {
      const response = await withRetry(() => this.openai.chat.completions.create({
        model: this.model,
        max_tokens: 512,
        messages: [
          {
            role: 'system',
            content: `You are an intent classifier for a task management system.
Analyze the user message and use the appropriate tool if they want to create, update, delete, or query tasks.
If it's a general question, do NOT use any tool.`,
          },
          { role: 'user', content: message },
        ],
        tools: TOOLS,
        tool_choice: 'auto',
      }), { label: 'intent-classification' });

      const toolCall = response.choices[0]?.message?.tool_calls?.[0];
      if (!toolCall || toolCall.type !== 'function') {
        return { intent: ChatIntent.QUERY, requiresConfirmation: false };
      }

      const args = JSON.parse(toolCall.function.arguments);

      switch (toolCall.function.name) {
        case 'create_task': {
          const params = this.guardrails.validateToolCallParams(CreateTaskParamsSchema, args);
          // CREATE is safe and reversible — execute immediately without a confirmation round-trip.
          return {
            intent: ChatIntent.CREATE_TASK,
            params,
            requiresConfirmation: false,
          };
        }
        case 'update_task': {
          const params = this.guardrails.validateToolCallParams(UpdateTaskParamsSchema, args);
          return {
            intent: ChatIntent.UPDATE_TASK,
            params,
            requiresConfirmation: true,
            confirmationMessage: `I'll update task **${params.taskTitle || params.taskId}**. Confirm?`,
          };
        }
        case 'delete_task': {
          const params = this.guardrails.validateToolCallParams(DeleteTaskParamsSchema, args);
          return {
            intent: ChatIntent.DELETE_TASK,
            params,
            requiresConfirmation: true,
            confirmationMessage: `⚠️ I'll permanently delete task **${params.taskTitle || params.taskId}**. This cannot be undone. Confirm?`,
          };
        }
        case 'status_report':
          return { intent: ChatIntent.STATUS_REPORT, requiresConfirmation: false };
        case 'query_tasks':
          return { intent: ChatIntent.QUERY, params: args, requiresConfirmation: false };
        default:
          return { intent: ChatIntent.QUERY, requiresConfirmation: false };
      }
    } catch (err) {
      this.logger.warn('Intent classification unavailable, treating as query', (err as Error)?.message);
      return { intent: ChatIntent.QUERY, requiresConfirmation: false };
    }
  }
}
