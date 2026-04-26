import { Component, OnInit, signal, Input } from '@angular/core';
import { RouterLink, Router } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TasksService, Task, TaskStatus, TagSuggestions } from '../../core/services/tasks.service';
import { AuthService } from '../../core/services/auth.service';
import { ChatPanelComponent } from '../chat/chat-panel.component';

@Component({
  selector: 'app-task-detail',
  standalone: true,
  imports: [RouterLink, DatePipe, FormsModule, ChatPanelComponent],
  template: `
    <div class="detail-page">
      <div class="detail-topbar">
        <a routerLink="/tasks" class="back">← Back to Tasks</a>
        @if (authService.isAdmin() && task()) {
          <button class="delete-btn" (click)="deleteTask()" [disabled]="deleting()">
            {{ deleting() ? 'Deleting…' : '🗑 Delete Task' }}
          </button>
        }
      </div>
      @if (!chatOpen()) {
        <button class="ai-fab" (click)="chatOpen.set(true)" title="Open AI Assistant">
          <span class="fab-dot"></span>
          <span class="fab-icon">✦</span>
          Ask AI
        </button>
      }
      <app-chat-panel [open]="chatOpen()" (closePanel)="chatOpen.set(false)" />

      @if (task()) {
        <div class="detail-card">
          <div class="detail-header">
            <h1>{{ task()!.title }}</h1>
            <div class="badge-row">
              <span class="badge">{{ task()!.status }}</span>
              <span class="badge">{{ task()!.priority }}</span>
              @if (task()!.category) { <span class="badge">{{ task()!.category }}</span> }
            </div>
          </div>

          @if (task()!.description) {
            <p class="description">{{ task()!.description }}</p>
          }

          <div class="meta-grid">
            <div>
              <label>Created</label>
              <span>{{ task()!.createdAt | date:'medium' }}</span>
            </div>
            @if (task()!.dueDate) {
              <div>
                <label>Due</label>
                <span [class.overdue]="isOverdue(task()!.dueDate!)">
                  {{ task()!.dueDate | date:'mediumDate' }}
                </span>
              </div>
            }
            @if (task()!.assignee) {
              <div>
                <label>Assignee</label>
                <span>{{ task()!.assignee!.name }}</span>
              </div>
            }
          </div>

          @if (task()!.tags.length) {
            <div class="tag-row">
              @for (tag of task()!.tags; track tag) {
                <span class="tag">{{ tag }}</span>
              }
            </div>
          }

          <!-- Status update -->
          <div class="status-update">
            <label>Update Status</label>
            <div class="status-buttons">
              @for (s of statuses; track s) {
                <button
                  [class.active]="task()!.status === s"
                  (click)="updateStatus(s)"
                >{{ s.replace('_', ' ') }}</button>
              }
            </div>
          </div>

          <!-- AI Tag Suggestions -->
          @if (!suggestions() && !suggestionsLoading()) {
            <button class="suggest-btn" (click)="loadSuggestions()">✨ Suggest Tags with AI</button>
          }
          @if (suggestionsLoading()) {
            <p class="suggest-loading">Generating suggestions…</p>
          }
          @if (suggestions()) {
            <div class="suggestions-panel">
              <h3>AI Tag Suggestions <span class="confidence">({{ (suggestions()!.confidence * 100).toFixed(0) }}% confident)</span></h3>
              <div class="suggestion-row">
                <span class="label">Category:</span><span>{{ suggestions()!.category }}</span>
              </div>
              <div class="suggestion-row">
                <span class="label">Priority:</span><span>{{ suggestions()!.priority }}</span>
              </div>
              <div class="suggestion-row">
                <span class="label">Tags:</span><span>{{ suggestions()!.tags.join(', ') }}</span>
              </div>
              <div class="suggestion-row">
                <span class="label">Effort:</span><span>{{ suggestions()!.effortEstimate }}</span>
              </div>
              <div class="suggestion-actions">
                <button class="accept-btn" (click)="acceptSuggestions()">Accept</button>
                <button class="reject-btn" (click)="rejectSuggestions()">Dismiss</button>
              </div>
            </div>
          }

          <!-- Activity log -->
          <div class="activity">
            <h3>Activity</h3>
            @for (entry of activity(); track entry.id) {
              <div class="activity-entry">
                <span class="action">{{ entry.action }}</span>
                <span class="by">by {{ entry.user.name }}</span>
                <span class="when">{{ entry.createdAt | date:'short' }}</span>
              </div>
            }
          </div>
        </div>
      } @else if (loading()) {
        <div class="loading">Loading…</div>
      } @else if (notFound()) {
        <div class="not-found">
          <p>Task not found</p>
          <a routerLink="/tasks" class="back">← Back to Tasks</a>
        </div>
      }
    </div>
  `,
  styles: [`
    .detail-page { max-width:820px; margin:0 auto; padding:32px 28px; min-height:100vh; background:var(--bg-page); }
    .detail-topbar { display:flex; align-items:center; justify-content:space-between; margin-bottom:24px; }
    .back { display:inline-flex; align-items:center; gap:6px; color:var(--text-secondary); font-size:.875rem; font-weight:500; text-decoration:none; padding:7px 14px; border:1.5px solid var(--border-color); border-radius:var(--radius-md); background:#fff; transition:all .15s; }
    .back:hover { border-color:var(--color-primary); color:var(--color-primary); }
.detail-card { background:#fff; border-radius:var(--radius-xl); padding:32px; border:1px solid var(--border-color); box-shadow:var(--shadow-sm); }
    .detail-header { margin-bottom:22px; }
    h1 { margin:0 0 14px; font-size:1.6rem; font-weight:700; letter-spacing:-.03em; line-height:1.3; }
    .badge-row { display:flex; gap:7px; flex-wrap:wrap; }
    .badge { padding:3px 11px; background:var(--bg-page); border:1px solid var(--border-color); border-radius:var(--radius-pill); font-size:.75rem; font-weight:600; color:var(--text-secondary); }
    .description { color:var(--text-secondary); line-height:1.7; margin-bottom:24px; font-size:.9rem; padding:16px; background:var(--bg-page); border-radius:var(--radius-md); border:1px solid var(--border-light); }
    .meta-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(140px,1fr)); gap:16px; margin-bottom:24px; padding:20px; background:var(--bg-page); border-radius:var(--radius-md); border:1px solid var(--border-light); }
    .meta-grid label { display:block; font-size:.7rem; font-weight:600; text-transform:uppercase; letter-spacing:.05em; color:var(--text-muted); margin-bottom:4px; }
    .meta-grid span { font-size:.9rem; font-weight:600; color:var(--text-primary); }
    .overdue { color:#dc2626 !important; }
    .tag-row { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:24px; }
    .tag { background:var(--bg-page); border:1px solid var(--border-color); padding:3px 10px; border-radius:var(--radius-pill); font-size:.78rem; color:var(--text-secondary); }
    .status-update { margin-bottom:24px; }
    .status-update label { display:block; font-size:.78rem; font-weight:600; text-transform:uppercase; letter-spacing:.05em; color:var(--text-muted); margin-bottom:10px; }
    .status-buttons { display:flex; flex-wrap:wrap; gap:7px; }
    .status-buttons button { padding:7px 14px; border:1.5px solid var(--border-color); border-radius:var(--radius-md); cursor:pointer; font-size:.8rem; font-weight:500; background:#fff; color:var(--text-secondary); transition:all .15s; }
    .status-buttons button:hover { border-color:var(--color-primary); color:var(--color-primary); }
    .status-buttons button.active { background:var(--color-primary); color:#fff; border-color:var(--color-primary); }
    .activity h3 { margin:0 0 14px; font-size:.95rem; font-weight:700; }
    .activity-entry { display:flex; gap:12px; align-items:flex-start; padding:10px 0; border-bottom:1px solid var(--border-light); font-size:.825rem; }
    .activity-entry:last-child { border-bottom:none; }
    .action { font-weight:600; color:var(--text-primary); }
    .by,.when { color:var(--text-muted); }
    .loading { text-align:center; padding:80px; color:var(--text-secondary); }
    .not-found { text-align:center; padding:80px; color:var(--text-secondary); }
    .delete-btn { padding:7px 16px; background:#fee2e2; color:#dc2626; border:1.5px solid #fca5a5; border-radius:var(--radius-md); cursor:pointer; font-size:.85rem; font-weight:600; transition:all .15s; }
    .delete-btn:hover { background:#dc2626; color:#fff; border-color:#dc2626; }
    .delete-btn:disabled { opacity:.5; cursor:not-allowed; }
    .suggest-btn { margin-bottom:18px; padding:8px 16px; background:var(--color-primary-light); border:1.5px dashed var(--color-primary); border-radius:var(--radius-md); cursor:pointer; color:var(--color-primary); font-size:.85rem; font-weight:600; transition:all .15s; }
    .suggest-btn:hover { background:var(--color-primary-mid); }
    .suggest-loading { color:var(--color-primary); font-size:.85rem; margin-bottom:16px; font-weight:500; }
    .suggestions-panel { background:var(--color-primary-light); border:1.5px solid var(--color-primary-mid); border-radius:var(--radius-lg); padding:18px; margin-bottom:22px; }
    .suggestions-panel h3 { margin:0 0 12px; font-size:.9rem; font-weight:700; color:var(--color-primary); }
    .confidence { font-size:.78rem; color:var(--text-muted); font-weight:400; }
    .suggestion-row { display:flex; gap:8px; margin-bottom:8px; font-size:.85rem; align-items:center; }
    .suggestion-row .label { color:var(--text-muted); min-width:76px; font-size:.75rem; font-weight:600; text-transform:uppercase; letter-spacing:.04em; }
    .suggestion-actions { display:flex; gap:8px; margin-top:14px; }
    .accept-btn { padding:7px 18px; background:var(--color-primary); color:#fff; border:none; border-radius:var(--radius-md); cursor:pointer; font-size:.85rem; font-weight:600; transition:background .15s; }
    .accept-btn:hover { background:var(--color-primary-hover); }
    .reject-btn { padding:7px 18px; background:transparent; border:1.5px solid var(--border-color); border-radius:var(--radius-md); cursor:pointer; font-size:.85rem; color:var(--text-secondary); transition:background .15s; }
    .reject-btn:hover { background:var(--bg-hover); }
  `],
})
export class TaskDetailComponent implements OnInit {
  @Input() id!: string;

