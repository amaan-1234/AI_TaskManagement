import { Component, Input, Output, EventEmitter } from '@angular/core';

@Component({
  selector: 'ui-drawer',
  standalone: true,
  template: `
    <div class="ui-backdrop" [class.visible]="open" (click)="closed.emit()"></div>
    <aside class="ui-drawer" [class.open]="open" [style.width]="width">
      <div class="ui-drawer__header">
        <ng-content select="[drawer-header]" />
        <button class="ui-drawer__close" (click)="closed.emit()">&times;</button>
      </div>
      <div class="ui-drawer__body">
        <ng-content />
      </div>
      <ng-content select="[drawer-footer]" />
    </aside>
  `,
  styles: [`
    .ui-backdrop { display:none; position:fixed; inset:0; background:rgba(0,0,0,.3); z-index:199; }
    .ui-backdrop.visible { display:block; }
    .ui-drawer {
      position:fixed; right:0; top:0; bottom:0; max-width:100vw;
      background:var(--bg-primary); border-left:1px solid var(--border-color);
      display:flex; flex-direction:column; z-index:200;
      transform:translateX(100%); transition:transform .25s cubic-bezier(.4,0,.2,1);
      box-shadow: -4px 0 24px rgba(0,0,0,.1);
    }
    .ui-drawer.open { transform:translateX(0); }
    .ui-drawer__header {
      display:flex; align-items:center; justify-content:space-between;
      padding:16px 20px; border-bottom:1px solid var(--border-color);
    }
    .ui-drawer__close {
      background:none; border:none; font-size:1.4rem; cursor:pointer;
      color:var(--text-secondary); padding:4px; line-height:1;
    }
    .ui-drawer__body { flex:1; overflow-y:auto; padding:20px; }
  `],
})
export class DrawerComponent {
  @Input() open = false;
  @Input() width = '420px';
  @Output() closed = new EventEmitter<void>();
}
