import { Component, OnInit, signal, effect, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SlicePipe, DatePipe } from '@angular/common';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { TasksService, Task, TaskFilter, TaskStatus, TaskPriority, TagSuggestions } from '../../core/services/tasks.service';
import { AuthService } from '../../core/services/auth.service';
import { ChatService } from '../../core/services/chat.service';
import { ChatPanelComponent } from '../chat/chat-panel.component';

const STATUS_COLORS: Record<TaskStatus, string> = {
  TODO:        '#374151',
  IN_PROGRESS: '#1d4ed8',
  IN_REVIEW:   '#6d28d9',
  DONE:        '#15803d',
  BLOCKED:     '#dc2626',
};
const STATUS_BG: Record<TaskStatus, string> = {
  TODO:        '#f3f4f6',
  IN_PROGRESS: '#dbeafe',
  IN_REVIEW:   '#ede9fe',
  DONE:        '#dcfce7',
  BLOCKED:     '#fee2e2',
};

const PRIORITY_COLORS: Record<TaskPriority, string> = {
  CRITICAL: '#ef4444',
  HIGH:     '#f97316',
  MEDIUM:   '#eab308',
  LOW:      '#22c55e',
};

@Component({
  selector: 'app-task-list',
  standalone: true,
  imports: [FormsModule, RouterLink, ChatPanelComponent, ScrollingModule, SlicePipe, DatePipe],
  template: `
    <div class="app-layout">
      <!-- Sidebar -->
      <aside class="app-sidebar">
        <div class="sidebar-logo">
          <div class="sidebar-logo-icon">✦</div>
          AI Tasks
        </div>
        <nav class="sidebar-nav">
          <a routerLink="/dashboard" class="nav-item">
            <svg class="nav-icon" viewBox="0 0 20 20" fill="currentColor"><path d="M10.707 2.293a1 1 0 00-1.414 0l-7 7a1 1 0 001.414 1.414L4 10.414V17a1 1 0 001 1h2a1 1 0 001-1v-2a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 001 1h2a1 1 0 001-1v-6.586l.293.293a1 1 0 001.414-1.414l-7-7z"/></svg>
            Home
          </a>
          <button class="nav-item" (click)="chatOpen.set(true)">
            <svg class="nav-icon" viewBox="0 0 20 20" fill="currentColor"><path d="M2 5a2 2 0 012-2h7a2 2 0 012 2v4a2 2 0 01-2 2H9l-3 3v-3H4a2 2 0 01-2-2V5z"/><path d="M15 7v2a4 4 0 01-4 4H9.828l-1.766 1.767c.28.149.599.233.938.233h2l3 3v-3h2a2 2 0 002-2V9a2 2 0 00-2-2h-1z"/></svg>
            AI Assistant
          </button>
          <a routerLink="/tasks" class="nav-item active">
            <svg class="nav-icon" viewBox="0 0 20 20" fill="currentColor"><path d="M9 2a1 1 0 000 2h2a1 1 0 100-2H9z"/><path fill-rule="evenodd" d="M4 5a2 2 0 012-2 3 3 0 003 3h2a3 3 0 003-3 2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm3 4a1 1 0 000 2h.01a1 1 0 100-2H7zm3 0a1 1 0 000 2h3a1 1 0 100-2h-3zm-3 4a1 1 0 100 2h.01a1 1 0 100-2H7zm3 0a1 1 0 100 2h3a1 1 0 100-2h-3z" clip-rule="evenodd"/></svg>
            My Tasks
          </a>
          @if (authService.isAdmin()) {
            <a routerLink="/admin" class="nav-item">
              <svg class="nav-icon" viewBox="0 0 20 20" fill="currentColor"><path d="M13 6a3 3 0 11-6 0 3 3 0 016 0zM18 8a2 2 0 11-4 0 2 2 0 014 0zM14 15a4 4 0 00-8 0v1h8v-1zM6 8a2 2 0 11-4 0 2 2 0 014 0zM16 18v-1a5.972 5.972 0 00-.75-2.906A3.005 3.005 0 0119 15v1h-3zM4.75 12.094A5.973 5.973 0 004 15v1H1v-1a3 3 0 013.75-2.906z"/></svg>
              Members
            </a>
          }
        </nav>
        <div class="sidebar-user">
          <div class="user-avatar-sm">{{ (authService.currentUser()?.name ?? 'U').charAt(0).toUpperCase() }}</div>
          <div class="user-info-sm">
            <div class="user-name-sm">{{ authService.currentUser()?.name ?? 'User' }}</div>
            <div class="user-role-sm">{{ authService.currentRole() }}</div>
          </div>
        </div>
      </aside>

      <!-- Main content -->
      <main class="app-main" style="padding:28px 32px">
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

            <button class="sort-due-btn" (click)="toggleSortByDue()" [class.active]="filter.sortByDue" title="Sort by due date">
              📅 Due {{ !filter.sortByDue ? '' : filter.sortByDue === 'asc' ? '↑' : '↓' }}
            </button>
          </div>

          @if (authService.currentRole() !== 'VIEWER') {
            <button class="btn-primary" (click)="showCreateForm.set(true)">+ New Task</button>
          }
        </div>

        <!-- Create task form -->
        @if (showCreateForm()) {
          <div class="create-form-overlay" (click)="showCreateForm.set(false)">
            <div class="create-form" (click)="$event.stopPropagation()">
              <h2>New Task</h2>
              <div class="field">
                <label>Title *</label>
                <input type="text" [(ngModel)]="newTask.title" (input)="onTitleChange()" placeholder="Task title" />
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
              @if (suggestionsLoading()) {
                <p class="suggest-hint">✨ Generating AI suggestions…</p>
              }
              @if (tagSuggestions()) {
                <div class="suggestions">
                  <p>✨ AI Suggestions <span class="conf">({{ (tagSuggestions()!.confidence * 100).toFixed(0) }}% confident)</span> — click to apply</p>
                  <div class="chips">
                    <span class="chip category" [class.applied]="newTask.category === tagSuggestions()!.category" (click)="applyCategory()">
                      📁 {{ tagSuggestions()!.category }}
                    </span>
                    <span class="chip priority" [class.applied]="newTask.priority === tagSuggestions()!.priority" (click)="applyPriority()">
                      ⚡ {{ tagSuggestions()!.priority }}
                    </span>
                    <span class="chip effort" [class.applied]="newTask.effortEstimate === tagSuggestions()!.effortEstimate" (click)="applyEffort()">
                      ⏱ {{ tagSuggestions()!.effortEstimate }}
                    </span>
                    @for (tag of tagSuggestions()!.tags; track tag) {
                      <span class="chip tag" [class.applied]="isTagSelected(tag)" (click)="toggleTag(tag)">
                        #{{ tag }}
                      </span>
                    }
                  </div>
                  <button class="apply-all-btn" (click)="applyAllSuggestions()">Apply All</button>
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
            <div class="empty-illustration">📋</div>
            <h3 class="empty-title">{{ filter.search ? 'No matching tasks' : 'No tasks yet' }}</h3>
            <p class="empty-desc">
              {{ filter.search
                ? 'Try a different search term or clear the filter.'
                : 'Create your first task or ask the AI assistant to create one for you.'
              }}
            </p>
            @if (!filter.search && authService.currentRole() !== 'VIEWER') {
              <button class="btn-primary" (click)="showCreateForm.set(true)" style="margin-top:16px">+ Create First Task</button>
            }
          </div>
        } @else {
          <cdk-virtual-scroll-viewport itemSize="64" class="task-viewport">
            <div class="task-grid">
              @for (task of tasksService.tasks(); track task.id) {
                <div class="task-card" [routerLink]="['/tasks', task.id]">
                  <div class="task-priority-dot" [style.background]="getPriorityColor(task.priority)"></div>
                  <div class="task-body">
                    <div class="task-title">{{ task.title }}</div>
                    @if (task.description) {
                      <div class="task-desc">{{ task.description | slice:0:80 }}{{ task.description.length > 80 ? '…' : '' }}</div>
                    }
                  </div>
                  <div class="task-meta">
                    <span class="status-badge" [style.background]="getStatusBg(task.status)" [style.color]="getStatusColor(task.status)">
                      {{ task.status.replace('_', ' ') }}
                    </span>
                    @if (task.recurrence) {
                      <span class="recurrence-badge" [title]="'Repeats ' + task.recurrence">🔁 {{ task.recurrence }}</span>
                    }
                    @if (task.dueDate && isOverdue(task.dueDate) && task.status !== 'DONE') {
                      <span class="overdue-badge">OVERDUE</span>
                    }
                    @if (task.dueDate) {
                      <span class="task-footer" [class.overdue]="isOverdue(task.dueDate) && task.status !== 'DONE'">
                        {{ task.dueDate | date:'MMM d' }}
                      </span>
                    }
                    @if (task.assignee) {
                      <span class="task-footer">{{ task.assignee.name }}</span>
                    }
                  </div>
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
      @if (!chatOpen()) {
        <button class="ai-fab" (click)="chatOpen.set(true)" title="Open AI Assistant">
          <span class="fab-dot"></span>
          <span class="fab-icon">✦</span>
          Ask AI
        </button>
      }
      <app-chat-panel [open]="chatOpen()" (closePanel)="chatOpen.set(false)" />
    </div>
  `,
  styles: [`
    /* Toolbar */
    .toolbar { display:flex; align-items:center; gap:12px; margin-bottom:22px; flex-wrap:wrap; }
    .toolbar h1 { margin:0; font-size:1.4rem; font-weight:700; letter-spacing:-.02em; flex-shrink:0; }
    .filters { display:flex; gap:8px; flex:1; flex-wrap:wrap; align-items:center; }
    .search-wrap { display:flex; gap:0; flex:1; min-width:200px; background:#fff; border:1.5px solid var(--border-color); border-radius:var(--radius-md); overflow:hidden; transition:border-color .15s,box-shadow .15s; }
    .search-wrap:focus-within { border-color:var(--color-primary); box-shadow:0 0 0 3px rgba(99,102,241,.1); }
    .search-input { flex:1; padding:9px 14px; border:none; background:transparent; color:var(--text-primary); outline:none; font-size:.875rem; }
    .search-input::placeholder { color:var(--text-muted); }
    .toggle-search { padding:8px 14px; border:none; border-left:1px solid var(--border-color); cursor:pointer; background:var(--bg-input); font-size:.78rem; font-weight:600; color:var(--text-secondary); transition:background .15s; white-space:nowrap; }
    .toggle-search.active { background:var(--color-primary); color:#fff; }
    select { padding:9px 12px; border:1.5px solid var(--border-color); border-radius:var(--radius-md); background:#fff; color:var(--text-primary); font-size:.875rem; outline:none; cursor:pointer; }
    select:focus { border-color:var(--color-primary); }
    .btn-primary { padding:9px 18px; background:var(--color-primary); color:#fff; border:none; border-radius:var(--radius-md); cursor:pointer; font-weight:600; font-size:.875rem; white-space:nowrap; transition:background .15s,box-shadow .15s; }
    .btn-primary:hover { background:var(--color-primary-hover); box-shadow:0 4px 12px rgba(99,102,241,.35); }
    .btn-secondary { padding:9px 18px; background:#fff; color:var(--text-secondary); border:1.5px solid var(--border-color); border-radius:var(--radius-md); cursor:pointer; font-size:.875rem; transition:background .15s; }
    .btn-secondary:hover { background:var(--bg-hover); }

    /* Task list rows */
    .task-viewport { height:calc(100vh - 200px); }
    .task-grid { display:flex; flex-direction:column; gap:8px; }
    .task-card {
      background:#fff; border-radius:var(--radius-md); padding:14px 18px;
      cursor:pointer; border:1.5px solid var(--border-color);
      display:flex; align-items:center; gap:14px;
      transition:box-shadow var(--transition), border-color var(--transition), transform var(--transition);
    }
    .task-card:hover { box-shadow:var(--shadow-md); border-color:var(--color-primary-mid); transform:translateY(-1px); }
    .task-priority-dot { width:10px; height:10px; border-radius:50%; flex-shrink:0; }
    .task-body { flex:1; min-width:0; }
    .task-title { font-size:.9rem; font-weight:600; color:var(--text-primary); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .task-desc { color:var(--text-muted); font-size:.8rem; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .task-meta { display:flex; gap:8px; align-items:center; flex-shrink:0; flex-wrap:wrap; }
    .task-header { display:flex; gap:6px; margin-bottom:6px; }
    .priority-badge,.status-badge { padding:2px 9px; border-radius:var(--radius-pill); font-size:.7rem; font-weight:600; }
    .task-footer { display:flex; gap:10px; font-size:.78rem; color:var(--text-secondary); margin-top:6px; }
    .overdue { color:#dc2626 !important; font-weight:600; }
    .tag-row { display:flex; flex-wrap:wrap; gap:4px; margin-top:6px; }
    .tag { background:var(--bg-page); padding:2px 8px; border-radius:var(--radius-pill); font-size:.72rem; color:var(--text-secondary); border:1px solid var(--border-color); }
    .recurrence-badge { padding:2px 8px; background:#f0fdf4; color:#15803d; border:1px solid #86efac; border-radius:var(--radius-pill); font-size:.72rem; font-weight:600; }
    .overdue-badge { padding:2px 8px; background:#fef2f2; color:#dc2626; border:1px solid #fca5a5; border-radius:var(--radius-pill); font-size:.7rem; font-weight:700; letter-spacing:.04em; }
    .sort-due-btn { padding:9px 12px; border:1.5px solid var(--border-color); border-radius:var(--radius-md); cursor:pointer; background:#fff; font-size:.8rem; font-weight:600; color:var(--text-secondary); transition:all .15s; white-space:nowrap; }
    .sort-due-btn.active { border-color:var(--color-primary); color:var(--color-primary); background:var(--color-primary-light); }
    .sort-due-btn:hover { background:var(--bg-hover); }

    /* States */
    .loading,.empty-state { text-align:center; padding:80px 40px; color:var(--text-secondary); }
    .empty-illustration { font-size:3rem; margin-bottom:14px; }
    .empty-title { font-size:1.1rem; font-weight:700; color:var(--text-primary); margin:0 0 8px; }
    .empty-desc { font-size:.875rem; color:var(--text-secondary); max-width:360px; margin:0 auto; line-height:1.6; }
    .error-state { text-align:center; padding:60px; color:#dc2626; }
    .error-state button { margin-top:12px; }

    /* Pagination */
    .pagination { display:flex; align-items:center; gap:10px; margin-top:20px; justify-content:center; font-size:.875rem; color:var(--text-secondary); }
    .pagination button { padding:7px 16px; border:1.5px solid var(--border-color); border-radius:var(--radius-md); cursor:pointer; background:#fff; font-size:.875rem; transition:background .15s; }
    .pagination button:hover:not(:disabled) { background:var(--bg-hover); }
    .pagination button:disabled { opacity:.4; cursor:not-allowed; }

    /* Create form modal */
    .create-form-overlay { position:fixed; inset:0; background:rgba(15,23,42,.35); backdrop-filter:blur(4px); display:flex; align-items:center; justify-content:center; z-index:200; animation:fadeIn .15s ease; }
    .create-form { background:#fff; border-radius:var(--radius-xl); padding:32px; width:520px; max-width:95vw; box-shadow:var(--shadow-lg); border:1px solid var(--border-color); }
    .create-form h2 { margin:0 0 22px; font-size:1.25rem; font-weight:700; letter-spacing:-.02em; }
    .field { display:flex; flex-direction:column; gap:5px; margin-bottom:14px; }
    .field label { font-size:.75rem; font-weight:600; color:var(--text-secondary); text-transform:uppercase; letter-spacing:.05em; }
    .field input,.field select,.field textarea { padding:10px 13px; border:1.5px solid var(--border-color); border-radius:var(--radius-md); font-size:.9rem; background:var(--bg-input); color:var(--text-primary); font-family:inherit; outline:none; transition:border-color .15s,box-shadow .15s; }
    .field input:focus,.field select:focus,.field textarea:focus { border-color:var(--color-primary); box-shadow:0 0 0 3px rgba(99,102,241,.1); }
    .row { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
    .form-actions { display:flex; gap:10px; justify-content:flex-end; margin-top:22px; }
    .suggest-hint { color:var(--color-primary); font-size:.8rem; margin:0 0 8px; font-weight:500; }
    .suggestions { background:var(--color-primary-light); border-radius:var(--radius-md); padding:14px; margin-bottom:16px; border:1.5px solid var(--color-primary-mid); }
    .suggestions p { margin:0 0 10px; font-size:.875rem; font-weight:600; color:var(--color-primary); }
    .conf { font-weight:400; color:var(--text-secondary); font-size:.78rem; }
    .chips { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:10px; }
    .chip { padding:4px 12px; border-radius:var(--radius-pill); font-size:.78rem; cursor:pointer; border:1.5px dashed; transition:all .15s; }
    .chip.applied { border-style:solid; font-weight:600; opacity:1; }
    .chip:not(.applied) { opacity:.65; }
    .chip.category { background:var(--chip-category-bg); color:var(--chip-category-text); border-color:var(--chip-category-border); }
    .chip.priority  { background:var(--chip-priority-bg);  color:var(--chip-priority-text);  border-color:var(--chip-priority-border); }
    .chip.effort    { background:#e0f2fe; color:#0369a1; border-color:#38bdf8; }
    .chip.tag       { background:var(--chip-tag-bg);       color:var(--chip-tag-text);       border-color:var(--chip-tag-border); }
    .apply-all-btn  { padding:4px 14px; font-size:.78rem; background:var(--color-primary); color:#fff; border:none; border-radius:var(--radius-pill); cursor:pointer; font-weight:600; }
  `],
})
export class TaskListComponent implements OnInit {
  filter: TaskFilter = { page: 1, limit: 20, status: '' as any, priority: '' as any };
  error = signal('');
  showCreateForm = signal(false);
  chatOpen = signal(false);
  tagSuggestions = signal<TagSuggestions | null>(null);
  suggestionsLoading = signal(false);
  selectedTags = signal<Set<string>>(new Set());
  newTask: Partial<{ title: string; description: string; priority: TaskPriority; dueDate: string; category: string; tags: string[]; effortEstimate: string }> = { priority: 'MEDIUM' };

