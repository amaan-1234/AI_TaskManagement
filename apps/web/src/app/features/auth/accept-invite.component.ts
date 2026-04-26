import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-accept-invite',
  standalone: true,
  imports: [FormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="auth-card">
        <div class="brand">
          <div class="brand-icon">✦</div>
          <span class="brand-name">AI Tasks</span>
        </div>

        @if (loading()) {
          <div class="loading-state">
            <div class="spinner"></div>
            <p>Loading invitation…</p>
          </div>
        } @else if (inviteError()) {
          <div class="error-state">
            <div class="error-icon">⚠️</div>
            <h2>Invalid Invitation</h2>
            <p>{{ inviteError() }}</p>
            <a routerLink="/auth/login" class="btn-link">Go to login →</a>
          </div>
        } @else {
          <div class="invite-header">
            <h2>You're invited!</h2>
            <p class="sub">
              Join <strong>{{ orgName() }}</strong> as
              <span class="role-chip role-{{ role().toLowerCase() }}">{{ role() }}</span>
            </p>
            <p class="email-note">Account will be created for <strong>{{ email() }}</strong></p>
          </div>

          @if (formError()) {
            <div class="error-banner">{{ formError() }}</div>
          }

          <form (ngSubmit)="onSubmit()">
            <div class="field">
              <label>Full Name</label>
              <input type="text" [(ngModel)]="name" name="name" required placeholder="Jane Doe" />
            </div>
            <div class="field">
              <label>Password</label>
              <input type="password" [(ngModel)]="password" name="password" required placeholder="Min 8 characters" />
            </div>
            <button type="submit" class="submit-btn" [disabled]="submitting()">
              {{ submitting() ? 'Joining…' : 'Join workspace →' }}
            </button>
          </form>
        }
      </div>
    </div>
  `,
  styles: [`
    .auth-page { display:flex; align-items:center; justify-content:center; min-height:100vh; background:var(--bg-page); }
    .auth-card { background:#fff; border-radius:var(--radius-xl); padding:44px; width:100%; max-width:440px; box-shadow:var(--shadow-lg); border:1px solid var(--border-color); animation:fadeIn .3s ease both; }
    .brand { display:flex; align-items:center; gap:8px; margin-bottom:24px; }
    .brand-icon { width:32px; height:32px; background:var(--color-primary); border-radius:8px; display:flex; align-items:center; justify-content:center; color:#fff; }
    .brand-name { font-size:1rem; font-weight:700; color:var(--color-primary); }
    .invite-header { margin-bottom:24px; }
    h2 { font-size:1.5rem; font-weight:700; letter-spacing:-.03em; margin:0 0 8px; }
    .sub { color:var(--text-secondary); font-size:.9rem; margin-bottom:6px; }
    .email-note { font-size:.82rem; color:var(--text-muted); background:var(--bg-page); padding:8px 12px; border-radius:var(--radius-md); border:1px solid var(--border-light); }
    .role-chip { display:inline-block; padding:2px 8px; border-radius:var(--radius-pill); font-size:.75rem; font-weight:700; text-transform:uppercase; }
    .role-viewer { background:#e0f2fe; color:#0369a1; }
    .role-member { background:#dcfce7; color:#166534; }
    .role-admin  { background:#fef3c7; color:#b45309; }
    .role-owner  { background:#f3e8ff; color:#7e22ce; }
    .field { display:flex; flex-direction:column; gap:5px; margin-bottom:14px; }
    label { font-size:.75rem; font-weight:600; color:var(--text-secondary); text-transform:uppercase; letter-spacing:.05em; }
    input { padding:10px 14px; border:1.5px solid var(--border-color); border-radius:var(--radius-md); font-size:.9rem; background:var(--bg-input); color:var(--text-primary); outline:none; transition:border-color .15s,box-shadow .15s; }
    input:focus { border-color:var(--color-primary); box-shadow:0 0 0 3px rgba(99,102,241,.12); }
    .submit-btn { width:100%; padding:12px; background:var(--color-primary); color:#fff; border:none; border-radius:var(--radius-md); font-size:.95rem; font-weight:600; cursor:pointer; margin-top:8px; transition:background .15s,box-shadow .15s; }
    .submit-btn:hover { background:var(--color-primary-hover); box-shadow:0 4px 14px rgba(99,102,241,.4); }
    .submit-btn:disabled { opacity:.55; cursor:not-allowed; box-shadow:none; }
    .error-banner { background:#fef2f2; color:#dc2626; border:1px solid #fecaca; padding:10px 14px; border-radius:var(--radius-md); margin-bottom:14px; font-size:.875rem; }
    .loading-state,.error-state { text-align:center; padding:20px 0; }
    .spinner { width:32px; height:32px; border:3px solid var(--border-color); border-top-color:var(--color-primary); border-radius:50%; animation:spin .7s linear infinite; margin:0 auto 12px; }
    .error-icon { font-size:2rem; margin-bottom:10px; }
    .error-state h2 { color:var(--text-primary); }
    .error-state p { color:var(--text-secondary); font-size:.9rem; }
    .btn-link { display:inline-block; margin-top:16px; color:var(--color-primary); font-weight:600; text-decoration:none; }
  `],
})
export class AcceptInviteComponent implements OnInit {
  name = '';
  password = '';
  token = '';

  orgName   = signal('');
  role      = signal('');
  email     = signal('');
  loading   = signal(true);
  submitting = signal(false);
  inviteError = signal('');
  formError   = signal('');

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly http: HttpClient,
    private readonly auth: AuthService,
  ) {}

  ngOnInit() {
    this.token = this.route.snapshot.queryParamMap.get('token') ?? '';
    if (!this.token) {
      this.inviteError.set('No invite token found in URL.');
      this.loading.set(false);
      return;
    }

    this.http.get<{ data: { orgName: string; role: string; email: string } }>(
      `${environment.apiUrl}/auth/invite-info?token=${this.token}`,
    ).subscribe({
      next: res => {
        this.orgName.set(res.data.orgName);
        this.role.set(res.data.role);
        this.email.set(res.data.email);
        this.loading.set(false);
      },
      error: err => {
        this.inviteError.set(err?.error?.message ?? 'Invitation is invalid or has expired.');
        this.loading.set(false);
      },
    });
  }

  onSubmit() {
    if (!this.name.trim() || this.password.length < 8) {
      this.formError.set('Please fill all fields. Password must be at least 8 characters.');
      return;
    }
    this.formError.set('');
    this.submitting.set(true);

    this.http.post<{ data: { accessToken: string; refreshToken: string; expiresIn: number } }>(
      `${environment.apiUrl}/auth/accept-invite`,
      { token: this.token, name: this.name, password: this.password },
    ).subscribe({
      next: res => {
        // Reuse auth service token storage by calling setTokens indirectly via login response shape
        (this.auth as any).setTokens?.(res.data) ?? localStorage.setItem('ai_tm_tokens', JSON.stringify(res.data));
        this.router.navigate(['/dashboard']);
      },
      error: err => {
        this.formError.set(err?.error?.message ?? 'Failed to accept invitation.');
        this.submitting.set(false);
      },
    });
  }
}
