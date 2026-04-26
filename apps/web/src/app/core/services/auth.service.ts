import { Injectable, signal, computed } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { tap, catchError, throwError, finalize, shareReplay, Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  memberships: Array<{ orgId: string; role: string; org: { name: string } }>;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly apiBase = environment.apiUrl;

  private _tokens = signal<AuthTokens | null>(this.loadTokens());
  private _user = signal<UserProfile | null>(null);
  private refreshInFlight$: Observable<AuthTokens> | null = null;

  readonly isAuthenticated = computed(() => !!this._tokens());
  readonly currentUser = this._user.asReadonly();
  readonly tokens = this._tokens.asReadonly();

  /** Role in the user's active organisation, decoded from the stored JWT. */
  readonly currentRole = computed<string | null>(() => {
    const token = this._tokens()?.accessToken;
    if (!token) return null;
    try {
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string };
      return payload.role ?? null;
    } catch { return null; }
  });

  readonly currentOrgName = computed<string | null>(() => {
    const user = this._user();
    if (!user?.memberships?.length) return null;
    return user.memberships[0]?.org?.name ?? null;
  });

  readonly isAdmin = computed(() => ['ADMIN', 'OWNER'].includes(this.currentRole() ?? ''));
  readonly isOwner = computed(() => this.currentRole() === 'OWNER');

  constructor(private readonly http: HttpClient, private readonly router: Router) {}

  register(email: string, name: string, password: string, orgName: string) {
    return this.http.post<{ data: AuthTokens }>(`${this.apiBase}/auth/register`, {
      email, name, password, orgName,
    }).pipe(tap(res => this.setTokens(res.data)));
  }

  login(email: string, password: string) {
    return this.http.post<{ data: AuthTokens }>(`${this.apiBase}/auth/login`, { email, password })
      .pipe(tap(res => this.setTokens(res.data)));
  }

  logout() {
    const tokens = this._tokens();
    if (tokens) {
      this.http.post(`${this.apiBase}/auth/logout`, { refreshToken: tokens.refreshToken })
        .subscribe({ error: () => {} });
    }
    this.clearTokens();
    this.router.navigate(['/auth/login']);
  }

  forceLogout() {
    this.clearTokens();
    this.router.navigate(['/auth/login']);
  }

  refreshToken(): Observable<AuthTokens> {
    const tokens = this._tokens();
    if (!tokens?.refreshToken) return throwError(() => new Error('No refresh token'));

    const userId = this.getUserIdForRefresh();
    if (!userId) {
      return throwError(() => new Error('No userId available for refresh'));
    }

    if (this.refreshInFlight$) return this.refreshInFlight$;

    this.refreshInFlight$ = this.http.post<{ data: AuthTokens }>(`${this.apiBase}/auth/refresh`, {
      userId,
      refreshToken: tokens.refreshToken,
    }).pipe(
      map((res) => res.data),
      tap((nextTokens) => this.setTokens(nextTokens)),
      catchError(err => {
        this.clearTokens();
        this.router.navigate(['/auth/login']);
        return throwError(() => err);
      }),
      finalize(() => {
        this.refreshInFlight$ = null;
      }),
      shareReplay({ bufferSize: 1, refCount: true }),
    );

    return this.refreshInFlight$!;
  }

  loadProfile() {
    return this.http.get<{ data: UserProfile }>(`${this.apiBase}/auth/profile`)
      .pipe(tap(res => this._user.set(res.data)));
  }

  getAccessToken(): string | null {
    return this._tokens()?.accessToken ?? null;
  }

  getUserId(): string | null {
    return this._user()?.id ?? this.decodeJwtSub(this._tokens()?.accessToken ?? null);
  }

  private setTokens(tokens: AuthTokens) {
    this._tokens.set(tokens);
    localStorage.setItem('ai_tm_tokens', JSON.stringify(tokens));
  }

  private clearTokens() {
    this._tokens.set(null);
    this._user.set(null);
    localStorage.removeItem('ai_tm_tokens');
  }

  private loadTokens(): AuthTokens | null {
    try {
      const raw = localStorage.getItem('ai_tm_tokens');
      return raw ? (JSON.parse(raw) as AuthTokens) : null;
    } catch {
      return null;
    }
  }

  private getUserIdForRefresh(): string | null {
    return this.getUserId();
  }

  private decodeJwtSub(token: string | null): string | null {
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length < 2) return null;
    try {
      const payloadJson = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
      const payload = JSON.parse(payloadJson) as { sub?: string };
      return payload.sub ?? null;
    } catch {
      return null;
    }
  }
}