  task = signal<Task | null>(null);
  activity = signal<import('../../core/services/tasks.service').ActivityEntry[]>([]);
  loading = signal(true);
  notFound = signal(false);
  suggestions = signal<TagSuggestions | null>(null);
  suggestionsLoading = signal(false);
  chatOpen = signal(false);
  deleting = signal(false);
  statuses: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'BLOCKED'];

  constructor(
    private readonly tasksService: TasksService,
    readonly authService: AuthService,
    private readonly router: Router,
  ) {}

  ngOnInit() {
    this.loading.set(true);
    this.tasksService.getTask(this.id).subscribe({
      next: res => {
        this.task.set(res.data);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        if (err.status === 404) this.notFound.set(true);
      },
    });
    this.tasksService.getActivity(this.id).subscribe({
      next: res => this.activity.set(res.data),
      error: () => { /* activity is supplementary — fail silently */ },
    });
  }

  updateStatus(status: TaskStatus) {
    this.tasksService.updateTask(this.id, { status }).subscribe(res => this.task.set(res.data));
  }

  loadSuggestions() {
    this.suggestionsLoading.set(true);
    this.tasksService.getTagSuggestions(this.id).subscribe({
      next: res => { this.suggestions.set(res.data); this.suggestionsLoading.set(false); },
      error: () => this.suggestionsLoading.set(false),
    });
  }

  acceptSuggestions() {
    const s = this.suggestions();
    if (!s) return;
    this.suggestions.set(null);

    this.tasksService.submitTagFeedback(this.id, {
      suggestedCategory: s.category,
      suggestedPriority: s.priority,
      suggestedTags: s.tags,
      acceptedCategory: s.category,
      acceptedPriority: s.priority,
      acceptedTags: s.tags,
      wasAccepted: true,
    }).subscribe({ error: () => {} }); // fire-and-forget telemetry

    this.tasksService.updateTask(this.id, {
      category: s.category,
      priority: s.priority as Task['priority'],
      tags: s.tags,
    }).subscribe({
      next: res => this.task.set(res.data),
      error: () => { /* leave current task state — update failed silently */ },
    });
  }

  rejectSuggestions() {
    const s = this.suggestions();
    if (!s) return;
    this.suggestions.set(null);

    this.tasksService.submitTagFeedback(this.id, {
      suggestedCategory: s.category,
      suggestedPriority: s.priority,
      suggestedTags: s.tags,
      wasAccepted: false,
    }).subscribe({ error: () => {} }); // fire-and-forget telemetry
  }

  isOverdue(dueDate: string) { return new Date(dueDate) < new Date(); }

  deleteTask() {
    if (!confirm('Are you sure you want to delete this task? This cannot be undone.')) return;
    this.deleting.set(true);
    this.tasksService.deleteTask(this.id).subscribe({
      next: () => this.router.navigate(['/tasks']),
      error: () => this.deleting.set(false),
    });
  }
}
