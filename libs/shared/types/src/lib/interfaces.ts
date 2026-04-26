import { Role, TaskPriority, TaskStatus } from './enums';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  orgId: string;
  orgName: string;
  role: Role;
}

export interface JwtPayload {
  sub: string;
  email: string;
  orgId: string;
  role: Role;
  type: 'access' | 'refresh';
}

export interface TaskDocument {
  taskId: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  category?: string;
  tags: string[];
  assigneeName?: string;
  assigneeRole?: string;
  orgName: string;
  dueDate?: string;
  createdAt: string;
  activitySummary: string;
  similarity?: number;
}

export interface ChatSource {
  taskId: string;
  title: string;
  similarity: number;
}

export interface RetrievedTask {
  taskId: string;
  content: string;
  similarity: number;
}
