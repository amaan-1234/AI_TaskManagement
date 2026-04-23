import { RolesGuard } from '../guards/roles.guard';
import { Reflector } from '@nestjs/core';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';

interface AuthUser { id: string; email: string; name: string; orgId: string; role: Role; }

function makeContext(user: Partial<AuthUser>): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: Reflector;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new RolesGuard(reflector);
  });

  it('allows access when no roles are required', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    const ctx = makeContext({ role: Role.VIEWER });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('allows OWNER to access ADMIN route', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Role.ADMIN]);
    const ctx = makeContext({ role: Role.OWNER });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('allows ADMIN to access ADMIN route', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Role.ADMIN]);
    const ctx = makeContext({ role: Role.ADMIN });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('denies MEMBER from ADMIN-only route', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Role.ADMIN]);
    const ctx = makeContext({ role: Role.MEMBER });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('denies VIEWER from MEMBER route', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Role.MEMBER]);
    const ctx = makeContext({ role: Role.VIEWER });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('allows MEMBER to access MEMBER+ route', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Role.MEMBER]);
    const ctx = makeContext({ role: Role.MEMBER });
    expect(guard.canActivate(ctx)).toBe(true);
  });
});
