import { TestBed, ComponentFixture } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { of, throwError } from 'rxjs';
import { TaskDetailComponent } from './task-detail.component';
import { TasksService } from '../../core/services/tasks.service';
import { AuthService } from '../../core/services/auth.service';
import { signal } from '@angular/core';

const MOCK_TASK = {
  id: 'task-001',
  title: 'Fix login redirect',
  description: 'Users land on /home instead of /dashboard',
  status: 'IN_PROGRESS' as const,
  priority: 'HIGH' as const,
  category: 'Work',
  tags: ['auth', 'bug'],
  dueDate: null,
  assignee: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  effortEstimate: null,
  recurrence: null,
};

describe('TaskDetailComponent', () => {
  let fixture: ComponentFixture<TaskDetailComponent>;
  let component: TaskDetailComponent;
  let tasksServiceMock: jest.Mocked<Partial<TasksService>>;
  let authServiceMock: Partial<AuthService>;

  beforeEach(async () => {
    tasksServiceMock = {
      getTask:      jest.fn().mockReturnValue(of({ data: MOCK_TASK })),
      getActivity:  jest.fn().mockReturnValue(of({ data: [] })),
      updateTask:   jest.fn().mockReturnValue(of({ data: { ...MOCK_TASK, status: 'DONE' } })),
      getTagSuggestions: jest.fn().mockReturnValue(of({ data: null })),
      submitTagFeedback: jest.fn().mockReturnValue(of({ data: { recorded: true } })),
    };

    authServiceMock = {
      isAdmin:      signal(true) as any,
      isOwner:      signal(false) as any,
      currentUser:  signal({ id: 'user-1', name: 'Test', email: 'test@test.com' }) as any,
      currentRole:  signal('ADMIN') as any,
    };

    await TestBed.configureTestingModule({
      imports: [TaskDetailComponent, HttpClientTestingModule, RouterTestingModule],
      providers: [
        { provide: TasksService, useValue: tasksServiceMock },
        { provide: AuthService, useValue: authServiceMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TaskDetailComponent);
    component = fixture.componentInstance;
    component.id = 'task-001';
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should call getTask and getActivity on init', () => {
    expect(tasksServiceMock.getTask).toHaveBeenCalledWith('task-001');
    expect(tasksServiceMock.getActivity).toHaveBeenCalledWith('task-001');
  });

  it('should populate task signal from API response', () => {
    expect(component.task()).not.toBeNull();
    expect(component.task()!.title).toBe('Fix login redirect');
    expect(component.task()!.status).toBe('IN_PROGRESS');
  });

  it('should set loading to false after task loads', () => {
    expect(component.loading()).toBe(false);
  });

  it('should render task title in the DOM', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('Fix login redirect');
  });

  it('should call updateTask when updateStatus is invoked', () => {
    component.updateStatus('DONE');
    expect(tasksServiceMock.updateTask).toHaveBeenCalledWith('task-001', { status: 'DONE' });
  });

  it('should update task signal after status change', () => {
    component.updateStatus('DONE');
    expect(component.task()!.status).toBe('DONE');
  });

  it('should set notFound when API returns 404', async () => {
    tasksServiceMock.getTask!.mockReturnValue(throwError(() => ({ status: 404 })));
    component.ngOnInit();
    expect(component.notFound()).toBe(true);
    expect(component.loading()).toBe(false);
  });

  it('should expose statuses array with 5 values', () => {
    expect(component.statuses).toHaveLength(5);
    expect(component.statuses).toContain('DONE');
    expect(component.statuses).toContain('BLOCKED');
  });

  it('should load AI suggestions when loadSuggestions is called', () => {
    tasksServiceMock.getTagSuggestions!.mockReturnValue(
      of({ data: { category: 'Work', priority: 'HIGH', tags: ['auth'], effortEstimate: 'Small', confidence: 0.9 } }),
    );
    component.loadSuggestions();
    expect(tasksServiceMock.getTagSuggestions).toHaveBeenCalledWith('task-001');
    expect(component.suggestions()).not.toBeNull();
    expect(component.suggestions()!.category).toBe('Work');
  });

  it('should clear suggestions when rejectSuggestions is called', () => {
    component['suggestions'].set({ category: 'Work', priority: 'HIGH', tags: [], effortEstimate: 'Small', confidence: 0.9 });
    component.rejectSuggestions();
    expect(component.suggestions()).toBeNull();
  });
});
