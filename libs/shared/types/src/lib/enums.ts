// Re-export from Prisma so there is a single source of truth for enum values.
// All API code that imports Role/TaskStatus/TaskPriority should use this.
export { Role, TaskStatus, TaskPriority } from '@prisma/client';

export enum ChatIntent {
  QUERY = 'query',
  CREATE_TASK = 'create_task',
  UPDATE_TASK = 'update_task',
  DELETE_TASK = 'delete_task',
  STATUS_REPORT = 'status_report',
  UNKNOWN = 'unknown',
}
