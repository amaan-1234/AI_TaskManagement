import { Component, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { SlicePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../core/services/auth.service';
import { environment } from '../../../environments/environment';

interface Invitation { id: string; email: string; role: string; expiresAt: string; }

interface Member {
  userId: string;
  name: string;
  email: string;
  role: string;
  joinedAt: string;
}

const ROLES = ['VIEWER', 'MEMBER', 'ADMIN', 'OWNER'];
const ROLE_COLORS: Record<string, string> = {
  VIEWER: 'role-viewer',
  MEMBER: 'role-member',
  ADMIN:  'role-admin',
  OWNER:  'role-owner',
};

@Component({
  selector: 'app-admin-members',
  standalone: true,
  imports: [RouterLink, FormsModule, SlicePipe],
  template: `
    <div class="layout">
      <aside class="sidebar">
        <div class="sidebar-header"><span class="logo">AI Tasks</span></div>
        <nav>
          <a routerLink="/dashboard" class="nav-item">Dashboard</a>
          <a routerLink="/tasks" class="nav-item">Tasks</a>
          <a routerLink="/admin" class="nav-item active admin-link">⚙ Members</a>
        </nav>
        <div class="sidebar-role">
          <span class="role-badge {{ roleCss(authService.currentRole()) }}">
            {{ authService.currentRole() ?? '…' }}
          </span>
          @if (authService.currentOrgName()) {
            <span class="org-label">{{ authService.currentOrgName() }}</span>
          }
        </div>
      </aside>

      <main class="main">
        <div class="page-header">
          <div class="header-row">
            <div>
              <h1>Member Management</h1>
              <p class="subtitle">
                Manage access levels for your organisation.
                @if (!authService.isOwner()) {
                  <span class="note"> Admins can assign VIEWER or MEMBER only.</span>
                }
              </p>
            </div>
            <button class="invite-btn" (click)="showInviteModal.set(true)">+ Invite Member</button>
          </div>
        </div>

        <!-- Pending invitations -->
        @if (pendingInvites().length > 0) {
          <div class="invites-card">
            <p class="invites-label">Pending Invitations</p>
            @for (inv of pendingInvites(); track inv.id) {
              <div class="invite-row">
                <span class="invite-email">{{ inv.email }}</span>
                <span class="role-badge {{ roleCss(inv.role) }}">{{ inv.role }}</span>
                <span class="invite-expires">Expires {{ inv.expiresAt | slice:0:10 }}</span>
                <button class="copy-btn" (click)="copyInviteLink(inv.id)" title="Copy invite link">📋</button>
                <button class="revoke-btn" (click)="revokeInvite(inv.id)" title="Revoke">✕</button>
              </div>
            }
          </div>
        }

        <!-- Invite modal -->
        @if (showInviteModal()) {
          <div class="modal-overlay" (click)="showInviteModal.set(false)">
            <div class="modal" (click)="$event.stopPropagation()">
              <h2>Invite Member</h2>
              <p class="modal-sub">They'll receive a link to join your workspace.</p>
              @if (inviteError()) { <div class="error-banner">{{ inviteError() }}</div> }
              @if (inviteLink()) {
                <div class="invite-link-box">
                  <p class="link-label">Share this link:</p>
                  <div class="link-row">
                    <input readonly [value]="inviteLink()" class="link-input" />
                    <button class="copy-link-btn" (click)="copyLink()">Copy</button>
                  </div>
                  <p class="link-note">Link expires in 7 days. Valid for {{ inviteEmail() }} only.</p>
                </div>
              } @else {
                <div class="field">
                  <label>Email Address</label>
                  <input type="email" [(ngModel)]="inviteEmailInput" placeholder="jane@example.com" />
                </div>
                <div class="field">
                  <label>Role</label>
                  <select [(ngModel)]="inviteRoleInput">
                    @for (r of availableRoles(); track r) {
                      <option [value]="r">{{ r }}</option>
                    }
                  </select>
                </div>
                <div class="modal-actions">
                  <button class="btn-cancel" (click)="showInviteModal.set(false)">Cancel</button>
                  <button class="btn-send" (click)="sendInvite()" [disabled]="sendingInvite()">
                    {{ sendingInvite() ? 'Sending…' : 'Generate Link' }}
                  </button>
                </div>
              }
            </div>
          </div>
        }

        @if (loading()) {
          <div class="loading">Loading members…</div>
        } @else if (error()) {
          <div class="error">{{ error() }}</div>
        } @else {
          <div class="members-table-wrap">
            <table class="members-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Current Role</th>
                  <th>Change Role</th>
                  <th>Joined</th>
                </tr>
              </thead>
              <tbody>
                @for (m of members(); track m.userId) {
                  <tr [class.self]="m.userId === authService.currentUser()?.id">
                    <td class="name-cell">
                      <div class="avatar">{{ m.name.charAt(0).toUpperCase() }}</div>
                      {{ m.name }}
                      @if (m.userId === authService.currentUser()?.id) {
                        <span class="you-badge">You</span>
                      }
                    </td>
                    <td class="email-cell">{{ m.email }}</td>
                    <td>
                      <span class="role-badge {{ roleCss(m.role) }}">{{ m.role }}</span>
                    </td>
                    <td>
                      @if (m.userId !== authService.currentUser()?.id && canAssign(m.role)) {
                        <select
                          [value]="m.role"
                          (change)="updateRole(m, $event)"
                          [disabled]="saving() === m.userId"
                          class="role-select"
                        >
                          @for (r of availableRoles(); track r) {
                            <option [value]="r">{{ r }}</option>
                          }
                        </select>
                        @if (saving() === m.userId) {
                          <span class="saving-hint">Saving…</span>
                        }
                      } @else {
                        <span class="no-change">—</span>
                      }
                    </td>
                    <td class="date-cell">{{ m.joinedAt | slice:0:10 }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          @if (successMsg()) {
            <div class="toast success">{{ successMsg() }}</div>
          }
          @if (errorMsg()) {
            <div class="toast error-toast">{{ errorMsg() }}</div>
          }
        }
      </main>
    </div>
  `,
  styles: [`
    .layout { display:flex; min-height:100vh; background:var(--bg-secondary); }
    .sidebar { width:220px; background:var(--bg-primary); border-right:1px solid var(--border-color); display:flex; flex-direction:column; padding:20px 0; flex-shrink:0; }
    .sidebar-header { padding:0 20px 20px; }
    .logo { font-size:1.1rem; font-weight:700; color:var(--color-primary); }
    .nav-item { display:block; padding:10px 20px; color:var(--text-secondary); text-decoration:none; transition:background .15s; }
    .nav-item:hover,.nav-item.active { background:var(--bg-secondary); color:var(--text-primary); }
    .admin-link { color:var(--color-primary) !important; font-weight:600; }
    .sidebar-role { padding:8px 16px; display:flex; flex-direction:column; gap:3px; margin-top:auto; border-top:1px solid var(--border-color); padding-top:12px; }
    .org-label { font-size:.75rem; color:var(--text-secondary); }

    .main { flex:1; padding:32px; overflow:auto; }
    .page-header { margin-bottom:28px; }
    h1 { margin:0 0 6px; font-size:1.75rem; font-weight:700; }
    .subtitle { color:var(--text-secondary); font-size:.9rem; margin:0; }
    .note { color:#b45309; }

    .members-table-wrap { background:var(--bg-primary); border-radius:12px; overflow:hidden; border:1px solid var(--border-color); }
    .members-table { width:100%; border-collapse:collapse; }
    .members-table th { background:var(--bg-secondary); padding:12px 16px; text-align:left; font-size:.8rem; text-transform:uppercase; letter-spacing:.05em; color:var(--text-secondary); border-bottom:1px solid var(--border-color); }
    .members-table td { padding:14px 16px; border-bottom:1px solid var(--border-color); font-size:.9rem; vertical-align:middle; }
    .members-table tr:last-child td { border-bottom:none; }
    .members-table tr.self { background:rgba(var(--color-primary-rgb,99,102,241),.04); }

    .name-cell { display:flex; align-items:center; gap:10px; }
    .avatar { width:32px; height:32px; background:var(--color-primary); color:#fff; border-radius:50%; display:flex; align-items:center; justify-content:center; font-weight:700; font-size:.85rem; flex-shrink:0; }
    .you-badge { font-size:.7rem; background:var(--bg-secondary); padding:2px 6px; border-radius:20px; color:var(--text-secondary); }
    .email-cell { color:var(--text-secondary); }
    .date-cell { color:var(--text-secondary); font-size:.8rem; }

    .role-badge { display:inline-block; padding:3px 10px; border-radius:20px; font-size:.75rem; font-weight:700; text-transform:uppercase; letter-spacing:.04em; }
    .role-viewer  { background:#f0f9ff; color:#0369a1; }
    .role-member  { background:#f0fdf4; color:#166534; }
    .role-admin   { background:#fef3c7; color:#b45309; }
    .role-owner   { background:#fdf4ff; color:#7e22ce; }

    .role-select { padding:6px 10px; border:1px solid var(--border-color); border-radius:8px; background:var(--bg-input); color:var(--text-primary); font-size:.875rem; cursor:pointer; }
    .role-select:disabled { opacity:.5; cursor:not-allowed; }
    .saving-hint { margin-left:8px; font-size:.8rem; color:var(--text-secondary); }
    .no-change { color:var(--border-color); }

    .loading,.error { text-align:center; padding:60px; color:var(--text-secondary); }
    .error { color:#dc2626; }
    .header-row { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
    .invite-btn { padding:9px 18px; background:var(--color-primary); color:#fff; border:none; border-radius:var(--radius-md); font-size:.875rem; font-weight:600; cursor:pointer; white-space:nowrap; transition:background .15s; }
    .invite-btn:hover { background:var(--color-primary-hover); }
    .invites-card { background:#fffbeb; border:1px solid #fde68a; border-radius:var(--radius-lg); padding:16px; margin-bottom:20px; }
    .invites-label { font-size:.75rem; font-weight:700; text-transform:uppercase; letter-spacing:.05em; color:#b45309; margin:0 0 10px; }
    .invite-row { display:flex; align-items:center; gap:10px; padding:8px 0; border-bottom:1px solid #fde68a; font-size:.875rem; }
    .invite-row:last-child { border-bottom:none; }
    .invite-email { flex:1; font-weight:500; }
    .invite-expires { color:var(--text-muted); font-size:.78rem; }
    .copy-btn,.revoke-btn { background:none; border:none; cursor:pointer; padding:4px; border-radius:4px; transition:background .15s; }
    .copy-btn:hover { background:#fef3c7; }
    .revoke-btn:hover { background:#fee2e2; }
    .modal-overlay { position:fixed; inset:0; background:rgba(15,23,42,.35); backdrop-filter:blur(4px); display:flex; align-items:center; justify-content:center; z-index:300; animation:fadeIn .15s ease; }
    .modal { background:#fff; border-radius:var(--radius-xl); padding:32px; width:460px; max-width:95vw; box-shadow:var(--shadow-lg); border:1px solid var(--border-color); }
    .modal h2 { margin:0 0 6px; font-size:1.2rem; font-weight:700; }
    .modal-sub { color:var(--text-secondary); font-size:.875rem; margin:0 0 20px; }
    .modal .field { display:flex; flex-direction:column; gap:5px; margin-bottom:14px; }
    .modal label { font-size:.75rem; font-weight:600; color:var(--text-secondary); text-transform:uppercase; letter-spacing:.05em; }
    .modal input,.modal select { padding:10px 13px; border:1.5px solid var(--border-color); border-radius:var(--radius-md); font-size:.9rem; background:var(--bg-input); outline:none; }
    .modal input:focus,.modal select:focus { border-color:var(--color-primary); }
    .modal-actions { display:flex; gap:10px; justify-content:flex-end; margin-top:20px; }
    .btn-cancel { padding:9px 18px; background:#fff; border:1.5px solid var(--border-color); border-radius:var(--radius-md); cursor:pointer; font-size:.875rem; }
    .btn-send { padding:9px 18px; background:var(--color-primary); color:#fff; border:none; border-radius:var(--radius-md); font-size:.875rem; font-weight:600; cursor:pointer; }
    .btn-send:disabled { opacity:.55; cursor:not-allowed; }
    .error-banner { background:#fef2f2; color:#dc2626; border:1px solid #fecaca; padding:10px 14px; border-radius:var(--radius-md); margin-bottom:14px; font-size:.875rem; }
    .invite-link-box { background:var(--bg-page); border-radius:var(--radius-md); padding:16px; border:1px solid var(--border-color); }
    .link-label { font-size:.78rem; font-weight:600; color:var(--text-secondary); margin:0 0 8px; }
    .link-row { display:flex; gap:8px; }
    .link-input { flex:1; padding:8px 12px; border:1px solid var(--border-color); border-radius:var(--radius-md); font-size:.8rem; background:#fff; color:var(--text-primary); }
    .copy-link-btn { padding:8px 14px; background:var(--color-primary); color:#fff; border:none; border-radius:var(--radius-md); cursor:pointer; font-size:.82rem; font-weight:600; }
    .link-note { font-size:.75rem; color:var(--text-muted); margin:8px 0 0; }
    .toast { position:fixed; bottom:24px; right:24px; padding:12px 20px; border-radius:10px; font-size:.875rem; font-weight:600; z-index:999; animation:slide-in .2s ease; }
    .success { background:#166534; color:#fff; }
    .error-toast { background:#dc2626; color:#fff; }
    @keyframes slide-in { from{transform:translateY(20px);opacity:0} to{transform:translateY(0);opacity:1} }
  `],
})
export class AdminMembersComponent implements OnInit {
  members        = signal<Member[]>([]);
  pendingInvites = signal<Invitation[]>([]);
  loading        = signal(true);
  saving         = signal<string | null>(null);
  error          = signal('');
  successMsg     = signal('');
  errorMsg       = signal('');

  // Invite modal state
  showInviteModal  = signal(false);
  inviteEmailInput = '';
  inviteRoleInput  = 'MEMBER';
  sendingInvite    = signal(false);
  inviteError      = signal('');
  inviteLink       = signal('');
  inviteEmail      = signal('');

  constructor(
    readonly authService: AuthService,
    private readonly http: HttpClient,
  ) {}

  ngOnInit() {
    this.http.get<{ data: Member[] }>(`${environment.apiUrl}/admin/members`).subscribe({
      next: res => { this.members.set(res.data ?? []); this.loading.set(false); },
      error: () => { this.error.set('Failed to load members'); this.loading.set(false); },
    });
    this.loadInvites();
  }

  loadInvites() {
    this.http.get<{ data: Invitation[] }>(`${environment.apiUrl}/admin/invitations`).subscribe({
      next: res => this.pendingInvites.set(res.data ?? []),
      error: () => {},
    });
  }

  sendInvite() {
    if (!this.inviteEmailInput) return;
    this.sendingInvite.set(true);
    this.inviteError.set('');
    this.http.post<{ data: { inviteUrl: string; email: string } }>(
      `${environment.apiUrl}/admin/invitations`,
      { email: this.inviteEmailInput, role: this.inviteRoleInput },
    ).subscribe({
      next: res => {
        this.inviteLink.set(res.data.inviteUrl);
        this.inviteEmail.set(res.data.email);
        this.sendingInvite.set(false);
        this.loadInvites();
      },
      error: err => {
        this.inviteError.set(err?.error?.message ?? 'Failed to create invitation');
        this.sendingInvite.set(false);
      },
    });
  }

  copyLink() {
    navigator.clipboard.writeText(this.inviteLink()).then(() => {
      this.successMsg.set('Invite link copied to clipboard!');
      setTimeout(() => { this.successMsg.set(''); this.showInviteModal.set(false); this.inviteLink.set(''); this.inviteEmailInput = ''; }, 2000);
    });
  }

  copyInviteLink(inviteId: string) {
    const list = this.pendingInvites();
    let inv: Invitation | undefined;
    for (let idx = 0; idx < list.length; idx++) {
      if (list[idx].id === inviteId) { inv = list[idx]; break; }
    }
    if (inv) {
      this.inviteEmailInput = inv.email;
      this.inviteRoleInput  = inv.role;
      this.showInviteModal.set(true);
      this.sendInvite();
    }
  }

  revokeInvite(id: string) {
    this.http.delete(`${environment.apiUrl}/admin/invitations/${id}`).subscribe({
      next: () => this.pendingInvites.update(list => list.filter(i => i.id !== id)),
      error: () => this.errorMsg.set('Failed to revoke invitation'),
    });
  }

  availableRoles(): string[] {
    if (this.authService.isOwner()) return ROLES;
    return ['VIEWER', 'MEMBER']; // ADMINs can only assign up to MEMBER
  }

  canAssign(targetRole: string): boolean {
    if (this.authService.isOwner()) return true;
    // ADMIN can reassign VIEWER/MEMBER but NOT existing ADMIN/OWNER
    return !['ADMIN', 'OWNER'].includes(targetRole);
  }

  roleCss(role: string | null): string {
    return ROLE_COLORS[role ?? ''] ?? '';
  }

  updateRole(member: Member, event: Event) {
    const newRole = (event.target as HTMLSelectElement).value;
    if (newRole === member.role) return;

    this.saving.set(member.userId);
    this.successMsg.set('');
    this.errorMsg.set('');

    this.http.patch(`${environment.apiUrl}/admin/members/${member.userId}/role`, { role: newRole }).subscribe({
      next: () => {
        this.members.update(ms => ms.map(m => m.userId === member.userId ? { ...m, role: newRole } : m));
        this.saving.set(null);
        this.successMsg.set(`${member.name}'s role updated to ${newRole}`);
        setTimeout(() => this.successMsg.set(''), 3000);
      },
      error: (err) => {
        this.saving.set(null);
        this.errorMsg.set(err?.error?.message ?? 'Failed to update role');
        setTimeout(() => this.errorMsg.set(''), 4000);
      },
    });
  }
}
