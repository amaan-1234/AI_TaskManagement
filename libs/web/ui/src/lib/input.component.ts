import { Component, Input, Output, EventEmitter, forwardRef } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

@Component({
  selector: 'ui-input',
  standalone: true,
  template: `
    <div class="ui-input-group">
      @if (label) {
        <label class="ui-input__label">{{ label }}</label>
      }
      @if (multiline) {
        <textarea
          class="ui-input__control"
          [placeholder]="placeholder"
          [disabled]="isDisabled"
          [rows]="rows"
          [maxLength]="maxLength ?? 99999"
          [value]="value"
          (input)="onInput($event)"
          (blur)="onTouched()"
        ></textarea>
      } @else {
        <input
          class="ui-input__control"
          [type]="type"
          [placeholder]="placeholder"
          [disabled]="isDisabled"
          [maxLength]="maxLength ?? 99999"
          [value]="value"
          (input)="onInput($event)"
          (blur)="onTouched()"
        />
      }
      <div class="ui-input__footer">
        @if (error) {
          <span class="ui-input__error">{{ error }}</span>
        }
        @if (maxLength) {
          <span class="ui-input__counter" [class.over]="value.length > maxLength * 0.9">
            {{ value.length }}/{{ maxLength }}
          </span>
        }
      </div>
    </div>
  `,
  styles: [`
    .ui-input-group { display: flex; flex-direction: column; gap: 6px; }
    .ui-input__label { font-size: .875rem; font-weight: 500; color: var(--text-secondary); }
    .ui-input__control {
      padding: 10px 14px; border: 1px solid var(--border-color); border-radius: 8px;
      font-size: 1rem; background: var(--bg-input); color: var(--text-primary);
      font-family: inherit; outline: none; transition: border-color .15s;
    }
    .ui-input__control:focus { border-color: var(--color-primary); }
    .ui-input__control:disabled { opacity: .6; }
    textarea.ui-input__control { resize: vertical; }
    .ui-input__footer { display: flex; justify-content: space-between; min-height: 18px; }
    .ui-input__error { font-size: .8rem; color: var(--color-danger, #dc2626); }
    .ui-input__counter { font-size: .75rem; color: var(--text-secondary); margin-left: auto; }
    .ui-input__counter.over { color: var(--color-danger, #dc2626); }
  `],
  providers: [{
    provide: NG_VALUE_ACCESSOR,
    useExisting: forwardRef(() => InputComponent),
    multi: true,
  }],
})
export class InputComponent implements ControlValueAccessor {
  @Input() label?: string;
  @Input() placeholder = '';
  @Input() type = 'text';
  @Input() error?: string;
  @Input() multiline = false;
  @Input() rows = 3;
  @Input() maxLength?: number;

  value = '';
  isDisabled = false;
  onChange: (val: string) => void = () => {};
  onTouched: () => void = () => {};

  writeValue(val: string) { this.value = val ?? ''; }
  registerOnChange(fn: (val: string) => void) { this.onChange = fn; }
  registerOnTouched(fn: () => void) { this.onTouched = fn; }
  setDisabledState(disabled: boolean) { this.isDisabled = disabled; }

  onInput(event: Event) {
    const el = event.target as HTMLInputElement | HTMLTextAreaElement;
    this.value = el.value;
    this.onChange(this.value);
  }
}
