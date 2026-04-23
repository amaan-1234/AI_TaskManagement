import axios, { AxiosInstance } from 'axios';

const host = process.env.HOST ?? 'localhost';
const port = process.env.PORT ? Number(process.env.PORT) : 3000;
const baseURL = `http://${host}:${port}`;

describe('API E2E', () => {
  let client: AxiosInstance;
  let accessToken: string;
  let refreshToken: string;
  let userId: string;
  let taskId: string;

  const testEmail = `e2e-${Date.now()}@test.com`;
  const testPassword = 'TestPassword123!';

  beforeAll(() => {
    client = axios.create({ baseURL, validateStatus: () => true });
  });

  describe('Auth Flow', () => {
    it('POST /auth/register - should register a new user', async () => {
      const res = await client.post('/auth/register', {
        email: testEmail,
        name: 'E2E User',
        password: testPassword,
        orgName: 'E2E Org',
      });

      expect(res.status).toBe(201);
      expect(res.data.data).toHaveProperty('accessToken');
      expect(res.data.data).toHaveProperty('refreshToken');

      accessToken = res.data.data.accessToken;
      refreshToken = res.data.data.refreshToken;
    });

    it('POST /auth/register - should reject duplicate email', async () => {
      const res = await client.post('/auth/register', {
        email: testEmail,
        name: 'Dup User',
        password: testPassword,
        orgName: 'Dup Org',
      });

      expect(res.status).toBe(409);
    });

    it('POST /auth/login - should login with valid credentials', async () => {
      const res = await client.post('/auth/login', {
        email: testEmail,
        password: testPassword,
      });

      expect(res.status).toBe(200);
      expect(res.data.data).toHaveProperty('accessToken');
      accessToken = res.data.data.accessToken;
      refreshToken = res.data.data.refreshToken;
    });

    it('POST /auth/login - should reject invalid password', async () => {
      const res = await client.post('/auth/login', {
        email: testEmail,
        password: 'wrongPassword',
      });

      expect(res.status).toBe(401);
    });

    it('GET /auth/profile - should return user profile', async () => {
      const res = await client.get('/auth/profile', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      expect(res.status).toBe(200);
      expect(res.data.data).toHaveProperty('email', testEmail);
      userId = res.data.data.id;
    });

    it('POST /auth/refresh - should rotate refresh token', async () => {
      const res = await client.post('/auth/refresh', {
        userId,
        refreshToken,
      });

      expect(res.status).toBe(200);
      expect(res.data.data).toHaveProperty('accessToken');
      expect(res.data.data.accessToken).not.toBe(accessToken);

      accessToken = res.data.data.accessToken;
      refreshToken = res.data.data.refreshToken;
    });

    it('GET /auth/profile - should work with new access token', async () => {
      const res = await client.get('/auth/profile', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      expect(res.status).toBe(200);
    });
  });

  describe('Tasks CRUD', () => {
    it('POST /tasks - should create a task', async () => {
      const res = await client.post(
        '/tasks',
        { title: 'E2E Test Task', priority: 'HIGH', status: 'TODO' },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );

      expect(res.status).toBe(201);
      expect(res.data.data).toHaveProperty('id');
      expect(res.data.data.title).toBe('E2E Test Task');
      taskId = res.data.data.id;
    });

    it('GET /tasks - should list tasks', async () => {
      const res = await client.get('/tasks', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      expect(res.status).toBe(200);
      expect(res.data.data.length).toBeGreaterThan(0);
      expect(res.data.meta).toHaveProperty('total');
    });

    it('GET /tasks/:id - should get single task', async () => {
      const res = await client.get(`/tasks/${taskId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      expect(res.status).toBe(200);
      expect(res.data.data.id).toBe(taskId);
    });

    it('PATCH /tasks/:id - should update task status', async () => {
      const res = await client.patch(
        `/tasks/${taskId}`,
        { status: 'IN_PROGRESS' },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );

      expect(res.status).toBe(200);
      expect(res.data.data.status).toBe('IN_PROGRESS');
    });

    it('GET /tasks/:id/activity - should show activity log', async () => {
      const res = await client.get(`/tasks/${taskId}/activity`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      expect(res.status).toBe(200);
      expect(res.data.data.length).toBeGreaterThan(0);
    });

    it('DELETE /tasks/:id - should delete task', async () => {
      const res = await client.delete(`/tasks/${taskId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      expect(res.status).toBe(200);
      expect(res.data.data.deleted).toBe(true);
    });
  });

  describe('Chat', () => {
    it('POST /chat/ask - should return SSE stream', async () => {
      const res = await client.post(
        '/chat/ask',
        { message: 'Show my tasks' },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'text/event-stream',
          },
          responseType: 'text',
        },
      );

      expect(res.status).toBe(200);
      expect(typeof res.data).toBe('string');
      expect(res.data).toContain('data:');
    });

    it('GET /chat/history - should return chat history', async () => {
      const res = await client.get('/chat/history', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      expect(res.status).toBe(200);
    });
  });

  describe('Auth Cleanup', () => {
    it('POST /auth/logout - should revoke refresh token', async () => {
      const res = await client.post(
        '/auth/logout',
        { refreshToken },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );

      expect(res.status).toBe(200);
    });
  });
});
