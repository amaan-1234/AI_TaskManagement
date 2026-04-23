import { Component, OnInit, signal, computed, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SlicePipe, DatePipe } from '@angular/common';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { TasksService, Task, TaskFilter, TaskStatus, TaskPriority } from '../../core/services/tasks.service';
import { ChatPanelComponent } from '../chat/chat-panel.component';

const STATUS_COLORS: Record<TaskStatus, string> = {
  TODO: 'var(--badge-gray-text)',
  IN_PROGRESS: 'var(--badge-blue-text)',
  IN_REVIEW: 'var(--badge-purple-text)',
  DONE: 'var(--badge-green-text)',
  BLOCKED: 'var(--badge-red-text)',
};

const PRIORITY_COLORS: Record<TaskPriority, string> = {
  CRITICAL: 'var(--badge-red-text)',
  HIGH: 'var(--badge-orange-text)',
  MEDIUM: 'var(--badge-yellow-text)',
  LOW: 'var(--badge-green-text)',
};

@Component({
  selector: 'app-task-list',
  standalone: true,
  imports: [FormsModule, RouterLink, ChatPanelComponent, ScrollingModule, SlicePipe, DatePipe],
  template: `
    <div class="layout">
      <!-- Sidebar -->
      <aside class="sidebar">
        <div class="sidebar-header">
          <span class="logo">AI Tasks</span>
        </div>
        <nav>
          <a routerLink="/dashboard" class="nav-item">Dashboard</a>
          <a routerLink="/tasks" class="nav-item active">Tasks</a>
        </nav>
        <button class="chat-btn" (click)="chatOpen.set(!chatOpen())">
          💬 Ask AI
        </button>
      </aside>

      <!-- Main content -->
      <main class="main">
        <div class="toolbar">
          <h1>Tasks</h1>
          <div class="filters">
            <!-- Search mode toggle -->
            <div class="search-wrap">
              <input
                type="text"
                [(ngModel)]="filter.search"
                placeholder="{{ filter.semanticSearch ? '🔍 Semantic search…' : '🔍 Keyword search…' }}"
                (input)="onSearchChange()"
                class="search-input"
              />
              <button class="toggle-search" (click)="toggleSemanticSearch()" [class.active]="filter.semanticSearch">
                {{ filter.semanticSearch ? 'Semantic' : 'Keyword' }}
              </button>
            </div>

            <select [(ngModel)]="filter.status" (change)="loadTasks()">
              <option value="">All Statuses</option>
              <option value="TODO">To Do</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="IN_REVIEW">In Review</option>
              <option value="DONE">Done</option>
              <option value="BLOCKED">Blocked</option>
            </select>

            <select [(ngModel)]="filter.priority" (change)="loadTasks()">
              <option value="">All Priorities</option>
              <option value="CRITICAL">Critical</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </select>
          </div>

          <button class="btn-primary" (click)="showCreateForm.set(true)">+ New Task</button>
        </div>

        <!-- Create task form -->
        @if (showCreateForm()) {
          <div class="create-form-overlay" (click)="showCreateForm.set(false)">
            <div class="create-form" (click)="$event.stopPropagation()">
              <h2>New Task</h2>
              <div class="field">
                <label>Title *</label>
                <input type="text" [(ngModel)]="newTask.title" placeholder="Task title" />
              </div>
              <div class="field">
                <label>Description</label>
                <textarea [(ngModel)]="newTask.description" rows="3" placeholder="Optional description"></textarea>
              </div>
              <div class="row">
                <div class="field">
                  <label>Priority</label>
                  <select [(ngModel)]="newTask.priority">
                    <option value="LOW">Low</option>
                    <option value="MEDIUM" selected>Medium</option>
                    <option value="HIGH">High</option>
                    <option value="CRITICAL">Critical</option>
                  </select>
                </div>
                <div class="field">
                  <label>Due Date</label>
                  <input type="date" [(ngModel)]="newTask.dueDate" />
                </div>
              </div>
              @if (tagSuggestions()) {
                <div class="suggestions">
                  <p>AI Suggestions (confidence: {{ (tagSuggestions()!.confidence * 100).toFixed(0) }}%)</p>
                  <div class="chips">
                    <span class="chip category" (click)="applyCategory()">{{ tagSuggestions()!.category }}</span>
                    <span class="chip priority" (click)="applyPriority()">{{ tagSuggestions()!.priority }}</span>
                    @for (tag of tagSuggestions()!.tags; track tag) {
                      <span class="chip tag">{{ tag }}</span>
                    }
                  </div>
                </div>
              }
              <div class="form-actions">
                <button class="btn-secondary" (click)="showCreateForm.set(false)">Cancel</button>
                <button class="btn-primary" (click)="createTask()" [disabled]="!newTask.title">Create</button>
              </div>
            </div>
          </div>
        }

        <!-- Task grid -->
        @if (tasksService.loading()) {
          <div class="loading">Loading tasks…</div>
        } @else if (error()) {
          <div class="error-state">
            <p>{{ error() }}</p>
            <button class="btn-secondary" (click)="loadTasks()">Retry</button>
          </div>
        } @else if (tasksService.tasks().length === 0) {
          <div class="empty-state">
            <p>No tasks found. Create your first task or ask the AI assistant!</p>
          </div>
        } @else {
          <cdk-virtual-scroll-viewport itemSize="180" class="task-viewport">
            <div class="task-grid">
              @for (task of tasksService.tasks(); track task.id) {
                <div class="task-card" [routerLink]="['/tasks', task.id]">
                  <div class="task-header">
                    <span class="priority-badge" [style.background]="getPriorityColor(task.priority)">
                      {{ task.priority }}
                    </span>
                    <span class="status-badge" [style.background]="getStatusColor(task.status)">
                      {{ task.status.replace('_', ' ') }}
                    </span>
                  </div>
                  <h3 class="task-title">{{ task.title }}</h3>
                  @if (task.description) {
                    <p class="task-desc">{{ task.description | slice:0:100 }}{{ task.description.length > 100 ? '…' : '' }}</p>
                  }
                  <div class="task-footer">
                    @if (task.assignee) {
                      <span class="assignee">👤 {{ task.assignee.name }}</span>
                    }
                    @if (task.dueDate) {
                      <span class="due-date" [class.overdue]="isOverdue(task.dueDate)">
                        📅 {{ task.dueDate | date:'MMM d' }}
                      </span>
                    }
                  </div>
                  @if (task.tags.length) {
                    <div class="tag-row">
                      @for (tag of task.tags.slice(0,3); track tag) {
                        <span class="tag">{{ tag }}</span>
                      }
                    </div>
                  }
                </div>
              }
            </div>
          </cdk-virtual-scroll-viewport>

          <!-- Pagination -->
          <div class="pagination">
            <button (click)="prevPage()" [disabled]="filter.page === 1">‹ Prev</button>
            <span>Page {{ filter.page }} of {{ tasksService.meta().pages }}</span>
            <button (click)="nextPage()" [disabled]="filter.page === tasksService.meta().pages">Next ›</button>
          </div>
        }
      </main>

      <!-- Chat drawer -->
      <app-chat-panel [open]="chatOpen()" (closePanel)="chatOpen.set(false)" />
    </div>
  `,
  styles: [`
    .layout { display:flex; min-height:100vh; background:var(--bg-secondary); }
    .sidebar { width:220px; background:var(--bg-primary); border-right:1px solid var(--border-color); display:flex; flex-direction:column; padding:20px 0; flex-shrink:0; }
    .sidebar-header { padding:0 20px 20px; }
    .logo { font-size:1.1rem; font-weight:700; color:var(--color-primary); }
    .nav-item { display:block; padding:10px 20px; color:var(--text-secondary); text-decoration:none; border-radius:0; transition:background .15s; }
    .nav-item:hover,.nav-item.active { background:var(--bg-secondary); color:var(--text-primary); }
    .chat-btn { margin:auto 16px 20px; padding:10px; background:var(--color-primary); color:#fff; border:none; border-radius:8px; cursor:pointer; font-weight:600; }
    .main { flex:1; padding:24px; overflow:auto; }
    .toolbar { display:flex; align-items:center; gap:12px; margin-bottom:24px; flex-wrap:wrap; }
    .toolbar h1 { margin:0; font-size:1.5rem; font-weight:700; }
    .filters { display:flex; gap:8px; flex:1; flex-wrap:wrap; }
    .search-wrap { display:flex; gap:4px; flex:1; min-width:200px; }
    .search-input { flex:1; padding:8px 12px; border:1px solid var(--border-color); border-radius:8px; background:var(--bg-input); color:var(--text-primary); }
    .toggle-search { padding:8px 12px; border:1px solid var(--border-color); border-radius:8px; cursor:pointer; background:var(--bg-primary); font-size:.8rem; }
    .toggle-search.active { background:var(--color-primary); color:#fff; border-color:var(--color-primary); }
    select { padding:8px 12px; border:1px solid var(--border-color); border-radius:8px; background:var(--bg-input); color:var(--text-primary); }
    .btn-primary { padding:9px 18px; background:var(--color-primary); color:#fff; border:none; border-radius:8px; cursor:pointer; font-weight:600; white-space:nowrap; }
    .btn-secondary { padding:9px 18px; background:transparent; color:var(--text-primary); border:1px solid var(--border-color); border-radius:8px; cursor:pointer; }
    .task-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:16px; }
    .task-card { background:var(--bg-primary); border-radius:12px; padding:16px; cursor:pointer; border:1px solid var(--border-color); transition:box-shadow .15s,transform .15s; }
    .task-card:hover { box-shadow:0 4px 16px rgba(0,0,0,.12); transform:translateY(-2px); }
    .task-header { display:flex; gap:8px; margin-bottom:10px; }
    .priority-badge,.status-badge { padding:3px 8px; border-radius:20px; font-size:.72rem; font-weight:600; color:#fff; }
    .task-title { margin:0 0 6px; font-size:1rem; font-weight:600; }
    .task-desc { color:var(--text-secondary); font-size:.875rem; margin:0 0 10px; }
    .task-footer { display:flex; gap:12px; font-size:.8rem; color:var(--text-secondary); }
    .overdue { color:#dc2626 !important; }
    .tag-row { display:flex; flex-wrap:wrap; gap:4px; margin-top:8px; }
    .tag { background:var(--bg-secondary); padding:2px 8px; border-radius:20px; font-size:.75rem; color:var(--text-secondary); }
    .pagination { display:flex; align-items:center; gap:12px; margin-top:24px; justify-content:center; }
    .pagination button { padding:8px 16px; border:1px solid var(--border-color); border-radius:8px; cursor:pointer; background:var(--bg-primary); }
    .pagination button:disabled { opacity:.5; cursor:not-allowed; }
    .task-viewport { height: calc(100vh - 220px); }
    .loading,.empty-state { text-align:center; padding:60px; color:var(--text-secondary); }
    .error-state { text-align:center; padding:60px; color:var(--error-text); }
    .error-state button { margin-top:12px; }
    .create-form-overlay { position:fixed; inset:0; background:rgba(0,0,0,.4); display:flex; align-items:center; justify-content:center; z-index:100; }
    .create-form { background:var(--bg-primary); border-radius:16px; padding:32px; width:500px; max-width:95vw; }
    .create-form h2 { margin:0 0 20px; }
    .field { display:flex; flex-direction:column; gap:6px; margin-bottom:14px; }
    .field label { font-size:.875rem; font-weight:500; color:var(--text-secondary); }
    .field input,.field select,.field textarea { padding:10px 14px; border:1px solid var(--border-color); border-radius:8px; font-size:1rem; background:var(--bg-input); color:var(--text-primary); font-family:inherit; }
    .row { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
    .form-actions { display:flex; gap:12px; justify-content:flex-end; margin-top:20px; }
    .suggestions { background:var(--bg-secondary); border-radius:8px; padding:12px; margin-bottom:16px; }
    .suggestions p { margin:0 0 8px; font-size:.875rem; font-weight:600; }
    .chips { display:flex; flex-wrap:wrap; gap:8px; }
    .chip { padding:4px 12px; border-radius:20px; font-size:.8rem; cursor:pointer; border:1px dashed; }
    .chip.category { background:var(--chip-category-bg); color:var(--chip-category-text); border-color:var(--chip-category-border); }
    .chip.priority { background:var(--chip-priority-bg); color:var(--chip-priority-text); border-color:var(--chip-priority-border); }
    .chip.tag { background:var(--chip-tag-bg); color:var(--chip-tag-text); border-color:var(--chip-tag-border); }
  `],
})
export class TaskListComponent implements OnInit {
  filter: TaskFilter = { page: 1, limit: 20 };
  error = signal('');
  showCreateForm = signal(false);
  chatOpen = signal(false);
  tagSuggestions = signal<{ category: string; priority: string; tags: string[]; confidence: number } | null>(null);
  newTask: Partial<{ title: string; description: string; priority: TaskPriority; dueDate: string }> = { priority: 'MEDIUM' };

