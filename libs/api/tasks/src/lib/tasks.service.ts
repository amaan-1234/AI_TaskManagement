import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma, Role, TaskStatus } from '@prisma/client';
import { PrismaService } from '@org/shared/utils';
import { CreateTaskDto, UpdateTaskDto, TaskFilterDto } from './dto/task.dto';
import { AuthUser } from '@org/shared/types';
import { EmbeddingsService } from '@org/ai/embeddings';

export class TaskUpdatedEvent {
  constructor(public readonly taskId: string) {}
}

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
    private readonly embeddings: EmbeddingsService,
  ) {}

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

    // OWNER can see child organization tasks
    if (user.role === Role.OWNER) {
      const childOrgs = await this.prisma.organization.findMany({
        where: { parentId: user.orgId },
        select: { id: true },
      });
      if (childOrgs.length > 0) {
        where.orgId = { in: [user.orgId, ...childOrgs.map((o) => o.id)] };
      }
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

    if (filter.search && filter.semanticSearch) {
      const queryVector = await this.embeddings.embed(filter.search);
      const embeddingVector = JSON.stringify(queryVector);

      const rows = await this.prisma.$queryRaw<Array<{ task_id: string }>>`
        SELECT te.task_id
        FROM task_embeddings te
        JOIN tasks t ON t.id = te.task_id::uuid
        WHERE t.org_id = ${user.orgId}::uuid
        ORDER BY te.embedding <=> ${embeddingVector}::vector
        LIMIT 20
      `;

      where.id = { in: rows.map((r) => r.task_id) };
    }

    const page = filter.page ?? 1;
    const limit = filter.limit ?? 20;
    const skip = (page - 1) * limit;

    const [tasks, total] = await Promise.all([
      this.prisma.task.findMany({
        where,
        include: this.taskInclude(),
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.task.count({ where }),
    ]);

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

    if (user.role === Role.MEMBER && task.createdById !== user.id) {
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
