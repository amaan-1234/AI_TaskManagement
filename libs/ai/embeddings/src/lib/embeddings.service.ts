import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ConfigService } from '@nestjs/config';
import { PrismaService, withRetry } from '@org/shared/utils';
import { TaskUpdatedEvent } from '@org/api/tasks';
import OpenAI from 'openai';
import * as crypto from 'crypto';

const PROMPT_VERSION = 'v1.1.0'; // bumped: human-readable status/priority + richer activity

const STATUS_LABELS: Record<string, string> = {
  TODO: 'To Do',
  IN_PROGRESS: 'In Progress',
  IN_REVIEW: 'In Review',
  DONE: 'Done',
  BLOCKED: 'Blocked',
};

const PRIORITY_LABELS: Record<string, string> = {
  CRITICAL: 'Critical',
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
};

const ROLE_LABELS: Record<string, string> = {
  VIEWER: 'Viewer',
  MEMBER: 'Member',
  ADMIN: 'Admin',
  OWNER: 'Owner',
};

@Injectable()
export class EmbeddingsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(EmbeddingsService.name);
  private readonly openai: OpenAI;
  private readonly model: string;
  private readonly dimensions: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    this.openai = new OpenAI({
      apiKey: config.getOrThrow<string>('EMBEDDING_API_KEY'),
      baseURL: config.get('EMBEDDING_BASE_URL', 'http://localhost:11434/v1'),
    });
    this.model = config.get('EMBEDDING_MODEL', 'nomic-embed-text');
    this.dimensions = config.get<number>('EMBEDDING_DIMENSIONS', 768);
  }

  async onApplicationBootstrap() {
    await this.validateDimensions();
    setImmediate(() => this.backfillMissingEmbeddings());
  }

  private async validateDimensions(): Promise<void> {
    const testVector = await this.embed('dimension check');
    if (testVector.length !== this.dimensions) {
      throw new Error(
        `Embedding dimension mismatch: EMBEDDING_DIMENSIONS=${this.dimensions} but ` +
        `model "${this.model}" returned ${testVector.length}. ` +
        `Update the env var and run a migration (ALTER TABLE task_embeddings ALTER COLUMN embedding TYPE vector(${testVector.length})).`,
      );
    }
    this.logger.log(`Embedding dimensions validated: ${this.dimensions}`);
  }

  @OnEvent('task.updated')
  async handleTaskUpdated(event: TaskUpdatedEvent) {
    try {
      await this.indexTask(event.taskId);
    } catch (err) {
      this.logger.error(`Failed to embed task ${event.taskId}`, err);
    }
  }

  @OnEvent('task.deleted')
  async handleTaskDeleted(event: { taskId: string }) {
    try {
      await this.prisma.$executeRaw`
        DELETE FROM task_embeddings WHERE task_id = ${event.taskId}::uuid
      `;
      this.logger.debug(`Removed embedding for deleted task ${event.taskId}`);
    } catch (err) {
      this.logger.error(`Failed to remove embedding for task ${event.taskId}`, err);
    }
  }

  async indexTask(taskId: string): Promise<void> {
    const task = await this.prisma.task.findUnique({
      where: { id: taskId },
      include: {
        assignee: {
          include: { memberships: { select: { role: true, orgId: true } } },
        },
        org: true,
        activity: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
    });

    if (!task) return;

    const assigneeRole = task.assignee?.memberships
      .find((m) => m.orgId === task.orgId)?.role;

    const embeddingText = this.buildEmbeddingText({
      ...task,
      assignee: task.assignee
        ? { name: task.assignee.name, role: assigneeRole ? String(assigneeRole) : undefined }
        : null,
    });
    const contentHash = crypto.createHash('sha256').update(embeddingText).digest('hex');

    const existing = await this.prisma.taskEmbedding.findUnique({
      where: { taskId },
    });

    if (existing?.contentHash === contentHash) {
      this.logger.debug(`Task ${taskId} embedding up-to-date, skipping`);
      return;
    }

    const vector = await this.embed(embeddingText);

    const assigneeIds = task.assigneeId ? [task.assigneeId] : [];
    const roleVisibility = assigneeIds.length > 0 ? 'assigned' : 'all';

    await this.prisma.$executeRaw`
      INSERT INTO task_embeddings (task_id, org_id, role_visibility, assignee_ids, embedding, content_hash, embedding_text, prompt_version, updated_at)
      VALUES (
        ${task.id}::uuid,
        ${task.orgId}::uuid,
        ${roleVisibility},
        ${assigneeIds}::uuid[],
        ${JSON.stringify(vector)}::vector,
        ${contentHash},
        ${embeddingText},
        ${PROMPT_VERSION},
        NOW()
      )
      ON CONFLICT (task_id) DO UPDATE SET
        embedding = EXCLUDED.embedding,
        content_hash = EXCLUDED.content_hash,
        embedding_text = EXCLUDED.embedding_text,
        prompt_version = EXCLUDED.prompt_version,
        role_visibility = EXCLUDED.role_visibility,
        assignee_ids = EXCLUDED.assignee_ids,
        updated_at = NOW()
    `;

    this.logger.debug(`Indexed task ${taskId}`);
  }

  async embed(text: string): Promise<number[]> {
    const response = await withRetry(() => this.openai.embeddings.create({
      model: this.model,
      input: text,
    }), { label: 'embeddings' });
    const embedding = response.data[0]?.embedding;
    if (!embedding) throw new Error(`Embedding API returned no vector for input: "${text.slice(0, 50)}"`);
    return embedding;
  }

  buildEmbeddingText(task: {
    title: string;
    description?: string | null;
    category?: string | null;
    status: string;
    priority: string;
    createdAt: Date;
    dueDate?: Date | null;
    tags: string[];
    assignee?: { name: string; role?: string } | null;
    org?: { name: string } | null;
    activity?: Array<{ action: string; details: unknown; createdAt: Date }>;
  }): string {
    const activitySummary = (task.activity ?? [])
      .map((a) => {
        const day = a.createdAt.toISOString().split('T')[0];
        const d = a.details as Record<string, unknown> | null;

        if (a.action === 'STATUS_CHANGED') {
          const from = STATUS_LABELS[d?.['from'] as string] ?? d?.['from'] ?? '?';
          const to   = STATUS_LABELS[d?.['to']   as string] ?? d?.['to']   ?? '?';
          return `Moved from "${from}" to "${to}" on ${day}`;
        }
        if (a.action === 'CREATED') {
          return `Created on ${day}`;
        }
        if (a.action === 'COMMENT' && d?.['text']) {
          return `Comment: "${d['text']}" on ${day}`;
        }
        if (a.action === 'UPDATED') {
          const changed = Array.isArray(d?.['changes'])
            ? (d!['changes'] as string[]).join(', ')
            : '';
          return `Updated${changed ? ` (${changed})` : ''} on ${day}`;
        }
        // Generic fallback — still human-readable
        const extra = d && Object.keys(d).length
          ? ' (' + Object.entries(d)
              .filter(([k, v]) => k !== 'changes' && v !== null && v !== undefined && v !== '')
              .map(([k, v]) => `${k}: ${v}`)
              .join(', ') + ')'
          : '';
        return `${a.action.replace(/_/g, ' ').toLowerCase()}${extra} on ${day}`;
      })
      .join('. ');

    const status   = STATUS_LABELS[task.status]   ?? task.status;
    const priority = PRIORITY_LABELS[task.priority] ?? task.priority;
    const assigneeRole = task.assignee?.role
      ? ROLE_LABELS[task.assignee.role] ?? task.assignee.role
      : null;
    const assigneeLine = task.assignee
      ? `${task.assignee.name}${assigneeRole ? ` (${assigneeRole}` : ''}${assigneeRole && task.org ? `, Org: ${task.org.name})` : assigneeRole ? ')' : ''}`
      : null;

    return [
      `[Title]: ${task.title}`,
      task.description ? `[Description]: ${task.description}` : '',
      task.category    ? `[Category]: ${task.category}` : '',
      `[Status]: ${status}`,
      `[Priority]: ${priority}`,
      `[Created]: ${task.createdAt.toISOString().split('T')[0]}`,
      task.dueDate     ? `[Due]: ${task.dueDate.toISOString().split('T')[0]}` : '',
      assigneeLine     ? `[Assignee]: ${assigneeLine}` : '',
      !assigneeLine && task.org ? `[Org]: ${task.org.name}` : '',
      task.tags.length ? `[Tags]: ${task.tags.join(', ')}` : '',
      activitySummary  ? `[Activity]: ${activitySummary}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  private async backfillMissingEmbeddings() {
    // Raw SQL avoids Prisma relation-filter edge-cases: catches tasks with no
    // embedding row AND tasks whose stored prompt version is behind the current one.
    const tasks = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT t.id
      FROM tasks t
      LEFT JOIN task_embeddings te ON te.task_id = t.id
      WHERE te.task_id IS NULL
         OR te.prompt_version != ${PROMPT_VERSION}
    `;

    if (tasks.length === 0) return;
    this.logger.log(`Backfilling ${tasks.length} tasks without embeddings`);

    const BATCH_SIZE = 50;
    for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
      const batch = tasks.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(batch.map((t) => this.indexTask(t.id)));
      if (i + BATCH_SIZE < tasks.length) {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }

    this.logger.log('Embedding backfill complete');
  }
}
