import { Route } from '@angular/router';

export const AUTH_ROUTES: Route[] = [
  {
    path: 'login',
    loadComponent: () => import('./login.component').then(m => m.LoginComponent),
  },
  {
    path: 'register',
    loadComponent: () => import('./register.component').then(m => m.RegisterComponent),
  },
  {
    path: 'accept-invite',
    loadComponent: () => import('./accept-invite.component').then(m => m.AcceptInviteComponent),
  },
  { path: '', redirectTo: 'login', pathMatch: 'full' },
];
