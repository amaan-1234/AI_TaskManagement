import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma, Role } from '@prisma/client';
import { PrismaService, getDescendantOrgIds } from '@org/shared/utils';
import { CreateTaskDto, UpdateTaskDto, TaskFilterDto } from './dto/task.dto';
import { AuthUser } from '@org/shared/types';
import { EmbeddingsService } from '@org/ai/embeddings';

export class TaskUpdatedEvent {
  constructor(public readonly taskId: string) {}
}

export class TaskDeletedEvent {
  constructor(public readonly taskId: string) {}
}

@Injectable()
export class TasksService {
  private readonly logger = new Logger(TasksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
    private readonly embeddings: EmbeddingsService,
  ) {}

  /** Runs at midnight every day — spawns next occurrence for due recurring tasks. */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async spawnRecurringTasks() {
    const now = new Date();
    const tasks = await this.prisma.task.findMany({
      where: { recurrence: { not: null }, status: { not: 'DONE' } },
    });

    for (const task of tasks) {
      try {
        const nextDue = this.nextOccurrence(task.recurrence!, task.recurrenceDay ?? undefined, task.recurrenceTime ?? undefined);
        if (!nextDue) continue;

        // Only spawn if the next occurrence is within the next 24 hours
        const diff = nextDue.getTime() - now.getTime();
        if (diff < 0 || diff > 24 * 60 * 60 * 1000) continue;

        await this.prisma.task.create({
          data: {
            title: task.title,
            description: task.description ?? undefined,
            status: 'TODO',
            priority: task.priority,
            category: task.category ?? undefined,
            tags: task.tags,
            dueDate: nextDue,
            orgId: task.orgId,
            assigneeId: task.assigneeId ?? undefined,
            createdById: task.createdById,
            effortEstimate: task.effortEstimate ?? undefined,
            recurrence: task.recurrence ?? undefined,
            recurrenceDay: task.recurrenceDay ?? undefined,
            recurrenceTime: task.recurrenceTime ?? undefined,
            parentTaskId: task.id,
          },
        });
        this.logger.log(`Spawned recurring task from parent ${task.id}`);
      } catch (err) {
        this.logger.error(`Failed to spawn recurring task ${task.id}`, err);
      }
    }
  }

  private nextOccurrence(recurrence: string, day?: number, time?: string): Date | null {
    const now = new Date();
    const [hh, mm] = (time ?? '09:00').split(':').map(Number);
    const next = new Date(now);
    next.setSeconds(0, 0);
    next.setHours(hh, mm);

    switch (recurrence) {
      case 'daily':
        if (next <= now) next.setDate(next.getDate() + 1);
        return next;
      case 'weekly': {
        const target = day ?? 0; // 0 = Monday
        const current = (now.getDay() + 6) % 7; // convert Sun=0 to Mon=0
        let diff = (target - current + 7) % 7;
        if (diff === 0 && next <= now) diff = 7;
        next.setDate(next.getDate() + diff);
        return next;
      }
      case 'monthly': {
        const targetDay = day ?? 1;
        next.setDate(targetDay);
        if (next <= now) next.setMonth(next.getMonth() + 1);
        return next;
      }
      default:
        return null;
    }
  }

  async create(dto: CreateTaskDto, user: AuthUser) {
    const task = await this.prisma.task.create({
      data: {
        title: dto.title,
        description: dto.description,
        status: dto.status,
        priority: dto.priority,
        category: dto.category,
        tags: dto.tags ?? [],
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        assigneeId: dto.assigneeId,
        orgId: user.orgId,
        createdById: user.id,
        effortEstimate: dto.effortEstimate,
        recurrence: dto.recurrence && dto.recurrence !== 'none' ? dto.recurrence : undefined,
        recurrenceDay: dto.recurrenceDay,
        recurrenceTime: dto.recurrenceTime,
        activity: {
          create: {
            userId: user.id,
            action: 'CREATED',
            details: { title: dto.title },
          },
        },
      },
      include: this.taskInclude(),
    });

    this.events.emit('task.updated', new TaskUpdatedEvent(task.id));
    return task;
  }

