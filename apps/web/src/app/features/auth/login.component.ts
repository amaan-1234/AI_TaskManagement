import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="auth-card">
        <div class="brand">
          <div class="brand-icon">✦</div>
          <span class="brand-name">AI Tasks</span>
        </div>
        <h2>Welcome back</h2>
        <p class="sub">Sign in to your workspace</p>

        @if (error()) {
          <div class="error-banner">{{ error() }}</div>
        }

        <form (ngSubmit)="onSubmit()" #f="ngForm">
          <div class="field">
            <label>Email</label>
            <input type="email" name="email" [(ngModel)]="email" required placeholder="you@example.com" />
          </div>
          <div class="field">
            <label>Password</label>
            <input type="password" name="password" [(ngModel)]="password" required placeholder="••••••••" />
          </div>
          <button type="submit" class="submit-btn" [disabled]="loading()">
            {{ loading() ? 'Signing in…' : 'Sign in →' }}
          </button>
        </form>

        <p class="switch-link">Don't have an account? <a routerLink="/auth/register">Create one</a></p>
      </div>
    </div>
  `,
  styles: [`
    .auth-page { display:flex; align-items:center; justify-content:center; min-height:100vh; background:var(--bg-page); }
    .auth-card { background:#fff; border-radius:var(--radius-xl); padding:44px; width:100%; max-width:420px; box-shadow:var(--shadow-lg); border:1px solid var(--border-color); animation:fadeIn .3s ease both; }
    .brand { display:flex; align-items:center; gap:8px; margin-bottom:28px; }
    .brand-icon { width:32px; height:32px; background:var(--color-primary); border-radius:8px; display:flex; align-items:center; justify-content:center; color:#fff; font-size:.9rem; }
    .brand-name { font-size:1rem; font-weight:700; color:var(--color-primary); }
    h2 { font-size:1.6rem; font-weight:700; letter-spacing:-.03em; margin:0 0 6px; }
    .sub { color:var(--text-secondary); font-size:.875rem; margin-bottom:28px; }
    .field { display:flex; flex-direction:column; gap:5px; margin-bottom:14px; }
    label { font-size:.8rem; font-weight:600; color:var(--text-secondary); text-transform:uppercase; letter-spacing:.05em; }
    input { padding:11px 14px; border:1.5px solid var(--border-color); border-radius:var(--radius-md); font-size:.95rem; background:var(--bg-input); color:var(--text-primary); transition:border-color .15s,box-shadow .15s; outline:none; }
    input:focus { border-color:var(--color-primary); box-shadow:0 0 0 3px rgba(99,102,241,.12); }
    input::placeholder { color:var(--text-muted); }
    .submit-btn { width:100%; padding:12px; background:var(--color-primary); color:#fff; border:none; border-radius:var(--radius-md); font-size:.95rem; font-weight:600; cursor:pointer; margin-top:8px; transition:background .15s, box-shadow .15s; }
    .submit-btn:hover { background:var(--color-primary-hover); box-shadow:0 4px 14px rgba(99,102,241,.4); }
    .submit-btn:disabled { opacity:.55; cursor:not-allowed; box-shadow:none; }
    .error-banner { background:#fef2f2; color:#dc2626; border:1px solid #fecaca; padding:10px 14px; border-radius:var(--radius-md); margin-bottom:16px; font-size:.875rem; }
    .switch-link { text-align:center; margin-top:22px; font-size:.875rem; color:var(--text-secondary); }
    .switch-link a { color:var(--color-primary); font-weight:600; }
  `],
})
export class LoginComponent {
  email = '';
  password = '';
  loading = signal(false);
  error = signal('');

  constructor(private readonly auth: AuthService, private readonly router: Router) {}

  onSubmit() {
    this.error.set('');
    this.loading.set(true);
    this.auth.login(this.email, this.password).subscribe({
      next: () => this.router.navigate(['/dashboard']),
      error: (err) => {
        this.error.set(err?.error?.message ?? 'Invalid credentials');
        this.loading.set(false);
      },
    });
  }
}
