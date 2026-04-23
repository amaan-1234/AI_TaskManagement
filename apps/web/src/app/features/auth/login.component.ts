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
        <h1>AI Task Manager</h1>
        <h2>Sign in</h2>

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
          <button type="submit" [disabled]="loading()">
            {{ loading() ? 'Signing in…' : 'Sign in' }}
          </button>
        </form>

        <p class="switch-link">Don't have an account? <a routerLink="/auth/register">Register</a></p>
      </div>
    </div>
  `,
  styles: [`
    .auth-page { display:flex; align-items:center; justify-content:center; min-height:100vh; background:var(--bg-secondary); }
    .auth-card { background:var(--bg-primary); border-radius:12px; padding:40px; width:100%; max-width:400px; box-shadow:0 4px 24px rgba(0,0,0,.12); }
    h1 { font-size:1.1rem; color:var(--color-primary); margin:0 0 4px; }
    h2 { font-size:1.75rem; font-weight:700; margin:0 0 24px; }
    .field { display:flex; flex-direction:column; gap:6px; margin-bottom:16px; }
    label { font-size:.875rem; font-weight:500; color:var(--text-secondary); }
    input { padding:10px 14px; border:1px solid var(--border-color); border-radius:8px; font-size:1rem; background:var(--bg-input); color:var(--text-primary); }
    button { width:100%; padding:12px; background:var(--color-primary); color:#fff; border:none; border-radius:8px; font-size:1rem; font-weight:600; cursor:pointer; margin-top:8px; }
    button:disabled { opacity:.6; cursor:not-allowed; }
    .error-banner { background:var(--error-bg); color:var(--error-text); padding:10px 14px; border-radius:8px; margin-bottom:16px; font-size:.875rem; }
    .switch-link { text-align:center; margin-top:20px; font-size:.875rem; }
    a { color:var(--color-primary); }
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