  async findAll(filter: TaskFilterDto, user: AuthUser) {
    const where: Prisma.TaskWhereInput = {
      orgId: user.orgId,
    };

    // OWNER can see tasks across the full org hierarchy (all descendants).
    if (user.role === Role.OWNER) {
      const orgIds = await getDescendantOrgIds(this.prisma, user.orgId);
      if (orgIds.length > 1) where.orgId = { in: orgIds };
    }

    if (user.role === Role.VIEWER) {
      where.assigneeId = user.id;
    }

    if (filter.status) where.status = filter.status;
    if (filter.priority) where.priority = filter.priority;
    if (filter.assigneeId) where.assigneeId = filter.assigneeId;
    if (filter.category) where.category = filter.category;

    if (filter.search && !filter.semanticSearch) {
      where.OR = [
        { title: { contains: filter.search, mode: 'insensitive' } },
        { description: { contains: filter.search, mode: 'insensitive' } },
      ];
    }

    // Track similarity scores from vector search so we can preserve ordering.
    let similarityMap: Map<string, number> | null = null;

    if (filter.search && filter.semanticSearch) {
      let queryVector: number[] | null = null;
      try {
        queryVector = await this.embeddings.embed(filter.search);
      } catch {
        // Embedding service unavailable — fall back to keyword search transparently.
        where.OR = [
          { title: { contains: filter.search, mode: 'insensitive' } },
          { description: { contains: filter.search, mode: 'insensitive' } },
        ];
      }

      if (queryVector) {
      const embeddingVector = JSON.stringify(queryVector);

      type SimilarityRow = { task_id: string; similarity: number };
      let rows: SimilarityRow[];

      if (user.role === Role.VIEWER) {
        rows = await this.prisma.$queryRaw<SimilarityRow[]>`
          SELECT te.task_id, 1 - (te.embedding <=> ${embeddingVector}::vector) AS similarity
          FROM task_embeddings te
          JOIN tasks t ON t.id = te.task_id
          WHERE t.org_id = ${user.orgId}::uuid
            AND ${user.id}::uuid = ANY(te.assignee_ids)
          ORDER BY te.embedding <=> ${embeddingVector}::vector
          LIMIT 20
        `;
      } else if (user.role === Role.OWNER) {
        const orgIds = await getDescendantOrgIds(this.prisma, user.orgId);
        const orgIdList = Prisma.join(orgIds.map((id) => Prisma.sql`${id}::uuid`));
        rows = await this.prisma.$queryRaw<SimilarityRow[]>(Prisma.sql`
          SELECT te.task_id, 1 - (te.embedding <=> ${embeddingVector}::vector) AS similarity
          FROM task_embeddings te
          JOIN tasks t ON t.id = te.task_id
          WHERE t.org_id IN (${orgIdList})
          ORDER BY te.embedding <=> ${embeddingVector}::vector
          LIMIT 20
        `);
      } else {
        rows = await this.prisma.$queryRaw<SimilarityRow[]>`
          SELECT te.task_id, 1 - (te.embedding <=> ${embeddingVector}::vector) AS similarity
          FROM task_embeddings te
          JOIN tasks t ON t.id = te.task_id
          WHERE t.org_id = ${user.orgId}::uuid
          ORDER BY te.embedding <=> ${embeddingVector}::vector
          LIMIT 20
        `;
      }

      const SIMILARITY_THRESHOLD = 0.75;
      const filtered = rows.filter((r) => Number(r.similarity) >= SIMILARITY_THRESHOLD);
      similarityMap = new Map(filtered.map((r) => [r.task_id, Number(r.similarity)]));
      where.id = { in: filtered.map((r) => r.task_id) };
      } // end if (queryVector)
    }

    const page = filter.page ?? 1;
    const limit = filter.limit ?? 20;
    const skip = (page - 1) * limit;

    const sortDir = filter.sortByDue === 'asc' || filter.sortByDue === 'desc' ? filter.sortByDue : null;
    const defaultOrder: Prisma.TaskOrderByWithRelationInput = sortDir
      ? { dueDate: { sort: sortDir, nulls: 'last' } }
      : { createdAt: 'desc' };

    const [rawTasks, total] = await Promise.all([
      this.prisma.task.findMany({
        where,
        include: this.taskInclude(),
        // When doing semantic search, ordering is applied in JS to preserve similarity rank.
        orderBy: similarityMap ? undefined : defaultOrder,
        skip: similarityMap ? 0 : skip,
        take: similarityMap ? undefined : limit,
      }),
      this.prisma.task.count({ where }),
    ]);

    // Restore similarity ordering and attach scores.
    const tasks = similarityMap
      ? rawTasks
          .map((t) => ({ ...t, similarity: similarityMap!.get(t.id) ?? 0 }))
          .sort((a, b) => b.similarity - a.similarity)
          .slice(skip, skip + limit)
      : rawTasks;

    return {
      tasks,
      meta: { total, page, limit, pages: Math.ceil(total / limit) },
    };
  }