  private searchDebounce: ReturnType<typeof setTimeout> | null = null;
  private suggestionDebounce: ReturnType<typeof setTimeout> | null = null;

  private readonly chatService = inject(ChatService);

  constructor(readonly tasksService: TasksService, readonly authService: AuthService) {
    effect(() => {
      const n = this.chatService.taskMutated();
      if (n > 0) this.loadTasks();
    });
  }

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

  toggleSortByDue() {
    this.filter = { ...this.filter, sortByDue: this.filter.sortByDue === 'asc' ? 'desc' : 'asc', page: 1 };
    this.loadTasks();
  }

  onTitleChange() {
    const title = this.newTask.title?.trim() ?? '';
    if (this.suggestionDebounce) clearTimeout(this.suggestionDebounce);
    if (title.length < 3) { this.tagSuggestions.set(null); return; }

    this.suggestionsLoading.set(true);
    this.suggestionDebounce = setTimeout(() => {
      this.tasksService.suggestTagsPreCreate(title, this.newTask.description).subscribe({
        next: res => {
          this.tagSuggestions.set(res.data);
          this.suggestionsLoading.set(false);
        },
        error: () => this.suggestionsLoading.set(false),
      });
    }, 1200);
  }

  createTask() {
    if (!this.newTask.title) return;
    const payload = {
      ...this.newTask,
      tags: this.selectedTags().size > 0 ? Array.from(this.selectedTags()) : undefined,
    };
    this.tasksService.createTask(payload).subscribe({
      next: () => {
        this.showCreateForm.set(false);
        this.newTask = { priority: 'MEDIUM' };
        this.tagSuggestions.set(null);
        this.selectedTags.set(new Set());
        this.loadTasks();
      },
      error: () => {},
    });
  }

  applyCategory() {
    const s = this.tagSuggestions();
    if (s) this.newTask = { ...this.newTask, category: s.category };
  }

  applyPriority() {
    const s = this.tagSuggestions();
    if (s) this.newTask = { ...this.newTask, priority: s.priority as TaskPriority };
  }

  applyEffort() {
    const s = this.tagSuggestions();
    if (s) this.newTask = { ...this.newTask, effortEstimate: s.effortEstimate };
  }

  toggleTag(tag: string) {
    const current = new Set(this.selectedTags());
    if (current.has(tag)) { current.delete(tag); } else { current.add(tag); }
    this.selectedTags.set(current);
  }

  isTagSelected(tag: string) { return this.selectedTags().has(tag); }

  applyAllSuggestions() {
    const s = this.tagSuggestions();
    if (!s) return;
    this.newTask = { ...this.newTask, category: s.category, priority: s.priority as TaskPriority, effortEstimate: s.effortEstimate };
    this.selectedTags.set(new Set(s.tags));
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
  getStatusBg(status: TaskStatus) { return STATUS_BG[status]; }
  getPriorityColor(priority: TaskPriority) { return PRIORITY_COLORS[priority]; }
  isOverdue(dueDate: string) { return new Date(dueDate) < new Date(); }
}
