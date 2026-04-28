import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { environment } from '../../../environments/environment';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: ChatSource[];
  pending?: boolean;
  streaming?: boolean;
}

export interface ChatSource {
  taskId: string;
  title: string;
  similarity: number;
}

const SESSION_STORAGE_KEY = 'chat_session_id';

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly apiBase = environment.apiUrl;

  readonly messages = signal<ChatMessage[]>([]);
  readonly isStreaming = signal(false);
  readonly sessionId = signal<string | undefined>(
    localStorage.getItem(SESSION_STORAGE_KEY) ?? undefined,
  );
  readonly pendingIntent = signal<{ intent: string; params: unknown } | undefined>(undefined);
  readonly taskMutated = signal(0);
  readonly pendingUndo = signal<{ token: string; description: string; expiresAt: number } | null>(null);

  private undoTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly http: HttpClient,
    private readonly auth: AuthService,
  ) {}

  async ask(message: string): Promise<void> {
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: message,
    };
    this.messages.update(msgs => [...msgs, userMsg]);

    const assistantMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: '',
      streaming: true,
    };
    this.messages.update(msgs => [...msgs, assistantMsg]);
    this.isStreaming.set(true);

    const authToken = this.auth.getAccessToken();

    // If the user is confirming a pending intent, use the dedicated confirm
    // endpoint so the backend can reliably execute the mutation.
    const pending = this.pendingIntent();
    const CONFIRM_RE = /^(yes|confirm|ok|sure|go ahead|do it|proceed)$/i;
    if (pending && CONFIRM_RE.test(message.trim())) {
      this.pendingIntent.set(undefined);
      try {
        // Use HttpClient so the auth interceptor can refresh expired tokens on 401.
        const json = await firstValueFrom(
          this.http.post<{ data: { message: string; undoToken?: string; undoDescription?: string } | null; error: string | null }>(
            `${this.apiBase}/chat/confirm`,
            { intent: pending.intent, params: pending.params, sessionId: this.sessionId() },
          ),
        );
        const content = json.data?.message ?? 'Done.';
        this.messages.update(msgs =>
          msgs.map(m => m.id === assistantMsg.id ? { ...m, content, streaming: false } : m),
        );
        if (json.data?.undoToken) {
          const token = json.data.undoToken;
          const description = json.data.undoDescription ?? 'Undo last action';
          if (this.undoTimer) clearTimeout(this.undoTimer);
          this.pendingUndo.set({ token, description, expiresAt: Date.now() + 10_000 });
          this.undoTimer = setTimeout(() => this.pendingUndo.set(null), 10_000);
        }
        this.taskMutated.update(n => n + 1);
      } catch (err: unknown) {
        const errMsg = (err as { error?: { error?: string }; status?: number })?.error?.error
          ?? ((err as { status?: number })?.status === 401 ? 'Session expired. Please refresh and try again.' : 'Failed to execute action.');
        this.messages.update(msgs =>
          msgs.map(m => m.id === assistantMsg.id ? { ...m, content: errMsg, streaming: false } : m),
        );
      } finally {
        this.isStreaming.set(false);
      }
      return;
    }

    // Clear any stale pending intent when the user sends a non-confirmation.
    if (pending) this.pendingIntent.set(undefined);

    const body = JSON.stringify({ message, sessionId: this.sessionId() });

    try {
      const response = await fetch(`${this.apiBase}/chat/ask`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body,
      });

      if (!response.body) throw new Error('No response body');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const data = line.slice(6).trim();
          if (data === '[DONE]') break;

          try {
            const parsed = JSON.parse(data) as { type: string; data: unknown };

            if (parsed.type === 'session') {
              const sid = parsed.data as string;
              this.sessionId.set(sid);
              localStorage.setItem(SESSION_STORAGE_KEY, sid);
            } else if (parsed.type === 'token') {
              this.messages.update(msgs =>
                msgs.map(m =>
                  m.id === assistantMsg.id
                    ? { ...m, content: m.content + (parsed.data as string) }
                    : m,
                ),
              );
            } else if (parsed.type === 'sources') {
              this.messages.update(msgs =>
                msgs.map(m =>
                  m.id === assistantMsg.id
                    ? { ...m, sources: parsed.data as ChatSource[], streaming: false }
                    : m,
                ),
              );
            } else if (parsed.type === 'mutated') {
              this.taskMutated.update(n => n + 1);
            } else if (parsed.type === 'undo') {
              const undoData = JSON.parse(parsed.data as string) as { token: string; description: string };
              if (this.undoTimer) clearTimeout(this.undoTimer);
              this.pendingUndo.set({ token: undoData.token, description: undoData.description, expiresAt: Date.now() + 10_000 });
              this.undoTimer = setTimeout(() => this.pendingUndo.set(null), 10_000);
            } else if (parsed.type === 'intent') {
              const raw = parsed.data;
              const intentData = (typeof raw === 'string' ? JSON.parse(raw) : raw) as {
                intent: string;
                params: unknown;
              };
              this.pendingIntent.set(intentData);
              this.messages.update(msgs =>
                msgs.map(m =>
                  m.id === assistantMsg.id
                    ? { ...m, streaming: false }
                    : m,
                ),
              );
            } else if (parsed.type === 'error') {
              this.messages.update(msgs =>
                msgs.map(m =>
                  m.id === assistantMsg.id
                    ? { ...m, content: parsed.data as string, streaming: false }
                    : m,
                ),
              );
            }
          } catch {
            // Non-JSON line, skip
          }
        }
      }
    } catch (err) {
      this.messages.update(msgs =>
        msgs.map(m =>
          m.id === assistantMsg.id
            ? { ...m, content: 'Failed to connect to AI service.', streaming: false }
            : m,
        ),
      );
    } finally {
      this.messages.update(msgs =>
        msgs.map(m => m.id === assistantMsg.id ? { ...m, streaming: false } : m),
      );
      this.isStreaming.set(false);
    }
  }

  async executeUndo(): Promise<void> {
    const undo = this.pendingUndo();
    if (!undo) return;
    this.pendingUndo.set(null);
    if (this.undoTimer) { clearTimeout(this.undoTimer); this.undoTimer = null; }

    try {
      const json = await firstValueFrom(
        this.http.post<{ data: { message: string } | null }>(
          `${this.apiBase}/chat/undo`,
          { token: undo.token, sessionId: this.sessionId() },
        ),
      );
      const content = json.data?.message ?? 'Action undone.';
      const undoneMsg = { id: crypto.randomUUID(), role: 'assistant' as const, content };
      this.messages.update(msgs => [...msgs, undoneMsg]);
      this.taskMutated.update(n => n + 1);
    } catch {
      const errMsg = { id: crypto.randomUUID(), role: 'assistant' as const, content: 'Undo failed. The window may have expired.' };
      this.messages.update(msgs => [...msgs, errMsg]);
    }
  }

  /** Loads the most-recent session from the server and hydrates local state. */
  initialize(): void {
    // The backend wraps responses as { data: T, error: null, meta?: Record<string,unknown> }
    // so messages live at response.data, and sessionId lives at response.meta.sessionId.
    this.http
      .get<{ data: ChatMessage[]; error: string | null; meta?: Record<string, unknown> }>(
        `${this.apiBase}/chat/history`,
      )
      .subscribe({
        next: (response) => {
          const sessionId = response.meta?.['sessionId'] as string | undefined;
          if (sessionId) {
            this.sessionId.set(sessionId);
            localStorage.setItem(SESSION_STORAGE_KEY, sessionId);
          }
          if (response.data && response.data.length > 0) {
            this.messages.set(
              response.data.map(m => ({ ...m, id: m.id ?? crypto.randomUUID() })),
            );
          }
        },
        error: () => { /* Non-fatal: user just starts with a blank slate */ },
      });
  }

  loadHistory() {
    return this.http.get<{ data: ChatMessage[]; error: string | null; meta?: Record<string, unknown> }>(
      `${this.apiBase}/chat/history`,
    );
  }

  clearHistory() {
    return this.http.delete(`${this.apiBase}/chat/history`).pipe();
  }

  clearLocalMessages() {
    this.messages.set([]);
  }
}
