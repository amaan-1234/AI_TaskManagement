import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const token = auth.getAccessToken();

  const authReq = token
    ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
    : req;

  return next(authReq).pipe(
    catchError((err: HttpErrorResponse) => {
      const isAuthLogin = req.url.includes('/auth/login');
      const isAuthRegister = req.url.includes('/auth/register');
      const isAuthRefresh = req.url.includes('/auth/refresh');
      const shouldSkipRefresh = isAuthLogin || isAuthRegister || isAuthRefresh;

      if (err.status === 401 && !shouldSkipRefresh) {
        return auth.refreshToken().pipe(
          switchMap(tokens => {
            const retried = req.clone({
              setHeaders: { Authorization: `Bearer ${tokens.accessToken}` },
            });
            return next(retried);
          }),
        );
      }
      return throwError(() => err);
    }),
  );
};