  async findOne(id: string, user: AuthUser) {
    const task = await this.prisma.task.findFirst({
      where: { id, orgId: user.orgId },
      include: this.taskInclude(),
    });

    if (!task) throw new NotFoundException(`Task ${id} not found`);
    this.assertCanRead(task, user);
    return task;
  }

  async update(id: string, dto: UpdateTaskDto, user: AuthUser) {
    const task = await this.findOne(id, user);

    if (user.role === Role.VIEWER && task.createdById !== user.id) {
      throw new ForbiddenException('You can only update your own tasks');
    }

    const statusChanged = dto.status && dto.status !== task.status;

    const updated = await this.prisma.task.update({
      where: { id },
      data: {
        ...dto,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        activity: {
          create: {
            userId: user.id,
            action: statusChanged ? 'STATUS_CHANGED' : 'UPDATED',
            details: {
              ...(statusChanged && { from: task.status, to: dto.status }),
              changes: Object.keys(dto),
            },
          },
        },
      },
      include: this.taskInclude(),
    });

    this.events.emit('task.updated', new TaskUpdatedEvent(id));
    return updated;
  }

  async remove(id: string, user: AuthUser) {
    if (user.role !== Role.ADMIN && user.role !== Role.OWNER) {
      throw new ForbiddenException('Only admins can delete tasks');
    }

    await this.findOne(id, user);

    await this.prisma.task.delete({ where: { id } });
    this.events.emit('task.deleted', new TaskDeletedEvent(id));
    return { deleted: true };
  }

  async getActivity(id: string, user: AuthUser) {
    await this.findOne(id, user);

    return this.prisma.taskActivityLog.findMany({
      where: { taskId: id },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getTasksUpdatedSince(since: Date, orgId: string) {
    return this.prisma.task.findMany({
      where: {
        orgId,
        updatedAt: { gte: since },
      },
      include: this.taskInclude(),
    });
  }

  private assertCanRead(task: { orgId: string; assigneeId: string | null }, user: AuthUser) {
    if (user.orgId !== task.orgId) throw new ForbiddenException('Access denied');

    if (user.role === Role.VIEWER && task.assigneeId !== user.id) {
      throw new ForbiddenException('Viewers can only see their assigned tasks');
    }
  }

  private taskInclude() {
    return {
      assignee: { select: { id: true, name: true, email: true } },
      org: { select: { id: true, name: true } },
      activity: {
        orderBy: { createdAt: 'desc' as const },
        take: 10,
        include: { user: { select: { id: true, name: true } } },
      },
    };
  }
}
