import { Component, Input } from '@angular/core';

@Component({
  selector: 'ui-badge',
  standalone: true,
  template: `<span class="ui-badge" [class]="'ui-badge ui-badge--' + color"><ng-content /></span>`,
  styles: [`
    .ui-badge {
      display: inline-block; padding: 3px 10px; border-radius: 20px;
      font-size: .75rem; font-weight: 600; white-space: nowrap;
    }
    .ui-badge--gray { background: var(--badge-gray-bg, #f3f4f6); color: var(--badge-gray-text, #374151); }
    .ui-badge--blue { background: var(--badge-blue-bg, #dbeafe); color: var(--badge-blue-text, #1d4ed8); }
    .ui-badge--purple { background: var(--badge-purple-bg, #ede9fe); color: var(--badge-purple-text, #6d28d9); }
    .ui-badge--green { background: var(--badge-green-bg, #dcfce7); color: var(--badge-green-text, #15803d); }
    .ui-badge--red { background: var(--badge-red-bg, #fee2e2); color: var(--badge-red-text, #dc2626); }
    .ui-badge--orange { background: var(--badge-orange-bg, #ffedd5); color: var(--badge-orange-text, #c2410c); }
    .ui-badge--yellow { background: var(--badge-yellow-bg, #fef9c3); color: var(--badge-yellow-text, #a16207); }
  `],
})
export class BadgeComponent {
  @Input() color: 'gray' | 'blue' | 'purple' | 'green' | 'red' | 'orange' | 'yellow' = 'gray';
}
