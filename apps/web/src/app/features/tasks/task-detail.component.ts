import { Component, OnInit, signal, Input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TasksService, Task, TaskStatus } from '../../core/services/tasks.service';

@Component({
  selector: 'app-task-detail',
  standalone: true,
  imports: [RouterLink, DatePipe, FormsModule],
  template: `
    <div class="detail-page">
      <a routerLink="/tasks" class="back">← Back to Tasks</a>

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
    .detail-page { max-width:800px; margin:32px auto; padding:0 24px; }
    .back { display:inline-block; margin-bottom:20px; color:var(--color-primary); text-decoration:none; }
    .detail-card { background:var(--bg-primary); border-radius:16px; padding:32px; }
    .detail-header { margin-bottom:20px; }
    h1 { margin:0 0 12px; font-size:1.75rem; }
    .badge-row { display:flex; gap:8px; flex-wrap:wrap; }
    .badge { padding:4px 12px; background:var(--bg-secondary); border-radius:20px; font-size:.8rem; font-weight:600; }
    .description { color:var(--text-secondary); line-height:1.6; margin-bottom:20px; }
    .meta-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(150px,1fr)); gap:16px; margin-bottom:20px; }
    .meta-grid label { display:block; font-size:.75rem; color:var(--text-secondary); margin-bottom:4px; }
    .meta-grid span { font-weight:500; }
    .overdue { color:#dc2626; }
    .tag-row { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:24px; }
    .tag { background:var(--bg-secondary); padding:4px 10px; border-radius:20px; font-size:.8rem; }
    .status-update { margin-bottom:24px; }
    .status-update label { display:block; font-size:.875rem; font-weight:600; margin-bottom:8px; }
    .status-buttons { display:flex; flex-wrap:wrap; gap:8px; }
    .status-buttons button { padding:7px 14px; border:1px solid var(--border-color); border-radius:8px; cursor:pointer; font-size:.875rem; background:var(--bg-input); }
    .status-buttons button.active { background:var(--color-primary); color:#fff; border-color:var(--color-primary); }
    .activity h3 { margin-bottom:16px; }
    .activity-entry { display:flex; gap:12px; align-items:center; padding:8px 0; border-bottom:1px solid var(--border-color); font-size:.875rem; }
    .action { font-weight:600; }
    .by,.when { color:var(--text-secondary); }
    .loading { text-align:center; padding:60px; color:var(--text-secondary); }
    .not-found { text-align:center; padding:60px; color:var(--text-secondary); }
  `],
})
export class TaskDetailComponent implements OnInit {
  @Input() id!: string;

  task = signal<Task | null>(null);
  activity = signal<import('../../core/services/tasks.service').ActivityEntry[]>([]);
  loading = signal(true);
  notFound = signal(false);
  statuses: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'BLOCKED'];

  constructor(private readonly tasksService: TasksService) {}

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
    this.tasksService.getActivity(this.id).subscribe(res => this.activity.set(res.data));
  }

  updateStatus(status: TaskStatus) {
    this.tasksService.updateTask(this.id, { status }).subscribe(res => this.task.set(res.data));
  }

  isOverdue(dueDate: string) { return new Date(dueDate) < new Date(); }
}
