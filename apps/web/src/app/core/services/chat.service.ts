import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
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
    const CONFIRM_RE = /^(yes|confirm|ok|sure|go ahead|do it|proceed)$/i;
    const pending = this.pendingIntent();
    if (pending && CONFIRM_RE.test(message.trim())) {
      this.pendingIntent.set(undefined);
      try {
        const resp = await fetch(`${this.apiBase}/chat/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
          body: JSON.stringify({ intent: pending.intent, params: pending.params, sessionId: this.sessionId() }),
        });
        const json = await resp.json() as { data: { message: string } | null; error: string | null };
        const content = resp.ok
          ? (json.data?.message ?? 'Done.')
          : (json.error ?? 'Action failed. Please try again.');
        this.messages.update(msgs =>
          msgs.map(m => m.id === assistantMsg.id ? { ...m, content, streaming: false } : m),
        );
      } catch {
        this.messages.update(msgs =>
          msgs.map(m => m.id === assistantMsg.id ? { ...m, content: 'Failed to execute action.', streaming: false } : m),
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
            } else if (parsed.type === 'intent') {
              const intentData = JSON.parse(parsed.data as string) as { intent: string; params: unknown };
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
