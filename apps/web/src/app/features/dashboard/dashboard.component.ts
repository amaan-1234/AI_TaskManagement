import { Component, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TasksService } from '../../core/services/tasks.service';
import { AuthService } from '../../core/services/auth.service';
import { ChatPanelComponent } from '../chat/chat-panel.component';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, ChatPanelComponent],
  template: `
    <div class="layout">
      <aside class="sidebar">
        <div class="sidebar-header">
          <span class="logo">AI Tasks</span>
        </div>
        <nav>
          <a routerLink="/dashboard" class="nav-item active">Dashboard</a>
          <a routerLink="/tasks" class="nav-item">Tasks</a>
        </nav>
        <div class="user-info">
          <div class="user-avatar">{{ userInitial() }}</div>
          <span>{{ authService.currentUser()?.name ?? 'User' }}</span>
          <button class="logout-btn" (click)="authService.logout()">Sign out</button>
        </div>
      </aside>

      <main class="main">
        <h1>Dashboard</h1>

        <!-- Stats row -->
        @if (loadingStats()) {
          <div class="stats-grid skeleton">
            @for (i of [1,2,3,4]; track i) {
              <div class="stat-card">
                <div class="skeleton-value"></div>
                <div class="skeleton-label"></div>
              </div>
            }
          </div>
        } @else {
          <div class="stats-grid">
            <div class="stat-card">
              <div class="stat-value">{{ stats().total }}</div>
              <div class="stat-label">Total Tasks</div>
            </div>
            <div class="stat-card">
              <div class="stat-value in-progress">{{ stats().inProgress }}</div>
              <div class="stat-label">In Progress</div>
            </div>
            <div class="stat-card">
              <div class="stat-value done">{{ stats().done }}</div>
              <div class="stat-label">Completed</div>
            </div>
            <div class="stat-card">
              <div class="stat-value blocked">{{ stats().blocked }}</div>
              <div class="stat-label">Blocked</div>
            </div>
          </div>
        }

        <!-- Insights card -->
        @if (insights().length > 0) {
          <div class="insights-card">
            <h2>AI Insights</h2>
            @for (insight of insights(); track insight.message) {
              <div class="insight" [class]="insight.severity">
                <span class="insight-icon">
                  {{ insight.severity === 'critical' ? '🔴' : insight.severity === 'warning' ? '🟡' : '💡' }}
                </span>
                {{ insight.message }}
              </div>
            }
          </div>
        }

        <!-- Quick actions -->
        <div class="quick-actions">
          <a routerLink="/tasks" class="action-card">
            <span class="action-icon">📋</span>
            <span>View All Tasks</span>
          </a>
          <button class="action-card" (click)="chatOpen.set(true)">
            <span class="action-icon">💬</span>
            <span>Ask AI Assistant</span>
          </button>
          <button class="action-card" (click)="loadStandup()">
            <span class="action-icon">📊</span>
            <span>{{ loadingStandup() ? 'Generating…' : 'Generate Standup' }}</span>
          </button>
        </div>

        <!-- Standup report -->
        @if (standupReport()) {
          <div class="standup-card">
            <h2>Today's Standup</h2>
            <div class="standup-content" [innerHTML]="formatMarkdown(standupReport()!)"></div>
          </div>
        }
      </main>

      <app-chat-panel [open]="chatOpen()" (closePanel)="chatOpen.set(false)" />
    </div>
  `,
  styles: [`
    .layout { display:flex; min-height:100vh; background:var(--bg-secondary); }
    .sidebar { width:220px; background:var(--bg-primary); border-right:1px solid var(--border-color); display:flex; flex-direction:column; padding:20px 0; flex-shrink:0; }
    .sidebar-header { padding:0 20px 20px; }
    .logo { font-size:1.1rem; font-weight:700; color:var(--color-primary); }
    .nav-item { display:block; padding:10px 20px; color:var(--text-secondary); text-decoration:none; transition:background .15s; }
    .nav-item:hover,.nav-item.active { background:var(--bg-secondary); color:var(--text-primary); }
    .user-info { margin-top:auto; padding:16px 20px; display:flex; flex-direction:column; gap:8px; border-top:1px solid var(--border-color); font-size:.875rem; }
    .user-avatar { width:36px; height:36px; background:var(--color-primary); color:#fff; border-radius:50%; display:flex; align-items:center; justify-content:center; font-weight:700; font-size:1rem; }
    .logout-btn { padding:6px; background:none; border:1px solid var(--border-color); border-radius:6px; cursor:pointer; font-size:.8rem; color:var(--text-secondary); }
    .main { flex:1; padding:32px; overflow:auto; }
    h1 { margin:0 0 28px; font-size:1.75rem; font-weight:700; }
    .stats-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:16px; margin-bottom:24px; }
    @media(max-width:800px){.stats-grid{grid-template-columns:repeat(2,1fr);}}
    .stat-card { background:var(--bg-primary); border-radius:12px; padding:20px; }
    .stat-value { font-size:2rem; font-weight:700; }
    .stat-value.in-progress { color:var(--badge-blue-text); }
    .stat-value.done { color:var(--badge-green-text); }
    .stat-value.blocked { color:var(--badge-red-text); }
    .stat-label { color:var(--text-secondary); font-size:.875rem; margin-top:4px; }
    .insights-card { background:var(--bg-primary); border-radius:12px; padding:20px; margin-bottom:24px; }
    .insights-card h2 { margin:0 0 16px; font-size:1.1rem; }
    .insight { display:flex; align-items:flex-start; gap:10px; padding:10px 0; border-bottom:1px solid var(--border-color); font-size:.9rem; }
    .insight:last-child { border-bottom:none; }
    .insight-icon { font-size:1.1rem; flex-shrink:0; }
    .quick-actions { display:grid; grid-template-columns:repeat(3,1fr); gap:16px; margin-bottom:24px; }
    .action-card { background:var(--bg-primary); border-radius:12px; padding:24px; display:flex; flex-direction:column; align-items:center; gap:10px; border:1px solid var(--border-color); cursor:pointer; text-decoration:none; color:var(--text-primary); font-weight:500; transition:box-shadow .15s; }
    .action-card:hover { box-shadow:0 4px 16px rgba(0,0,0,.1); }
    .action-icon { font-size:1.75rem; }
    .standup-card { background:var(--bg-primary); border-radius:12px; padding:24px; }
    .standup-card h2 { margin:0 0 16px; }
    .standup-content { font-size:.9rem; line-height:1.7; white-space:pre-wrap; }
    .skeleton-value { height:2rem; width:60px; background:var(--border-color); border-radius:4px; animation:shimmer 1.5s infinite; }
    .skeleton-label { height:1rem; width:80px; background:var(--border-color); border-radius:4px; margin-top:8px; animation:shimmer 1.5s infinite; }
    @keyframes shimmer { 0%{opacity:.6}50%{opacity:1}100%{opacity:.6} }
  `],
})
export class DashboardComponent implements OnInit {
  chatOpen = signal(false);
  insights = signal<Array<{ type: string; message: string; severity: string }>>([]);
  standupReport = signal<string | null>(null);
  stats = signal({ total: 0, inProgress: 0, done: 0, blocked: 0 });
  loadingStats = signal(true);
  loadingInsights = signal(true);
  loadingStandup = signal(false);
  insightsError = signal('');

