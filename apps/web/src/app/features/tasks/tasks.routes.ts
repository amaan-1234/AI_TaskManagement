import { Route } from '@angular/router';

export const TASK_ROUTES: Route[] = [
  {
    path: '',
    loadComponent: () => import('./task-list.component').then(m => m.TaskListComponent),
  },
  {
    path: ':id',
    loadComponent: () => import('./task-detail.component').then(m => m.TaskDetailComponent),
  },
];
