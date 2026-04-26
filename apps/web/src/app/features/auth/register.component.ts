import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [FormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="auth-card">
        <div class="brand">
          <div class="brand-icon">✦</div>
          <span class="brand-name">AI Tasks</span>
        </div>
        <h2>Create your workspace</h2>
        <p class="sub">Get started in seconds</p>

        @if (error()) {
          <div class="error-banner">{{ error() }}</div>
        }

        <form (ngSubmit)="onSubmit()">
          <div class="field">
            <label>Full Name</label>
            <input type="text" [(ngModel)]="name" name="name" required placeholder="Jane Doe" />
          </div>
          <div class="field">
            <label>Email</label>
            <input type="email" [(ngModel)]="email" name="email" required placeholder="jane@acme.com" />
          </div>
          <div class="field">
            <label>Password</label>
            <input type="password" [(ngModel)]="password" name="password" required placeholder="Min 8 characters" />
          </div>
          <div class="field">
            <label>Organization Name</label>
            <input type="text" [(ngModel)]="orgName" name="orgName" required placeholder="Acme Corp" />
          </div>
          <button type="submit" class="submit-btn" [disabled]="loading()">
            {{ loading() ? 'Creating workspace…' : 'Create account →' }}
          </button>
        </form>

        <p class="switch-link">Already have an account? <a routerLink="/auth/login">Sign in</a></p>
      </div>
    </div>
  `,
  styles: [`
    .auth-page { display:flex; align-items:center; justify-content:center; min-height:100vh; background:var(--bg-page); }
    .auth-card { background:#fff; border-radius:var(--radius-xl); padding:40px; width:100%; max-width:440px; box-shadow:var(--shadow-lg); border:1px solid var(--border-color); animation:fadeIn .3s ease both; }
    .brand { display:flex; align-items:center; gap:8px; margin-bottom:24px; }
    .brand-icon { width:32px; height:32px; background:var(--color-primary); border-radius:8px; display:flex; align-items:center; justify-content:center; color:#fff; font-size:.9rem; }
    .brand-name { font-size:1rem; font-weight:700; color:var(--color-primary); }
    h2 { font-size:1.5rem; font-weight:700; letter-spacing:-.03em; margin:0 0 4px; }
    .sub { color:var(--text-secondary); font-size:.875rem; margin-bottom:24px; }
    .field { display:flex; flex-direction:column; gap:5px; margin-bottom:14px; }
    label { font-size:.75rem; font-weight:600; color:var(--text-secondary); text-transform:uppercase; letter-spacing:.05em; }
    input { padding:10px 14px; border:1.5px solid var(--border-color); border-radius:var(--radius-md); font-size:.9rem; background:var(--bg-input); color:var(--text-primary); outline:none; transition:border-color .15s,box-shadow .15s; }
    input:focus { border-color:var(--color-primary); box-shadow:0 0 0 3px rgba(99,102,241,.12); }
    input::placeholder { color:var(--text-muted); }
    .submit-btn { width:100%; padding:12px; background:var(--color-primary); color:#fff; border:none; border-radius:var(--radius-md); font-size:.95rem; font-weight:600; cursor:pointer; margin-top:8px; transition:background .15s,box-shadow .15s; }
    .submit-btn:hover { background:var(--color-primary-hover); box-shadow:0 4px 14px rgba(99,102,241,.4); }
    .submit-btn:disabled { opacity:.55; cursor:not-allowed; box-shadow:none; }
    .error-banner { background:#fef2f2; color:#dc2626; border:1px solid #fecaca; padding:10px 14px; border-radius:var(--radius-md); margin-bottom:14px; font-size:.875rem; }
    .switch-link { text-align:center; margin-top:20px; font-size:.875rem; color:var(--text-secondary); }
    .switch-link a { color:var(--color-primary); font-weight:600; }
  `],
})
export class RegisterComponent {
  name = '';
  email = '';
  password = '';
  orgName = '';
  loading = signal(false);
  error = signal('');

  constructor(private readonly auth: AuthService, private readonly router: Router) {}

  onSubmit() {
    this.error.set('');
    this.loading.set(true);
    this.auth.register(this.email, this.name, this.password, this.orgName).subscribe({
      next: () => this.router.navigate(['/dashboard']),
      error: (err) => {
        this.error.set(err?.error?.message ?? 'Registration failed');
        this.loading.set(false);
      },
    });
  }
}