  constructor(
    readonly authService: AuthService,
    private readonly tasksService: TasksService,
    private readonly http: HttpClient,
  ) {}

  ngOnInit() {
    this.loadStats();
    this.loadInsights();
  }

  userInitial() {
    return (this.authService.currentUser()?.name ?? 'U').charAt(0).toUpperCase();
  }

  private loadStats() {
    this.loadingStats.set(true);
    this.http.get<{ meta: { total: number } }>(`${environment.apiUrl}/tasks?limit=1`)
      .subscribe({
        next: res => {
          this.stats.update(s => ({ ...s, total: res.meta?.total ?? 0 }));
          this.loadingStats.set(false);
        },
        error: () => this.loadingStats.set(false),
      });

    this.http.get<{ meta: { total: number } }>(`${environment.apiUrl}/tasks?limit=1&status=IN_PROGRESS`)
      .subscribe({ next: res => this.stats.update(s => ({ ...s, inProgress: res.meta?.total ?? 0 })) });

    this.http.get<{ meta: { total: number } }>(`${environment.apiUrl}/tasks?limit=1&status=DONE`)
      .subscribe({ next: res => this.stats.update(s => ({ ...s, done: res.meta?.total ?? 0 })) });

    this.http.get<{ meta: { total: number } }>(`${environment.apiUrl}/tasks?limit=1&status=BLOCKED`)
      .subscribe({ next: res => this.stats.update(s => ({ ...s, blocked: res.meta?.total ?? 0 })) });
  }

  private loadInsights() {
    this.loadingInsights.set(true);
    this.http.get<{ data: Array<{ type: string; message: string; severity: string }> }>(
      `${environment.apiUrl}/reports/insights`,
    ).subscribe({
      next: res => {
        this.insights.set(res.data ?? []);
        this.loadingInsights.set(false);
      },
      error: () => {
        this.insightsError.set('Failed to load insights');
        this.loadingInsights.set(false);
      },
    });
  }

  loadStandup() {
    this.loadingStandup.set(true);
    this.http.get<{ data: { report: string } }>(`${environment.apiUrl}/reports/standup`)
      .subscribe({
        next: res => {
          this.standupReport.set(res.data?.report ?? '');
          this.loadingStandup.set(false);
        },
        error: () => this.loadingStandup.set(false),
      });
  }

  formatMarkdown(text: string): string {
    return text
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/^- /gm, '• ');
  }
}
