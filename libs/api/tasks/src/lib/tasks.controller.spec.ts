import { Test } from '@nestjs/testing';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';
import { AutoTaggingService } from '@org/ai/insights';

describe('TasksController', () => {
  let controller: TasksController;
  let mockTasksService: any;
  let mockAutoTagging: any;

  const mockUser = { id: 'u1', email: 'a@b.com', orgId: 'o1', role: 'ADMIN' } as any;

  beforeEach(async () => {
    mockTasksService = {
      create: jest.fn(),
      findAll: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
      getActivity: jest.fn(),
    };

    mockAutoTagging = {
      suggest: jest.fn(),
      recordFeedback: jest.fn(),
    };

    const module = await Test.createTestingModule({
      controllers: [TasksController],
      providers: [
        { provide: TasksService, useValue: mockTasksService },
        { provide: AutoTaggingService, useValue: mockAutoTagging },
      ],
    }).compile();

    controller = module.get(TasksController);
  });

  describe('create', () => {
    it('should create task and return ok envelope', async () => {
      mockTasksService.create.mockResolvedValue({ id: 't1', title: 'Test task' });
      const result = await controller.create({ title: 'Test task' } as any, mockUser);
      expect(result).toHaveProperty('data');
      expect(result.data.title).toBe('Test task');
    });

    it('should include tag suggestions when auto-tagging enabled', async () => {
      process.env['FEATURE_AUTO_TAGGING'] = 'true';
      mockTasksService.create.mockResolvedValue({ id: 't1', title: 'Task' });
      mockAutoTagging.suggest.mockResolvedValue({ category: 'Work', priority: 'HIGH', tags: ['api'], effortEstimate: 'Medium', confidence: 0.9 });
      const result = await controller.create({ title: 'Task' } as any, mockUser);
      expect(result.meta?.suggestions).toBeDefined();
      delete process.env['FEATURE_AUTO_TAGGING'];
    });
  });

  describe('findAll', () => {
    it('should return paginated tasks', async () => {
      mockTasksService.findAll.mockResolvedValue({
        tasks: [{ id: 't1', title: 'Task1' }],
        meta: { total: 1, page: 1, limit: 20, pages: 1 },
      });
      const result = await controller.findAll({} as any, mockUser);
      expect(result.data).toHaveLength(1);
      expect(result.meta).toHaveProperty('total', 1);
    });
  });

  describe('findOne', () => {
    it('should return single task', async () => {
      mockTasksService.findOne.mockResolvedValue({ id: 't1', title: 'Task' });
      const result = await controller.findOne('t1', mockUser);
      expect(result.data.id).toBe('t1');
    });
  });

  describe('update', () => {
    it('should update task', async () => {
      mockTasksService.update.mockResolvedValue({ id: 't1', title: 'Updated', status: 'DONE' });
      const result = await controller.update('t1', { status: 'DONE' } as any, mockUser);
      expect(result.data.status).toBe('DONE');
    });
  });

  describe('remove', () => {
    it('should delete task', async () => {
      mockTasksService.remove.mockResolvedValue({ deleted: true });
      const result = await controller.remove('t1', mockUser);
      expect(result.data.deleted).toBe(true);
    });
  });

  describe('getActivity', () => {
    it('should return activity log', async () => {
      mockTasksService.getActivity.mockResolvedValue([{ id: 'a1', action: 'CREATED' }]);
      const result = await controller.getActivity('t1', mockUser);
      expect(result.data).toHaveLength(1);
    });
  });
});
