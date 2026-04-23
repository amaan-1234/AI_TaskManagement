import { Component, Input } from '@angular/core';

@Component({
  selector: 'ui-card',
  standalone: true,
  template: `
    <div class="ui-card" [class.ui-card--interactive]="interactive">
      @if (header) {
        <div class="ui-card__header">{{ header }}</div>
      }
      <div class="ui-card__body">
        <ng-content />
      </div>
      <ng-content select="[card-footer]" />
    </div>
  `,
  styles: [`
    .ui-card {
      background: var(--bg-primary); border: 1px solid var(--border-color);
      border-radius: 12px; overflow: hidden;
    }
    .ui-card--interactive { cursor: pointer; transition: box-shadow .15s, transform .15s; }
    .ui-card--interactive:hover { box-shadow: var(--shadow-md); transform: translateY(-2px); }
    .ui-card__header {
      padding: 16px 20px; font-weight: 600; font-size: 1.05rem;
      border-bottom: 1px solid var(--border-color);
    }
    .ui-card__body { padding: 16px 20px; }
  `],
})
export class CardComponent {
  @Input() header?: string;
  @Input() interactive = false;
}
