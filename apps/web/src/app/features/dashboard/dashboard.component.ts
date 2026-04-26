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
    <div class="app-layout">

      <!-- Sidebar -->
      <aside class="app-sidebar">
        <div class="sidebar-logo">
          <div class="sidebar-logo-icon">✦</div>
          AI Tasks
        </div>

        <nav class="sidebar-nav">
          <a routerLink="/dashboard" class="nav-item active">
            <svg class="nav-icon" viewBox="0 0 20 20" fill="currentColor"><path d="M10.707 2.293a1 1 0 00-1.414 0l-7 7a1 1 0 001.414 1.414L4 10.414V17a1 1 0 001 1h2a1 1 0 001-1v-2a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 001 1h2a1 1 0 001-1v-6.586l.293.293a1 1 0 001.414-1.414l-7-7z"/></svg>
            Home
          </a>
          <button class="nav-item" (click)="chatOpen.set(true)">
            <svg class="nav-icon" viewBox="0 0 20 20" fill="currentColor"><path d="M2 5a2 2 0 012-2h7a2 2 0 012 2v4a2 2 0 01-2 2H9l-3 3v-3H4a2 2 0 01-2-2V5z"/><path d="M15 7v2a4 4 0 01-4 4H9.828l-1.766 1.767c.28.149.599.233.938.233h2l3 3v-3h2a2 2 0 002-2V9a2 2 0 00-2-2h-1z"/></svg>
            AI Assistant
          </button>
          <a routerLink="/tasks" class="nav-item">
            <svg class="nav-icon" viewBox="0 0 20 20" fill="currentColor"><path d="M9 2a1 1 0 000 2h2a1 1 0 100-2H9z"/><path fill-rule="evenodd" d="M4 5a2 2 0 012-2 3 3 0 003 3h2a3 3 0 003-3 2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm3 4a1 1 0 000 2h.01a1 1 0 100-2H7zm3 0a1 1 0 000 2h3a1 1 0 100-2h-3zm-3 4a1 1 0 100 2h.01a1 1 0 100-2H7zm3 0a1 1 0 100 2h3a1 1 0 100-2h-3z" clip-rule="evenodd"/></svg>
            My Tasks
          </a>
          @if (authService.isAdmin()) {
            <a routerLink="/admin" class="nav-item">
              <svg class="nav-icon" viewBox="0 0 20 20" fill="currentColor"><path d="M13 6a3 3 0 11-6 0 3 3 0 016 0zM18 8a2 2 0 11-4 0 2 2 0 014 0zM14 15a4 4 0 00-8 0v1h8v-1zM6 8a2 2 0 11-4 0 2 2 0 014 0zM16 18v-1a5.972 5.972 0 00-.75-2.906A3.005 3.005 0 0119 15v1h-3zM4.75 12.094A5.973 5.973 0 004 15v1H1v-1a3 3 0 013.75-2.906z"/></svg>
              Members
            </a>
          }

          @if (recentActivity().length > 0) {
            <p class="sidebar-section-label">Recent</p>
            @for (item of recentActivity(); track item) {
              <div class="nav-item recent-item">
                <svg class="nav-icon" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clip-rule="evenodd"/></svg>
                <span class="recent-label">{{ item }}</span>
              </div>
            }
          }
        </nav>

        <div class="sidebar-user">
          <div class="user-avatar-sm">{{ userInitial() }}</div>
          <div class="user-info-sm">
            <div class="user-name-sm">{{ authService.currentUser()?.name ?? 'User' }}</div>
            <div class="user-role-sm">{{ authService.currentRole() }}</div>
          </div>
          <button class="logout-icon" (click)="authService.logout()" title="Sign out">
            <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16"><path fill-rule="evenodd" d="M3 3a1 1 0 00-1 1v12a1 1 0 102 0V4a1 1 0 00-1-1zm10.293 9.293a1 1 0 001.414 1.414l3-3a1 1 0 000-1.414l-3-3a1 1 0 10-1.414 1.414L14.586 9H7a1 1 0 100 2h7.586l-1.293 1.293z" clip-rule="evenodd"/></svg>
          </button>
        </div>
      </aside>

      <!-- Main content -->
      <main class="app-main">

        <!-- Welcome hero -->
        <div class="welcome-hero fade-in">
          <h1 class="welcome-title">Welcome back, {{ firstName() }}! 👋</h1>
          <p class="welcome-sub">Here's what's happening with your tasks today.</p>
        </div>

        <!-- Stats row -->
        <div class="stats-row stagger">
          @if (loadingStats()) {
            @for (i of [1,2,3,4]; track i) {
              <div class="stat-card skeleton-card">
                <div class="skel-val"></div><div class="skel-lbl"></div>
              </div>
            }
          } @else {
            <div class="stat-card">
              <div class="stat-num">{{ stats().total }}</div>
              <div class="stat-lbl">Total Tasks</div>
            </div>
            <div class="stat-card">
              <div class="stat-num blue">{{ stats().inProgress }}</div>
              <div class="stat-lbl">In Progress</div>
            </div>
            <div class="stat-card">
              <div class="stat-num green">{{ stats().done }}</div>
              <div class="stat-lbl">Completed</div>
            </div>
            <div class="stat-card">
              <div class="stat-num red">{{ stats().blocked }}</div>
              <div class="stat-lbl">Blocked</div>
            </div>
          }
        </div>

        <!-- Quick actions -->
        <div class="quick-grid stagger">
          <button class="quick-card ai-card" (click)="chatOpen.set(true)">
            <div class="quick-icon">✦</div>
            <div>
              <div class="quick-title">Ask AI Assistant</div>
              <div class="quick-desc">Search tasks, get insights, create with chat</div>
            </div>
          </button>
          <a routerLink="/tasks" class="quick-card">
            <div class="quick-icon neutral">📋</div>
            <div>
              <div class="quick-title">View All Tasks</div>
              <div class="quick-desc">Browse, filter and manage your task board</div>
            </div>
          </a>
          <button class="quick-card" (click)="loadStandup()">
            <div class="quick-icon neutral">{{ loadingStandup() ? '⏳' : '📊' }}</div>
            <div>
              <div class="quick-title">{{ loadingStandup() ? 'Generating…' : 'Daily Standup' }}</div>
              <div class="quick-desc">AI-generated summary of today's activity</div>
            </div>
          </button>
        </div>

        <!-- Insights card -->
        @if (insights().length > 0) {
          <div class="section-card fade-in">
            <div class="section-header">
              <span class="section-title">✦ AI Insights</span>
            </div>
            <div class="insights-list">
              @for (insight of insights(); track insight.message) {
                <div [class]="'insight-row ' + insight.severity">
                  <span class="insight-dot"></span>
                  <span>{{ insight.message }}</span>
                </div>
              }
            </div>
          </div>
        }

        <!-- Standup report -->
        @if (standupReport()) {
          <div class="section-card fade-in">
            <div class="section-header">
              <span class="section-title">📊 Today's Standup</span>
            </div>
            <div class="standup-body" [innerHTML]="formatMarkdown(standupReport()!)"></div>
          </div>
        }

        <!-- AI metrics card (admin only) -->
        @if (authService.isAdmin() && aiMetrics()) {
          <div class="section-card fade-in">
            <div class="section-header">
              <span class="section-title">⚡ AI Performance</span>
              <span class="metrics-note">Last 1000 interactions</span>
            </div>
            <div class="metrics-grid">
              <div class="metric-cell">
                <div class="metric-val">{{ aiMetrics()!.retrievalLatency.p50Ms }}ms</div>
                <div class="metric-lbl">Retrieval p50</div>
              </div>
              <div class="metric-cell">
                <div class="metric-val">{{ aiMetrics()!.retrievalLatency.p95Ms }}ms</div>
                <div class="metric-lbl">Retrieval p95</div>
              </div>
              <div class="metric-cell">
                <div class="metric-val">{{ aiMetrics()!.tokens.avgInput }}</div>
                <div class="metric-lbl">Avg input tokens</div>
              </div>
              <div class="metric-cell">
                <div class="metric-val">{{ aiMetrics()!.totalRequests }}</div>
                <div class="metric-lbl">Total requests</div>
              </div>
              <div class="metric-cell">
                <div class="metric-val {{ aiMetrics()!.guardrails.injectionAttempts > 0 ? 'warn' : '' }}">
                  {{ aiMetrics()!.guardrails.injectionAttempts }}
                </div>
                <div class="metric-lbl">Injection attempts</div>
              </div>
              <div class="metric-cell">
                <div class="metric-val">{{ aiMetrics()!.taggingAccuracy.acceptanceRate }}%</div>
                <div class="metric-lbl">Tag acceptance rate</div>
              </div>
            </div>
          </div>
        }

      </main>
    </div>

    <!-- Floating AI button -->
    @if (!chatOpen()) {
      <button class="ai-fab" (click)="chatOpen.set(true)" title="Open AI Assistant">
        <span class="fab-dot"></span>
        <span class="fab-icon">✦</span>
        Ask AI
      </button>
    }

    <app-chat-panel [open]="chatOpen()" (closePanel)="chatOpen.set(false)" />
  `,
  styles: [`
    /* Welcome */
    .welcome-hero { margin-bottom: 28px; }
    .welcome-title { font-size: 1.75rem; font-weight: 700; letter-spacing: -.03em; color: var(--text-primary); }
    .welcome-sub   { color: var(--text-secondary); font-size: .95rem; margin-top: 4px; }

    /* Stats */
    .stats-row { display: grid; grid-template-columns: repeat(4,1fr); gap: 14px; margin-bottom: 20px; }
    @media(max-width:800px){ .stats-row { grid-template-columns: repeat(2,1fr); } }
    .stat-card {
      background: var(--bg-card); border-radius: var(--radius-lg);
      border: 1px solid var(--border-color); box-shadow: var(--shadow-sm);
      padding: 20px 22px;
    }
    .stat-num { font-size: 2rem; font-weight: 700; letter-spacing: -.04em; }
    .stat-num.blue  { color: #3b82f6; }
    .stat-num.green { color: #22c55e; }
    .stat-num.red   { color: #ef4444; }
    .stat-lbl { font-size: .8rem; color: var(--text-secondary); margin-top: 4px; font-weight: 500; }

    /* Skeleton */
    .skeleton-card { min-height: 88px; }
    .skel-val { height: 2rem; width: 52px; background: var(--border-color); border-radius: 6px; animation: shimmer 1.4s infinite; }
    .skel-lbl { height: .75rem; width: 72px; background: var(--border-color); border-radius: 4px; margin-top: 10px; animation: shimmer 1.4s infinite; }

    /* Quick actions */
    .quick-grid { display: grid; grid-template-columns: repeat(3,1fr); gap: 14px; margin-bottom: 20px; }
    @media(max-width:800px){ .quick-grid { grid-template-columns: 1fr; } }
    .quick-card {
      background: var(--bg-card); border: 1px solid var(--border-color);
      border-radius: var(--radius-lg); padding: 18px 20px;
      display: flex; align-items: center; gap: 14px;
      cursor: pointer; text-decoration: none; color: var(--text-primary);
      box-shadow: var(--shadow-sm);
      transition: box-shadow var(--transition), transform var(--transition);
      text-align: left;
    }
    .quick-card:hover { box-shadow: var(--shadow-md); transform: translateY(-2px); }
    .quick-card.ai-card { border-color: var(--color-primary-mid); background: var(--color-primary-light); }
    .quick-icon {
      width: 40px; height: 40px; border-radius: var(--radius-md);
      background: var(--color-primary); color: #fff;
      display: flex; align-items: center; justify-content: center;
      font-size: 1.1rem; flex-shrink: 0;
    }
    .quick-icon.neutral { background: var(--bg-page); }
    .quick-title { font-size: .9rem; font-weight: 600; }
    .quick-desc  { font-size: .78rem; color: var(--text-secondary); margin-top: 2px; }

    /* Section cards */
    .section-card {
      background: var(--bg-card); border: 1px solid var(--border-color);
      border-radius: var(--radius-lg); box-shadow: var(--shadow-sm);
      margin-bottom: 16px; overflow: hidden;
    }
    .section-header {
      padding: 14px 20px; border-bottom: 1px solid var(--border-light);
      display: flex; align-items: center; justify-content: space-between;
    }
    .section-title { font-size: .875rem; font-weight: 600; color: var(--text-primary); }

    /* Insights */
    .insights-list { padding: 4px 0; }
    .insight-row {
      display: flex; align-items: flex-start; gap: 10px;
      padding: 11px 20px; font-size: .875rem; color: var(--text-primary);
      border-bottom: 1px solid var(--border-light);
    }
    .insight-row:last-child { border-bottom: none; }
    .insight-dot {
      width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; margin-top: 6px;
      background: var(--text-muted);
    }
    .insight-row.warning .insight-dot  { background: #f59e0b; }
    .insight-row.critical .insight-dot { background: #ef4444; }
    .insight-row.info .insight-dot     { background: #6366f1; }

    /* Standup */
    .standup-body { padding: 16px 20px; font-size: .875rem; line-height: 1.75; color: var(--text-secondary); white-space: pre-wrap; }

    /* AI metrics */
    .metrics-note { font-size: .72rem; color: var(--text-muted); }
    .metrics-grid { display: grid; grid-template-columns: repeat(3,1fr); gap: 1px; background: var(--border-color); }
    @media(max-width:600px){ .metrics-grid { grid-template-columns: repeat(2,1fr); } }
    .metric-cell { background: #fff; padding: 16px 20px; }
    .metric-val { font-size: 1.4rem; font-weight: 700; letter-spacing: -.03em; color: var(--text-primary); }
    .metric-val.warn { color: #dc2626; }
    .metric-lbl { font-size: .72rem; color: var(--text-muted); margin-top: 3px; font-weight: 500; }

    /* Sidebar extras */
    .recent-item { cursor: default; }
    .recent-item:hover { background: var(--bg-hover); }
    .recent-label { font-size: .8rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .logout-icon {
      background: none; border: none; cursor: pointer; color: var(--text-muted);
      padding: 4px; border-radius: 6px; display: flex; align-items: center;
      transition: color var(--transition), background var(--transition);
    }
    .logout-icon:hover { color: var(--text-primary); background: var(--bg-hover); }
  `],
})
export class DashboardComponent implements OnInit {
  chatOpen      = signal(false);
  insights      = signal<Array<{ type: string; message: string; severity: string }>>([]);
  standupReport = signal<string | null>(null);
  stats         = signal({ total: 0, inProgress: 0, done: 0, blocked: 0 });
  loadingStats  = signal(true);
  loadingStandup = signal(false);
  recentActivity = signal<string[]>([]);
  aiMetrics     = signal<{
    totalRequests: number;
    retrievalLatency: { p50Ms: number; p95Ms: number; p99Ms: number; avgMs: number };
    tokens: { avgInput: number; avgOutput: number; totalUsed: number };
    guardrails: { injectionAttempts: number };
    taggingAccuracy: { acceptanceRate: number; total: number };
  } | null>(null);

  constructor(
    readonly authService: AuthService,
    private readonly tasksService: TasksService,
    private readonly http: HttpClient,
  ) {}

  ngOnInit() {
    this.loadStats();
    this.loadInsights();
    if (this.authService.isAdmin()) this.loadAiMetrics();
  }

  firstName() {
    const name = this.authService.currentUser()?.name ?? 'there';
    return name.split(' ')[0];
  }

  userInitial() {
    return (this.authService.currentUser()?.name ?? 'U').charAt(0).toUpperCase();
  }

  private loadStats() {
    this.loadingStats.set(true);
    this.http.get<{ meta: { total: number } }>(`${environment.apiUrl}/tasks?limit=1`)
      .subscribe({ next: r => { this.stats.update(s => ({ ...s, total: r.meta?.total ?? 0 })); this.loadingStats.set(false); }, error: () => this.loadingStats.set(false) });
    this.http.get<{ meta: { total: number } }>(`${environment.apiUrl}/tasks?limit=1&status=IN_PROGRESS`)
      .subscribe({ next: r => this.stats.update(s => ({ ...s, inProgress: r.meta?.total ?? 0 })) });
    this.http.get<{ meta: { total: number } }>(`${environment.apiUrl}/tasks?limit=1&status=DONE`)
      .subscribe({ next: r => this.stats.update(s => ({ ...s, done: r.meta?.total ?? 0 })) });
    this.http.get<{ meta: { total: number } }>(`${environment.apiUrl}/tasks?limit=1&status=BLOCKED`)
      .subscribe({ next: r => this.stats.update(s => ({ ...s, blocked: r.meta?.total ?? 0 })) });
  }

  private loadInsights() {
    this.http.get<{ data: Array<{ type: string; message: string; severity: string }> }>(
      `${environment.apiUrl}/reports/insights`,
    ).subscribe({ next: r => this.insights.set(r.data ?? []), error: () => {} });
  }

  loadStandup() {
    this.loadingStandup.set(true);
    this.http.get<{ data: { report: string } }>(`${environment.apiUrl}/reports/standup`)
      .subscribe({ next: r => { this.standupReport.set(r.data?.report ?? ''); this.loadingStandup.set(false); }, error: () => this.loadingStandup.set(false) });
  }

  private loadAiMetrics() {
    this.http.get<{ data: any }>(`${environment.apiUrl}/admin/ai/metrics`).subscribe({
      next: r => this.aiMetrics.set(r.data),
      error: () => {},
    });
  }

  formatMarkdown(text: string): string {
    return text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>').replace(/^- /gm, '• ');
  }
}
