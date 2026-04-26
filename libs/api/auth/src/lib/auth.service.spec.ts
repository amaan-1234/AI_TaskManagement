import { Test } from '@nestjs/testing';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { RefreshTokenGuard } from './guards/refresh-token.guard';
import { PrismaService } from '@org/shared/utils';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { ConflictException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: jest.Mocked<any>;
  let jwtService: jest.Mocked<any>;

  beforeEach(async () => {
    prisma = {
      user: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), create: jest.fn() },
      organization: { create: jest.fn() },
      orgMembership: { findFirst: jest.fn(), create: jest.fn() },
      refreshToken: { create: jest.fn(), delete: jest.fn(), findMany: jest.fn(), update: jest.fn() },
      $transaction: jest.fn(),
    };
    jwtService = { sign: jest.fn().mockReturnValue('mock-access-token') };
    const configService = { get: jest.fn().mockReturnValue('test'), getOrThrow: jest.fn().mockReturnValue('test-secret') };

    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    service = module.get(AuthService);
  });

  describe('register', () => {
    it('should create user, org, membership and return tokens', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.$transaction.mockImplementation(async (cb: any) => {
        return cb({
          user: { create: jest.fn().mockResolvedValue({ id: 'u1', email: 'a@b.com', name: 'A' }) },
          organization: { create: jest.fn().mockResolvedValue({ id: 'o1', name: 'Org' }) },
          orgMembership: { create: jest.fn().mockResolvedValue({}) },
        });
      });
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.register('a@b.com', 'A', 'password123', 'Org');
      expect(result).toHaveProperty('accessToken');
      expect(result).toHaveProperty('refreshToken');
    });

    it('should throw ConflictException for duplicate email', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'existing' });
      await expect(service.register('a@b.com', 'A', 'pw', 'Org')).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('should return tokens for valid credentials', async () => {
      const hash = await bcrypt.hash('password123', 12);
      prisma.user.findUnique.mockResolvedValue({ id: 'u1', email: 'a@b.com', passwordHash: hash });
      prisma.orgMembership.findFirst.mockResolvedValue({ orgId: 'o1', role: 'OWNER' });
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.login('a@b.com', 'password123');
      expect(result).toHaveProperty('accessToken');
      expect(jwtService.sign).toHaveBeenCalled();
    });

    it('should throw UnauthorizedException for unknown email', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.login('x@y.com', 'pw')).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException for wrong password', async () => {
      const hash = await bcrypt.hash('correct', 12);
      prisma.user.findUnique.mockResolvedValue({ id: 'u1', email: 'a@b.com', passwordHash: hash });
      await expect(service.login('a@b.com', 'wrong')).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('refresh', () => {
    it('should delete old token and issue new tokens', async () => {
      prisma.refreshToken.delete.mockResolvedValue({});
      prisma.orgMembership.findFirst.mockResolvedValue({ orgId: 'o1', role: 'MEMBER' });
      prisma.user.findUniqueOrThrow.mockResolvedValue({ id: 'u1', email: 'a@b.com' });
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.refresh('u1', 'stored-id');
      expect(result).toHaveProperty('accessToken');
      expect(prisma.refreshToken.delete).toHaveBeenCalledWith({ where: { id: 'stored-id' } });
    });
  });

  describe('logout', () => {
    it('should revoke matching token', async () => {
      const raw = 'test-raw-token';
      const hash = await bcrypt.hash(raw, 10);
      prisma.refreshToken.findMany.mockResolvedValue([{ id: 't1', tokenHash: hash }]);
      prisma.refreshToken.update.mockResolvedValue({});

      await service.logout('u1', raw);
      expect(prisma.refreshToken.update).toHaveBeenCalledWith({
        where: { id: 't1' },
        data: { revokedAt: expect.any(Date) },
      });
    });
  });

  describe('getProfile', () => {
    it('should return user without passwordHash', async () => {
      prisma.user.findUniqueOrThrow.mockResolvedValue({
        id: 'u1', email: 'a@b.com', name: 'A', passwordHash: 'secret', memberships: [],
      });
      const profile = await service.getProfile('u1');
      expect(profile).not.toHaveProperty('passwordHash');
      expect(profile).toHaveProperty('email', 'a@b.com');
    });
  });
});

// ── Refresh Token Security Tests (guard layer) ────────────────────────────────

function makeCtx(body: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ body }) }),
  } as unknown as ExecutionContext;
}

describe('RefreshTokenGuard — token reuse & expiry attacks', () => {
  let guard: RefreshTokenGuard;
  let prisma: jest.Mocked<any>;

  beforeEach(async () => {
    prisma = {
      refreshToken: { findMany: jest.fn() },
    };
    const module = await Test.createTestingModule({
      providers: [
        RefreshTokenGuard,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    guard = module.get(RefreshTokenGuard);
  });

  it('rejects when refreshToken or userId is missing', async () => {
    await expect(guard.canActivate(makeCtx({ userId: 'u1' }))).rejects.toThrow(UnauthorizedException);
    await expect(guard.canActivate(makeCtx({ refreshToken: 'tok' }))).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a revoked token (revokedAt is set — excluded by DB query returning empty)', async () => {
    // Guard queries WHERE revokedAt = null — revoked tokens are excluded; findMany returns []
    prisma.refreshToken.findMany.mockResolvedValue([]);
    await expect(
      guard.canActivate(makeCtx({ userId: 'u1', refreshToken: 'revoked-raw' })),
    ).rejects.toThrow(UnauthorizedException);
    // Confirm the query enforces revokedAt: null so revoked tokens are never matched
    expect(prisma.refreshToken.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ revokedAt: null }) }),
    );
  });

  it('rejects an expired token (expiresAt: {gt: now} — excluded by DB query returning empty)', async () => {
    prisma.refreshToken.findMany.mockResolvedValue([]);
    await expect(
      guard.canActivate(makeCtx({ userId: 'u1', refreshToken: 'expired-raw' })),
    ).rejects.toThrow(UnauthorizedException);
    expect(prisma.refreshToken.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ expiresAt: { gt: expect.any(Date) } }),
      }),
    );
  });

  it('rejects a tampered/wrong token hash', async () => {
    const realHash = await bcrypt.hash('real-token', 10);
    prisma.refreshToken.findMany.mockResolvedValue([{ id: 't1', tokenHash: realHash }]);
    await expect(
      guard.canActivate(makeCtx({ userId: 'u1', refreshToken: 'tampered-token' })),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('allows a valid token and attaches user to request', async () => {
    const raw = 'valid-raw-token';
    const hash = await bcrypt.hash(raw, 10);
    prisma.refreshToken.findMany.mockResolvedValue([{ id: 't1', tokenHash: hash }]);
    const ctx = makeCtx({ userId: 'u1', refreshToken: raw });
    const result = await guard.canActivate(ctx);
    expect(result).toBe(true);
    expect(ctx.switchToHttp().getRequest().user).toEqual({
      userId: 'u1',
      rawToken: raw,
      storedTokenId: 't1',
    });
  });

  it('token reuse attack: second use returns empty set because token was deleted after first use', async () => {
    // Simulates: attacker replays a token that was already rotated (deleted from DB)
    prisma.refreshToken.findMany.mockResolvedValue([]); // already deleted/rotated
    await expect(
      guard.canActivate(makeCtx({ userId: 'u1', refreshToken: 'old-rotated-token' })),
    ).rejects.toThrow(UnauthorizedException);
  });
});
