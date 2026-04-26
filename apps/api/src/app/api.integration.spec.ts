/**
 * Backend Integration Tests
 *
 * Spins up the full NestJS application with a real Prisma client against
 * the test database (DATABASE_URL from .env). Each test group cleans up
 * its own data so suites can run independently.
 *
 * Run: npx nx test api --testFile=src/app/api.integration.spec.ts
 */

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from './app.module';
import { PrismaService } from '@org/shared/utils';

// Unique suffix per test run to avoid email/org-name collisions
const RUN = Date.now();

describe('API Integration Tests', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  // Tokens for two separate users in separate orgs
  let ownerToken: string;
  let ownerUserId: string;
  let ownerOrgId: string;

  let otherToken: string;
  let otherOrgId: string;

  let createdTaskId: string;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    app.setGlobalPrefix('api');
    await app.init();

    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    // Clean up test data in dependency order
    await prisma.taskEmbedding.deleteMany({ where: { task: { org: { name: { contains: `IntTest-${RUN}` } } } } });
    await prisma.task.deleteMany({ where: { org: { name: { contains: `IntTest-${RUN}` } } } });
    await prisma.orgMembership.deleteMany({ where: { org: { name: { contains: `IntTest-${RUN}` } } } });
    await prisma.organization.deleteMany({ where: { name: { contains: `IntTest-${RUN}` } } });
    await prisma.user.deleteMany({ where: { email: { contains: `inttest-${RUN}` } } });
    await app.close();
  });

  // ── Auth ───────────────────────────────────────────────────────────────────

  describe('POST /api/auth/register', () => {
    it('registers owner user and returns tokens', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ email: `owner-${RUN}@inttest-${RUN}.com`, name: 'Owner', password: 'Password123!', orgName: `IntTest-${RUN}-A` });

      expect(res.status).toBe(201);
      expect(res.body.data).toHaveProperty('accessToken');
      ownerToken  = res.body.data.accessToken;
      ownerUserId = (() => { try { return JSON.parse(Buffer.from(ownerToken.split('.')[1], 'base64').toString()).sub; } catch { return ''; } })();
      ownerOrgId  = (() => { try { return JSON.parse(Buffer.from(ownerToken.split('.')[1], 'base64').toString()).orgId; } catch { return ''; } })();
    });

    it('registers a second user in a different org (for RBAC isolation test)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ email: `other-${RUN}@inttest-${RUN}.com`, name: 'Other', password: 'Password123!', orgName: `IntTest-${RUN}-B` });

      expect(res.status).toBe(201);
      otherToken = res.body.data.accessToken;
      otherOrgId = (() => { try { return JSON.parse(Buffer.from(otherToken.split('.')[1], 'base64').toString()).orgId; } catch { return ''; } })();
    });

    it('rejects duplicate email with 409', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ email: `owner-${RUN}@inttest-${RUN}.com`, name: 'Dup', password: 'Password123!', orgName: 'Dup Org' });
      expect(res.status).toBe(409);
    });
  });

  describe('POST /api/auth/login', () => {
    it('returns tokens for valid credentials', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: `owner-${RUN}@inttest-${RUN}.com`, password: 'Password123!' });
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveProperty('accessToken');
    });

    it('returns 401 for wrong password', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: `owner-${RUN}@inttest-${RUN}.com`, password: 'wrong' });
      expect(res.status).toBe(401);
    });

    it('returns 401 for unknown email', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'nobody@nowhere.com', password: 'pw' });
      expect(res.status).toBe(401);
    });
  });

  // ── Auth Guard ─────────────────────────────────────────────────────────────

  describe('GET /api/auth/profile', () => {
    it('returns profile for authenticated user', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/auth/profile')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.email).toContain(`inttest-${RUN}`);
    });

    it('returns 401 without token', async () => {
      const res = await request(app.getHttpServer()).get('/api/auth/profile');
      expect(res.status).toBe(401);
    });
  });

  // ── Tasks CRUD ─────────────────────────────────────────────────────────────

  describe('POST /api/tasks', () => {
    it('creates a task and returns it', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/tasks')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ title: `Integration Task ${RUN}`, priority: 'HIGH', status: 'TODO' });

      expect(res.status).toBe(201);
      expect(res.body.data.title).toBe(`Integration Task ${RUN}`);
      createdTaskId = res.body.data.id;
    });
  });

  describe('GET /api/tasks', () => {
    it('returns tasks for the authenticated user\'s org', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/tasks')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      const titles = (res.body.data as any[]).map((t: any) => t.title);
      expect(titles).toContain(`Integration Task ${RUN}`);
    });

    it('RBAC: other user cannot see owner\'s task', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/tasks')
        .set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(200);
      // Other org's task list must NOT contain owner's task
      const ids = (res.body.data as any[]).map((t: any) => t.id);
      expect(ids).not.toContain(createdTaskId);
    });
  });

  describe('PATCH /api/tasks/:id', () => {
    it('updates task status', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/tasks/${createdTaskId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'IN_PROGRESS' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('IN_PROGRESS');
    });

    it('RBAC: other user cannot update owner\'s task', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/tasks/${createdTaskId}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ status: 'DONE' });
      // Should be 404 (not found in other org) not 403
      expect([403, 404]).toContain(res.status);
    });
  });

  // ── Health ─────────────────────────────────────────────────────────────────

  describe('GET /api/health', () => {
    it('returns status and db check without auth', async () => {
      const res = await request(app.getHttpServer()).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('status');
      expect(res.body.checks.db.ok).toBe(true);
    });
  });
});
