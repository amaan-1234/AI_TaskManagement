import { Component, Input, Output, EventEmitter } from '@angular/core';

@Component({
  selector: 'ui-modal',
  standalone: true,
  template: `
    @if (open) {
      <div class="ui-modal-overlay" (click)="closed.emit()">
        <div class="ui-modal" [style.width]="width" (click)="$event.stopPropagation()">
          <div class="ui-modal__header">
            @if (title) {
              <h2>{{ title }}</h2>
            }
            <ng-content select="[modal-header]" />
            <button class="ui-modal__close" (click)="closed.emit()">&times;</button>
          </div>
          <div class="ui-modal__body">
            <ng-content />
          </div>
          <div class="ui-modal__footer">
            <ng-content select="[modal-footer]" />
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .ui-modal-overlay {
      position:fixed; inset:0; background:rgba(0,0,0,.4);
      display:flex; align-items:center; justify-content:center; z-index:300;
    }
    .ui-modal {
      background:var(--bg-primary); border-radius:16px;
      max-width:95vw; max-height:90vh; display:flex; flex-direction:column;
      box-shadow: 0 20px 60px rgba(0,0,0,.2);
    }
    .ui-modal__header {
      display:flex; align-items:center; justify-content:space-between;
      padding:24px 28px 0;
    }
    .ui-modal__header h2 { margin:0; font-size:1.25rem; font-weight:700; }
    .ui-modal__close {
      background:none; border:none; font-size:1.4rem; cursor:pointer;
      color:var(--text-secondary); padding:4px; line-height:1;
    }
    .ui-modal__body { padding:20px 28px; overflow-y:auto; flex:1; }
    .ui-modal__footer { padding:16px 28px 24px; display:flex; gap:12px; justify-content:flex-end; }
  `],
})
export class ModalComponent {
  @Input() open = false;
  @Input() title?: string;
  @Input() width = '500px';
  @Output() closed = new EventEmitter<void>();
}
