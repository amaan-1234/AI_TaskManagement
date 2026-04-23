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

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly apiBase = environment.apiUrl;

  readonly messages = signal<ChatMessage[]>([]);
  readonly isStreaming = signal(false);
  readonly sessionId = signal<string | undefined>(undefined);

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

    const token = this.auth.getAccessToken();
    const body = JSON.stringify({ message, sessionId: this.sessionId() });

    try {
      const response = await fetch(`${this.apiBase}/chat/ask`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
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

            if (parsed.type === 'token') {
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

  loadHistory() {
    return this.http.get<{ data: { messages: ChatMessage[]; meta: { sessionId: string } } }>(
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
