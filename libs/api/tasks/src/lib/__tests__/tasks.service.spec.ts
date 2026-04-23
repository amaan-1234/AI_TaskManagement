import { TasksService } from '../tasks.service';
import { PrismaService } from '@org/shared/utils';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role, TaskPriority, TaskStatus } from '@prisma/client';

interface AuthUser { id: string; email: string; name: string; orgId: string; role: Role; }

const makeUser = (role: Role, orgId = 'org-1', id = 'user-1'): AuthUser => ({
  id, email: 'test@test.com', name: 'Test', orgId, role,
});

const makeTask = (overrides = {}) => ({
  id: 'task-1',
  title: 'Test task',
  description: null,
  status: TaskStatus.TODO,
  priority: TaskPriority.MEDIUM,
  category: null,
  tags: [],
  dueDate: null,
  orgId: 'org-1',
  assigneeId: null,
  createdById: 'user-1',
  effortEstimate: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  assignee: null,
  org: { id: 'org-1', name: 'Test Org' },
  activity: [],
  ...overrides,
});

describe('TasksService', () => {
  let service: TasksService;
  let prisma: jest.Mocked<PrismaService>;
  let events: jest.Mocked<EventEmitter2>;

  beforeEach(() => {
    prisma = {
      task: {
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        count: jest.fn(),
      },
      taskActivityLog: { findMany: jest.fn() },
    } as unknown as jest.Mocked<PrismaService>;

    events = { emit: jest.fn() } as unknown as jest.Mocked<EventEmitter2>;
    service = new TasksService(prisma, events);
  });

  describe('findOne', () => {
    it('returns task when found', async () => {
      const task = makeTask();
      (prisma.task.findFirst as jest.Mock).mockResolvedValue(task);
      const result = await service.findOne('task-1', makeUser(Role.ADMIN));
      expect(result).toEqual(task);
    });

    it('throws NotFoundException when task not found', async () => {
      (prisma.task.findFirst as jest.Mock).mockResolvedValue(null);
      await expect(service.findOne('task-1', makeUser(Role.ADMIN))).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException when VIEWER accesses unassigned task', async () => {
      const task = makeTask({ assigneeId: 'other-user' });
      (prisma.task.findFirst as jest.Mock).mockResolvedValue(task);
      await expect(service.findOne('task-1', makeUser(Role.VIEWER))).rejects.toThrow(ForbiddenException);
    });

    it('allows VIEWER to access their own assigned task', async () => {
      const task = makeTask({ assigneeId: 'user-1' });
      (prisma.task.findFirst as jest.Mock).mockResolvedValue(task);
      const result = await service.findOne('task-1', makeUser(Role.VIEWER));
      expect(result).toEqual(task);
    });
  });

  describe('remove', () => {
    it('allows ADMIN to delete task', async () => {
      const task = makeTask();
      (prisma.task.findFirst as jest.Mock).mockResolvedValue(task);
      (prisma.task.delete as jest.Mock).mockResolvedValue(task);
      const result = await service.remove('task-1', makeUser(Role.ADMIN));
      expect(result.deleted).toBe(true);
    });

    it('denies MEMBER from deleting task', async () => {
      await expect(service.remove('task-1', makeUser(Role.MEMBER))).rejects.toThrow(ForbiddenException);
    });

    it('denies VIEWER from deleting task', async () => {
      await expect(service.remove('task-1', makeUser(Role.VIEWER))).rejects.toThrow(ForbiddenException);
    });
  });

  describe('create', () => {
    it('creates task and emits embedding event', async () => {
      const task = makeTask({ title: 'New task' });
      (prisma.task.create as jest.Mock).mockResolvedValue(task);
      await service.create({ title: 'New task' }, makeUser(Role.MEMBER));
      expect(events.emit).toHaveBeenCalledWith('task.updated', expect.any(Object));
    });
  });

  describe('RBAC scoping', () => {
    it('VIEWER findAll only sees assigned tasks (where filter includes assigneeId)', async () => {
      (prisma.task.findMany as jest.Mock).mockResolvedValue([]);
      (prisma.task.count as jest.Mock).mockResolvedValue(0);
      await service.findAll({}, makeUser(Role.VIEWER, 'org-1', 'user-1'));
      const callArgs = (prisma.task.findMany as jest.Mock).mock.calls[0][0];
      expect(callArgs.where.assigneeId).toBe('user-1');
    });

    it('ADMIN findAll sees all org tasks (no assigneeId filter)', async () => {
      (prisma.task.findMany as jest.Mock).mockResolvedValue([]);
      (prisma.task.count as jest.Mock).mockResolvedValue(0);
      await service.findAll({}, makeUser(Role.ADMIN));
      const callArgs = (prisma.task.findMany as jest.Mock).mock.calls[0][0];
      expect(callArgs.where.assigneeId).toBeUndefined();
    });
  });
});
