import { Component, Input } from '@angular/core';

@Component({
  selector: 'ui-button',
  standalone: true,
  template: `
    <button
      [class]="'ui-btn ui-btn--' + variant"
      [class.ui-btn--loading]="loading"
      [disabled]="disabled || loading"
      [type]="type"
    >
      @if (loading) {
        <span class="spinner"></span>
      }
      <ng-content />
    </button>
  `,
  styles: [`
    .ui-btn {
      display: inline-flex; align-items: center; gap: 8px;
      padding: 9px 18px; border-radius: 8px; font-size: .95rem; font-weight: 600;
      border: 1px solid transparent; cursor: pointer; font-family: inherit;
      transition: background .15s, box-shadow .15s, opacity .15s;
    }
    .ui-btn:disabled { opacity: .55; cursor: not-allowed; }
    .ui-btn--primary { background: var(--color-primary); color: #fff; }
    .ui-btn--primary:hover:not(:disabled) { background: var(--color-primary-dark); }
    .ui-btn--secondary { background: transparent; color: var(--text-primary); border-color: var(--border-color); }
    .ui-btn--secondary:hover:not(:disabled) { background: var(--bg-secondary); }
    .ui-btn--danger { background: var(--color-danger, #dc2626); color: #fff; }
    .ui-btn--danger:hover:not(:disabled) { background: var(--color-danger-dark, #b91c1c); }
    .spinner {
      width: 16px; height: 16px; border: 2px solid currentColor; border-top-color: transparent;
      border-radius: 50%; animation: spin .6s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
  `],
})
export class ButtonComponent {
  @Input() variant: 'primary' | 'secondary' | 'danger' = 'primary';
  @Input() loading = false;
  @Input() disabled = false;
  @Input() type: 'button' | 'submit' = 'button';
}
