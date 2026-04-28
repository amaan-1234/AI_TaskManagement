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
  OnChanges,
  SimpleChanges,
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
          <span>AI Assistant</span>
          <div class="ai-badge">
            <div class="ai-dot"></div>
            <span class="ai-label">Online</span>
          </div>
        </div>
        <div class="header-actions">
          @if (chatService.messages().length > 0) {
            <button class="clear-btn" (click)="clearChat()" title="Clear chat">
              <svg viewBox="0 0 20 20" fill="currentColor" width="14" height="14"><path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clip-rule="evenodd"/></svg>
              Clear
            </button>
          }
          <button class="close-btn" (click)="closePanel.emit()">✕</button>
        </div>
      </div>

      <!-- Messages -->
      <div class="messages-area" #scrollContainer>
        @if (chatService.messages().length === 0) {
          <div class="empty-state">
            <div class="empty-icon">✦</div>
            <p class="greeting">AI Assistant</p>
            <p class="greeting-sub">Ask about your tasks, get insights, or create new ones</p>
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

            <!-- Sources section — only for completed assistant messages that went through RAG -->
            @if (msg.role === 'assistant' && !msg.streaming && isRagSources(msg.sources)) {
              <div class="sources">
                @if (msg.sources.length > 0) {
                  <button class="sources-toggle" (click)="toggleSources(msg.id)">
                    <span class="sources-icon">📎</span>
                    Sources ({{ msg.sources.length }})
                    <span class="sources-chevron" [class.open]="isSourcesExpanded(msg.id)">›</span>
                  </button>
                  @if (isSourcesExpanded(msg.id)) {
                    <div class="source-cards">
                      @for (src of topSources(msg); track src.taskId) {
                        <button class="source-card" (click)="navigateToTask(src.taskId)">
                          <span class="source-title">{{ src.title }}</span>
                          <span class="similarity-badge">{{ (src.similarity * 100).toFixed(0) }}%</span>
                        </button>
                      }
                    </div>
                  }
                }
              </div>
            }
          </div>
        }
      </div>

      <!-- Undo toast — appears for 10 seconds after a destructive mutation -->
      @if (chatService.pendingUndo()) {
        <div class="undo-toast">
          <span class="undo-label">{{ chatService.pendingUndo()!.description }}</span>
          <button class="undo-btn" (click)="executeUndo()">Undo</button>
        </div>
      }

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
            <div class="footer-actions">
              @if (speechSupported) {
                <button
                  class="mic-btn"
                  [class.recording]="isRecording"
                  (click)="toggleSpeech()"
                  [title]="isRecording ? 'Stop recording' : 'Speak your message'"
                >
                  @if (isRecording) { 🔴 } @else { 🎤 }
                </button>
              }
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
      </div>
    </aside>
  `,
  styles: [`
    .backdrop { display:none; position:fixed; inset:0; background:rgba(15,23,42,.2); backdrop-filter:blur(2px); z-index:199; }
    .backdrop.visible { display:block; animation:fadeIn .2s ease; }
    .chat-drawer { position:fixed; right:0; top:0; bottom:0; width:420px; max-width:100vw; background:#fff; border-left:1px solid var(--border-color); display:flex; flex-direction:column; z-index:200; transform:translateX(100%); transition:transform .28s cubic-bezier(.4,0,.2,1); box-shadow:-8px 0 40px rgba(0,0,0,.08); }
    .chat-drawer.open { transform:translateX(0); }
    .drawer-header { display:flex; align-items:center; justify-content:space-between; padding:16px 20px; border-bottom:1px solid var(--border-light); background:#fff; }
    .header-left { display:flex; align-items:center; gap:10px; font-weight:700; font-size:.95rem; color:var(--text-primary); }
    .ai-badge { display:flex; align-items:center; gap:6px; padding:4px 10px; background:var(--color-primary-light); border-radius:var(--radius-pill); border:1px solid var(--color-primary-mid); }
    .ai-dot { width:7px; height:7px; background:#22c55e; border-radius:50%; animation:pulse 2s infinite; }
    .ai-label { font-size:.75rem; font-weight:600; color:var(--color-primary); }
    .header-actions { display:flex; align-items:center; gap:6px; }
    .clear-btn { display:flex; align-items:center; gap:5px; padding:5px 10px; background:transparent; border:1px solid var(--border-color); border-radius:var(--radius-sm); font-size:.75rem; font-weight:500; color:var(--text-secondary); cursor:pointer; transition:all .15s; }
    .clear-btn:hover { background:#fee2e2; border-color:#fca5a5; color:#dc2626; }
    .close-btn { width:32px; height:32px; background:var(--bg-hover); border:none; border-radius:var(--radius-sm); font-size:1rem; cursor:pointer; color:var(--text-secondary); display:flex; align-items:center; justify-content:center; transition:background .15s; }
    .close-btn:hover { background:var(--border-color); color:var(--text-primary); }
    .messages-area { flex:1; overflow-y:auto; padding:20px; display:flex; flex-direction:column; gap:12px; background:var(--bg-page); }
    .empty-state { display:flex; flex-direction:column; align-items:center; padding:48px 20px; text-align:center; }
    .empty-icon { font-size:2.5rem; margin-bottom:12px; }
    .greeting { font-size:1rem; font-weight:700; margin-bottom:6px; color:var(--text-primary); }
    .greeting-sub { font-size:.8rem; color:var(--text-muted); margin-bottom:24px; }
    .suggested-prompts { display:flex; flex-direction:column; gap:6px; width:100%; }
    .prompt-chip { padding:10px 14px; background:#fff; border:1.5px solid var(--border-color); border-radius:var(--radius-md); cursor:pointer; text-align:left; font-size:.82rem; color:var(--text-secondary); transition:all .15s; font-weight:500; }
    .prompt-chip:hover { border-color:var(--color-primary); color:var(--color-primary); background:var(--color-primary-light); }
    .message { display:flex; flex-direction:column; animation:fadeIn .2s ease; }
    .message.user { align-items:flex-end; }
    .message.assistant { align-items:flex-start; }
    .bubble { max-width:88%; padding:11px 15px; border-radius:14px; font-size:.875rem; line-height:1.6; white-space:pre-wrap; word-break:break-word; }
    .message.user .bubble { background:var(--color-primary); color:#fff; border-bottom-right-radius:3px; }
    .message.assistant .bubble { background:#fff; border:1px solid var(--border-color); border-bottom-left-radius:3px; box-shadow:var(--shadow-xs); }
    .cursor { animation:blink .8s infinite; }
    @keyframes blink { 0%,100%{opacity:1}50%{opacity:0} }
    /* Sources */
    .sources { margin-top:6px; max-width:88%; }
    .sources-toggle { display:flex; align-items:center; gap:5px; padding:4px 10px; background:transparent; border:1px solid var(--border-color); border-radius:var(--radius-pill); cursor:pointer; font-size:.72rem; font-weight:600; color:var(--text-secondary); transition:all .15s; width:100%; text-align:left; }
    .sources-toggle:hover { background:var(--color-primary-light); border-color:var(--color-primary-mid); color:var(--color-primary); }
    .sources-icon { font-size:.85rem; }
    .sources-chevron { margin-left:auto; font-size:1rem; transition:transform .2s; display:inline-block; }
    .sources-chevron.open { transform:rotate(90deg); }
    .source-cards { display:flex; flex-direction:column; gap:4px; margin-top:5px; }
    .source-card { display:flex; align-items:center; gap:8px; padding:6px 11px; background:#fff; border:1.5px solid var(--color-primary-mid); border-radius:var(--radius-md); cursor:pointer; transition:all .15s; font-size:.75rem; text-align:left; width:100%; }
    .source-card:hover { background:var(--color-primary-light); border-color:var(--color-primary); }
    .source-title { color:var(--color-primary); font-weight:600; flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .similarity-badge { padding:2px 7px; background:var(--color-primary-light); color:var(--color-primary); border-radius:var(--radius-pill); font-size:.7rem; font-weight:700; flex-shrink:0; }
    .no-sources-label { display:flex; align-items:center; gap:6px; font-size:.72rem; color:var(--text-muted); font-style:italic; margin:4px 0 0; }
    .no-sources-icon { font-size:.85rem; }
    /* Undo toast */
    .undo-toast { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 16px; background:#1e293b; color:#fff; font-size:.8rem; animation:slideUp .2s ease; }
    @keyframes slideUp { from{transform:translateY(8px);opacity:0} to{transform:translateY(0);opacity:1} }
    .undo-label { flex:1; font-weight:500; }
    .undo-btn { padding:5px 14px; background:#6366f1; color:#fff; border:none; border-radius:var(--radius-md); cursor:pointer; font-size:.78rem; font-weight:700; transition:background .15s; white-space:nowrap; }
    .undo-btn:hover { background:#4f46e5; }
    /* Input */
    .input-area { padding:14px; border-top:1px solid var(--border-light); background:#fff; }
    .input-wrap { border:1.5px solid var(--border-color); border-radius:var(--radius-lg); overflow:hidden; background:#fff; transition:border-color .15s,box-shadow .15s; }
    .input-wrap:focus-within { border-color:var(--color-primary); box-shadow:0 0 0 3px rgba(99,102,241,.1); }
    textarea { width:100%; padding:12px 16px; border:none; background:transparent; color:var(--text-primary); font-size:.875rem; font-family:inherit; resize:none; outline:none; max-height:120px; }
    textarea::placeholder { color:var(--text-muted); }
    .input-footer { display:flex; align-items:center; justify-content:space-between; padding:6px 10px; border-top:1px solid var(--border-light); background:var(--bg-page); }
    .char-count { font-size:.72rem; color:var(--text-muted); }
    .char-count.over { color:#dc2626; }
    .footer-actions { display:flex; align-items:center; gap:6px; }
    .mic-btn { padding:5px 9px; background:transparent; border:1px solid var(--border-color); border-radius:var(--radius-sm); cursor:pointer; font-size:.85rem; transition:all .15s; }
    .mic-btn:hover { background:var(--bg-hover); }
    .mic-btn.recording { background:rgba(220,38,38,.08); border-color:#dc2626; animation:pulse 1s infinite; }
    .send-btn { padding:7px 16px; background:var(--color-primary); color:#fff; border:none; border-radius:var(--radius-md); cursor:pointer; font-size:.82rem; font-weight:600; transition:background .15s,box-shadow .15s; }
    .send-btn:hover:not(:disabled) { background:var(--color-primary-hover); box-shadow:0 3px 10px rgba(99,102,241,.4); }
    .send-btn:disabled { opacity:.45; cursor:not-allowed; }
    .retry-btn { margin-top:8px; padding:5px 12px; background:var(--color-primary); color:#fff; border:none; border-radius:var(--radius-md); cursor:pointer; font-size:.8rem; font-weight:600; }
    .task-ref { font-family:monospace; background:rgba(99,102,241,.08); color:var(--color-primary); border-radius:3px; padding:0 3px; }
  `],
})
export class ChatPanelComponent implements AfterViewChecked, OnChanges {
  @Input() open = false;
  @Output() closePanel = new EventEmitter<void>();
  @ViewChild('scrollContainer') private scrollContainer?: ElementRef<HTMLDivElement>;

  inputText = '';
  suggestedPrompts = SUGGESTED_PROMPTS;
  isRecording = false;
  readonly speechSupported = typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  private readonly _expandedSources = new Set<string>();
  private shouldScroll = false;
  private initialized = false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private recognition: any = null;

  constructor(
    readonly chatService: ChatService,
    private readonly router: Router,
  ) {
    effect(() => {
      const msgs = chatService.messages();
      if (msgs.length > 0) this.shouldScroll = true;
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['open']?.currentValue === true) {
      if (!this.initialized) {
        this.initialized = true;
        this.chatService.initialize();
      }
      setTimeout(() => this.scrollContainer?.nativeElement && this.focusInput(), 280);
    }
  }

  private focusInput() {
    const textarea = this.scrollContainer?.nativeElement
      ?.closest('.chat-drawer')
      ?.querySelector('textarea') as HTMLTextAreaElement | null;
    textarea?.focus();
  }

  ngAfterViewChecked() {
    if (this.shouldScroll) {
      this.scrollToBottom();
      this.shouldScroll = false;
    }
  }

  toggleSources(msgId: string): void {
    if (this._expandedSources.has(msgId)) {
      this._expandedSources.delete(msgId);
    } else {
      this._expandedSources.add(msgId);
    }
  }

  isSourcesExpanded(msgId: string): boolean {
    return this._expandedSources.has(msgId);
  }

  topSources(msg: ChatMessage) {
    return (Array.isArray(msg.sources) ? msg.sources : []).slice(0, 3);
  }

  isRagSources(sources: any): boolean {
    return Array.isArray(sources);
  }

  async executeUndo(): Promise<void> {
    await this.chatService.executeUndo();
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

  toggleSpeech() {
    if (this.isRecording) {
      this.recognition?.stop();
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;

    this.recognition = new Ctor();
    this.recognition.lang = 'en-US';
    this.recognition.interimResults = true;
    this.recognition.maxAlternatives = 1;

    this.recognition.onstart = () => { this.isRecording = true; };
    this.recognition.onend   = () => { this.isRecording = false; };
    this.recognition.onerror = () => { this.isRecording = false; };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    this.recognition.onresult = (event: any) => {
      const transcript = Array.from(event.results as unknown[])
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((r: any) => r[0].transcript as string)
        .join('');
      this.inputText = transcript;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((event.results[event.results.length - 1] as any).isFinal) {
        this.recognition?.stop();
      }
    };

    this.recognition.start();
  }

  clearChat() {
    this.chatService.clearHistory().subscribe({
      next: () => {
        this.chatService.clearLocalMessages();
        this.chatService.sessionId.set(undefined);
        localStorage.removeItem('chat_session_id');
        this._expandedSources.clear();
      },
      error: () => this.chatService.clearLocalMessages(),
    });
  }

  retryLast() {
    const msgs = this.chatService.messages();
    const lastUserIdx = [...msgs].map((m, i) => ({ m, i })).reverse().find(({ m }) => m.role === 'user')?.i;
    if (lastUserIdx === undefined) return;

    const lastUserMsg = msgs[lastUserIdx];
    const failedAssistantId = msgs[lastUserIdx + 1]?.id;

    this.chatService.messages.update(ms =>
      ms.filter(m => m.id !== lastUserMsg.id && m.id !== failedAssistantId),
    );
    this.chatService.ask(lastUserMsg.content);
  }

  formatContent(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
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
