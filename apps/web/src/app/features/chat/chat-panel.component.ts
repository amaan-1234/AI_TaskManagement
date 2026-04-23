import {
  Component,
  Input,
  Output,
  EventEmitter,
  signal,
  effect,
  ElementRef,
  ViewChild,
  AfterViewChecked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ChatService, ChatMessage } from '../../core/services/chat.service';

const SUGGESTED_PROMPTS = [
  'What did I finish last week?',
  'Show overdue tasks',
  "Summarize my team's progress",
  "What's blocking the current sprint?",
];

@Component({
  selector: 'app-chat-panel',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="backdrop" [class.visible]="open" (click)="closePanel.emit()"></div>

    <aside class="chat-drawer" [class.open]="open">
      <!-- Header -->
      <div class="drawer-header">
        <div class="header-left">
          <div class="ai-indicator"></div>
          <span>Task Assistant</span>
        </div>
        <button class="close-btn" (click)="closePanel.emit()">✕</button>
      </div>

      <!-- Messages -->
      <div class="messages-area" #scrollContainer>
        @if (chatService.messages().length === 0) {
          <div class="empty-state">
            <p class="greeting">How can I help you with your tasks?</p>
            <div class="suggested-prompts">
              @for (prompt of suggestedPrompts; track prompt) {
                <button class="prompt-chip" (click)="sendSuggested(prompt)">{{ prompt }}</button>
              }
            </div>
          </div>
        }

        @for (msg of chatService.messages(); track msg.id) {
          <div class="message" [class.user]="msg.role === 'user'" [class.assistant]="msg.role === 'assistant'">
            <div class="bubble">
              <span [innerHTML]="formatContent(msg.content)"></span>
              @if (msg.streaming) {
                <span class="cursor">▋</span>
              }
              @if (msg.content === 'Failed to connect to AI service.') {
                <button class="retry-btn" (click)="retryLast()">Retry</button>
              }
            </div>

            <!-- Source cards -->
            @if (msg.sources && msg.sources.length > 0) {
              <div class="sources">
                <p class="sources-label">Sources</p>
                <div class="source-cards">
                  @for (src of msg.sources; track src.taskId) {
                    <button class="source-card" (click)="navigateToTask(src.taskId)">
                      <span class="source-title">{{ src.title }}</span>
                      <span class="similarity">{{ (src.similarity * 100).toFixed(0) }}%</span>
                    </button>
                  }
                </div>
              </div>
            }
          </div>
        }
      </div>

      <!-- Input bar -->
      <div class="input-area">
        <div class="input-wrap">
          <textarea
            #inputRef
            [(ngModel)]="inputText"
            (keydown.enter)="onEnter($event)"
            placeholder="Ask about your tasks…"
            rows="1"
            [disabled]="chatService.isStreaming()"
            (input)="autoResize($event)"
          ></textarea>
          <div class="input-footer">
            <span class="char-count" [class.over]="inputText.length > 1800">{{ inputText.length }}/2000</span>
            <button
              class="send-btn"
              [disabled]="!inputText.trim() || inputText.length > 2000 || chatService.isStreaming()"
              (click)="send()"
            >
              @if (chatService.isStreaming()) { ⏳ } @else { ➤ }
            </button>
          </div>
        </div>
      </div>
    </aside>
  `,
  styles: [`
    .backdrop { display:none; position:fixed; inset:0; background:rgba(0,0,0,.3); z-index:199; }
    .backdrop.visible { display:block; }
    .chat-drawer { position:fixed; right:0; top:0; bottom:0; width:420px; max-width:100vw; background:var(--bg-primary); border-left:1px solid var(--border-color); display:flex; flex-direction:column; z-index:200; transform:translateX(100%); transition:transform .25s cubic-bezier(.4,0,.2,1); box-shadow:-4px 0 24px rgba(0,0,0,.1); }
    .chat-drawer.open { transform:translateX(0); }
    .drawer-header { display:flex; align-items:center; justify-content:space-between; padding:16px 20px; border-bottom:1px solid var(--border-color); }
    .header-left { display:flex; align-items:center; gap:10px; font-weight:600; font-size:1.05rem; }
    .ai-indicator { width:10px; height:10px; background:#22c55e; border-radius:50%; animation:pulse 2s infinite; }
    @keyframes pulse { 0%,100%{opacity:1}50%{opacity:.5} }
    .close-btn { background:none; border:none; font-size:1.2rem; cursor:pointer; color:var(--text-secondary); padding:4px; }
    .messages-area { flex:1; overflow-y:auto; padding:20px; display:flex; flex-direction:column; gap:16px; }
    .empty-state { display:flex; flex-direction:column; align-items:center; padding:40px 20px; text-align:center; }
    .greeting { font-size:1.1rem; font-weight:600; margin-bottom:20px; }
    .suggested-prompts { display:flex; flex-direction:column; gap:8px; width:100%; }
    .prompt-chip { padding:10px 16px; background:var(--bg-secondary); border:1px solid var(--border-color); border-radius:10px; cursor:pointer; text-align:left; font-size:.9rem; transition:background .15s; }
    .prompt-chip:hover { background:var(--border-color); }
    .message { display:flex; flex-direction:column; }
    .message.user { align-items:flex-end; }
    .message.assistant { align-items:flex-start; }
    .bubble { max-width:90%; padding:12px 16px; border-radius:14px; font-size:.95rem; line-height:1.5; white-space:pre-wrap; word-break:break-word; }
    .message.user .bubble { background:var(--color-primary); color:#fff; border-bottom-right-radius:4px; }
    .message.assistant .bubble { background:var(--bg-secondary); border-bottom-left-radius:4px; }
    .cursor { animation:blink .8s infinite; }
    @keyframes blink { 0%,100%{opacity:1}50%{opacity:0} }
    .sources { margin-top:8px; max-width:90%; }
    .sources-label { font-size:.75rem; color:var(--text-secondary); margin:0 0 6px; font-weight:600; text-transform:uppercase; letter-spacing:.05em; }
    .source-cards { display:flex; flex-wrap:wrap; gap:6px; }
    .source-card { display:flex; align-items:center; gap:8px; padding:6px 12px; background:var(--bg-primary); border:1px solid var(--color-primary); border-radius:20px; cursor:pointer; transition:background .15s; font-size:.8rem; }
    .source-card:hover { background:var(--bg-secondary); }
    .source-title { color:var(--color-primary); font-weight:500; max-width:140px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .similarity { color:var(--text-secondary); font-size:.75rem; }
    .input-area { padding:16px; border-top:1px solid var(--border-color); }
    .input-wrap { border:1px solid var(--border-color); border-radius:12px; overflow:hidden; background:var(--bg-input); }
    textarea { width:100%; padding:12px 16px; border:none; background:transparent; color:var(--text-primary); font-size:.95rem; font-family:inherit; resize:none; outline:none; max-height:120px; }
    .input-footer { display:flex; align-items:center; justify-content:space-between; padding:6px 12px; border-top:1px solid var(--border-color); background:var(--bg-secondary); }
    .char-count { font-size:.75rem; color:var(--text-secondary); }
    .char-count.over { color:#dc2626; }
    .send-btn { padding:6px 14px; background:var(--color-primary); color:#fff; border:none; border-radius:8px; cursor:pointer; font-size:.9rem; font-weight:600; }
    .send-btn:disabled { opacity:.5; cursor:not-allowed; }
    .retry-btn { margin-top:8px; padding:6px 14px; background:var(--color-primary); color:#fff; border:none; border-radius:6px; cursor:pointer; font-size:.85rem; }
  `],
})
export class ChatPanelComponent implements AfterViewChecked {
  @Input() open = false;
  @Output() closePanel = new EventEmitter<void>();
  @ViewChild('scrollContainer') private scrollContainer?: ElementRef<HTMLDivElement>;

  inputText = '';
  suggestedPrompts = SUGGESTED_PROMPTS;

  private shouldScroll = false;

  constructor(
    readonly chatService: ChatService,
    private readonly router: Router,
  ) {
    effect(() => {
      const msgs = chatService.messages();
      if (msgs.length > 0) this.shouldScroll = true;
    });
  }

  ngAfterViewChecked() {
    if (this.shouldScroll) {
      this.scrollToBottom();
      this.shouldScroll = false;
    }
  }

  onEnter(event: Event) {
    const e = event as KeyboardEvent;
    if (!e.shiftKey) {
      e.preventDefault();
      this.send();
    }
  }

  async send() {
    const text = this.inputText.trim();
    if (!text || this.chatService.isStreaming()) return;
    this.inputText = '';
    await this.chatService.ask(text);
  }

  sendSuggested(prompt: string) {
    this.inputText = prompt;
    this.send();
  }

  navigateToTask(taskId: string) {
    this.closePanel.emit();
    this.router.navigate(['/tasks', taskId]);
  }

  autoResize(event: Event) {
    const el = event.target as HTMLTextAreaElement;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 120) + 'px';
  }

  retryLast() {
    const msgs = this.chatService.messages();
    const lastUserMsg = [...msgs].reverse().find(m => m.role === 'user');
    if (lastUserMsg) {
      this.chatService.messages.update(ms => ms.filter(m => m.content !== 'Failed to connect to AI service.'));
      this.chatService.ask(lastUserMsg.content);
    }
  }

  formatContent(text: string): string {
    return text
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\[([^\]]+)\]/g, '<span class="task-ref">[$1]</span>');
  }

  private scrollToBottom() {
    if (this.scrollContainer) {
      const el = this.scrollContainer.nativeElement;
      el.scrollTop = el.scrollHeight;
    }
  }
}
