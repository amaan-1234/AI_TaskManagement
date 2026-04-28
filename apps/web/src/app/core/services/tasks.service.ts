import { Injectable, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { tap } from 'rxjs';
import { environment } from '../../../environments/environment';

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE' | 'BLOCKED';
export type TaskPriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface Task {
  id: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  category?: string;
  tags: string[];
  dueDate?: string;
  orgId: string;
  assigneeId?: string;
  effortEstimate?: string;
  createdAt: string;
  updatedAt: string;
  assignee?: { id: string; name: string; email: string };
  org?: { id: string; name: string };
  activity?: ActivityEntry[];
}

export interface ActivityEntry {
  id: string;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
  user: { id: string; name: string };
}

export interface TagSuggestions {
  category: string;
  priority: string;
  tags: string[];
  effortEstimate: string;
  confidence: number;
}

export interface TaskListMeta {
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export interface TaskFilter {
  status?: TaskStatus;
  priority?: TaskPriority;
  category?: string;
  search?: string;
  semanticSearch?: boolean;
  sortByDue?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

@Injectable({ providedIn: 'root' })
export class TasksService {
  private readonly apiBase = environment.apiUrl;

  readonly tasks = signal<Task[]>([]);
  readonly loading = signal(false);
  readonly meta = signal<TaskListMeta>({ total: 0, page: 1, limit: 20, pages: 1 });

  constructor(private readonly http: HttpClient) {}

  loadTasks(filter: TaskFilter = {}) {
    this.loading.set(true);
    let params = new HttpParams();
    if (filter.status) params = params.set('status', filter.status);
    if (filter.priority) params = params.set('priority', filter.priority);
    if (filter.category) params = params.set('category', filter.category);
    if (filter.search) params = params.set('search', filter.search);
    if (filter.semanticSearch) params = params.set('semanticSearch', 'true');
    if (filter.sortByDue) params = params.set('sortByDue', filter.sortByDue);
    if (filter.page) params = params.set('page', filter.page.toString());
    if (filter.limit) params = params.set('limit', filter.limit.toString());

    return this.http.get<{ data: Task[]; meta: TaskListMeta }>(`${this.apiBase}/tasks`, { params }).pipe(
      tap(res => {
        this.tasks.set(res.data ?? []);
        if (res.meta) this.meta.set(res.meta);
        this.loading.set(false);
      }),
    );
  }

  createTask(data: Partial<Task>) {
    return this.http.post<{ data: Task; meta?: { suggestions?: TagSuggestions } }>(
      `${this.apiBase}/tasks`, data,
    );
  }

  updateTask(id: string, data: Partial<Task>) {
    return this.http.patch<{ data: Task }>(`${this.apiBase}/tasks/${id}`, data).pipe(
      tap(res => {
        this.tasks.update(ts => ts.map(t => t.id === id ? res.data : t));
      }),
    );
  }

  deleteTask(id: string) {
    return this.http.delete<{ data: { deleted: boolean } }>(`${this.apiBase}/tasks/${id}`).pipe(
      tap(() => this.tasks.update(ts => ts.filter(t => t.id !== id))),
    );
  }

  getTask(id: string) {
    return this.http.get<{ data: Task }>(`${this.apiBase}/tasks/${id}`);
  }

  getActivity(id: string) {
    return this.http.get<{ data: ActivityEntry[] }>(`${this.apiBase}/tasks/${id}/activity`);
  }

  suggestTagsPreCreate(title: string, description?: string) {
    let url = `${this.apiBase}/tasks/suggest-tags?title=${encodeURIComponent(title)}`;
    if (description) url += `&description=${encodeURIComponent(description)}`;
    return this.http.get<{ data: TagSuggestions | null }>(url);
  }

  getTagSuggestions(taskId: string) {
    return this.http.get<{ data: TagSuggestions | null }>(`${this.apiBase}/tasks/${taskId}/tag-suggestions`);
  }

  submitTagFeedback(taskId: string, feedback: {
    suggestedCategory?: string;
    suggestedPriority?: string;
    suggestedTags?: string[];
    acceptedCategory?: string;
    acceptedPriority?: string;
    acceptedTags?: string[];
    wasAccepted: boolean;
  }) {
    return this.http.post(`${this.apiBase}/tasks/${taskId}/tagging-feedback`, feedback);
  }
}