  private searchDebounce: ReturnType<typeof setTimeout> | null = null;

  constructor(readonly tasksService: TasksService) {}

  ngOnInit() {
    this.loadTasks();
  }

  loadTasks() {
    this.error.set('');
    this.tasksService.loadTasks(this.filter).subscribe({
      error: (err) => {
        this.error.set(err?.error?.error ?? 'Failed to load tasks');
        this.tasksService.loading.set(false);
      },
    });
  }

  onSearchChange() {
    if (this.searchDebounce) clearTimeout(this.searchDebounce);
    this.searchDebounce = setTimeout(() => this.loadTasks(), 400);
  }

  toggleSemanticSearch() {
    this.filter.semanticSearch = !this.filter.semanticSearch;
    this.loadTasks();
  }

  createTask() {
    if (!this.newTask.title) return;
    this.tasksService.createTask(this.newTask).subscribe({
      next: (res) => {
        if (res.meta?.['suggestions']) {
          this.tagSuggestions.set(res.meta['suggestions'] as { category: string; priority: string; tags: string[]; confidence: number });
        }
        this.showCreateForm.set(false);
        this.newTask = { priority: 'MEDIUM' };
        this.loadTasks();
      },
    });
  }

  applyCategory() {
    const s = this.tagSuggestions();
    if (s) this.newTask = { ...this.newTask, ...({ category: s.category } as Record<string, unknown>) };
  }

  applyPriority() {
    const s = this.tagSuggestions();
    if (s) this.newTask = { ...this.newTask, priority: s.priority as TaskPriority };
  }

  prevPage() {
    if ((this.filter.page ?? 1) > 1) {
      this.filter = { ...this.filter, page: (this.filter.page ?? 1) - 1 };
      this.loadTasks();
    }
  }

  nextPage() {
    if ((this.filter.page ?? 1) < this.tasksService.meta().pages) {
      this.filter = { ...this.filter, page: (this.filter.page ?? 1) + 1 };
      this.loadTasks();
    }
  }

  getStatusColor(status: TaskStatus) { return STATUS_COLORS[status]; }
  getPriorityColor(priority: TaskPriority) { return PRIORITY_COLORS[priority]; }
  isOverdue(dueDate: string) { return new Date(dueDate) < new Date(); }
}
