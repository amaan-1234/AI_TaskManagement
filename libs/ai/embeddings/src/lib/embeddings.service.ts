import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ConfigService } from '@nestjs/config';
import { PrismaService, withRetry } from '@org/shared/utils';
import { TaskUpdatedEvent } from '@org/api/tasks';
import OpenAI from 'openai';
import * as crypto from 'crypto';

const PROMPT_VERSION = 'v1.0.0';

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
    setImmediate(() => this.backfillMissingEmbeddings());
  }

  @OnEvent('task.updated')
  async handleTaskUpdated(event: TaskUpdatedEvent) {
    try {
      await this.indexTask(event.taskId);
    } catch (err) {
      this.logger.error(`Failed to embed task ${event.taskId}`, err);
    }
  }

  async indexTask(taskId: string): Promise<void> {
    const task = await this.prisma.task.findUnique({
      where: { id: taskId },
      include: {
        assignee: true,
        org: true,
        activity: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
    });

    if (!task) return;

    const embeddingText = this.buildEmbeddingText(task);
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
    return response.data[0].embedding;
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
      .map((a) => `${a.action} on ${a.createdAt.toISOString().split('T')[0]}`)
      .join('. ');

    return [
      `[Title]: ${task.title}`,
      task.description ? `[Description]: ${task.description}` : '',
      task.category ? `[Category]: ${task.category}` : '',
      `[Status]: ${task.status}`,
      `[Priority]: ${task.priority}`,
      `[Created]: ${task.createdAt.toISOString().split('T')[0]}`,
      task.dueDate ? `[Due]: ${task.dueDate.toISOString().split('T')[0]}` : '',
      task.assignee ? `[Assignee]: ${task.assignee.name}` : '',
      task.org ? `[Org]: ${task.org.name}` : '',
      task.tags.length ? `[Tags]: ${task.tags.join(', ')}` : '',
      activitySummary ? `[Activity]: ${activitySummary}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  private async backfillMissingEmbeddings() {
    const tasks = await this.prisma.task.findMany({
      where: { embedding: null },
      select: { id: true },
    });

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
