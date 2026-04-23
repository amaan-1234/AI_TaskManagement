import { TaskPriority, TaskStatus } from './enums';

export interface CreateTaskDto {
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  category?: string;
  tags?: string[];
  dueDate?: string;
  assigneeId?: string;
  effortEstimate?: string;
}

export interface UpdateTaskDto {
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  category?: string;
  tags?: string[];
  dueDate?: string;
  assigneeId?: string;
  effortEstimate?: string;
}

export interface TaskFilterDto {
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string;
  category?: string;
  search?: string;
  semanticSearch?: boolean;
  page?: number;
  limit?: number;
}

export interface ChatAskDto {
  message: string;
  sessionId?: string;
}

export interface AcceptTagSuggestionsDto {
  taskId: string;
  acceptedCategory?: string;
  acceptedPriority?: string;
  acceptedTags?: string[];
  wasAccepted: boolean;
}
