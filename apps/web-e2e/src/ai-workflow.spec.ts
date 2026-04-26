import { test, expect } from '@playwright/test';

const API = 'http://localhost:3000/api';

/** Build a fake JWT whose payload the Angular app can base64-decode client-side. */
function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body   = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.e2e-fake-sig`;
}

const ACCESS_TOKEN = makeFakeJwt({
  sub:   'user-e2e-001',
  email: 'e2e@test.com',
  orgId: 'org-e2e-001',
  role:  'OWNER',
  type:  'access',
  iat:   1700000000,
  exp:   9999999999,
});

const MOCK_TASK = {
  id:          'task-e2e-001',
  title:       'E2E Test Task',
  description: 'Created during e2e test',
  status:      'TODO',
  priority:    'MEDIUM',
  tags:        [],
  orgId:       'org-e2e-001',
  createdAt:   new Date().toISOString(),
  updatedAt:   new Date().toISOString(),
};

test.describe('AI Workflow — login → create task → ask chat', () => {
  test.beforeEach(async ({ page }) => {
    // Auth endpoints
    await page.route(`${API}/auth/login`, route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: { accessToken: ACCESS_TOKEN, refreshToken: 'fake-refresh', expiresIn: 3600 },
        }),
      }),
    );

    await page.route(`${API}/auth/profile`, route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            id: 'user-e2e-001',
            email: 'e2e@test.com',
            name: 'E2E User',
            memberships: [{ orgId: 'org-e2e-001', role: 'OWNER', org: { name: 'E2E Org' } }],
          },
        }),
      }),
    );

    await page.route(`${API}/auth/logout`, route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":null}' }),
    );

    // Tasks — differentiate suggest-tags (returns null), POST (created task), GET list
    await page.route(`${API}/tasks**`, route => {
      const url = route.request().url();
      const method = route.request().method();

      if (url.includes('suggest-tags') || url.includes('tag-suggestions')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: null }),
        });
      }
      if (method === 'POST') {
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ data: MOCK_TASK }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: [MOCK_TASK], meta: { total: 1, page: 1, limit: 20 } }),
      });
    });

    // Reports
    await page.route(`${API}/reports/insights`, route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: [{ type: 'anomaly', message: '1 task is overdue.', severity: 'warning' }],
        }),
      }),
    );

    await page.route(`${API}/reports/standup`, route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { report: '**Done:** E2E Test Task' } }),
      }),
    );

    // Chat — mock SSE stream via fetch (not EventSource)
    await page.route(`${API}/chat/ask`, route => {
      const chunks = [
        `data: ${JSON.stringify({ type: 'session', data: 'sess-e2e-001' })}\n\n`,
        `data: ${JSON.stringify({ type: 'token',   data: 'I found your task: E2E Test Task.' })}\n\n`,
        `data: ${JSON.stringify({ type: 'sources', data: [{ taskId: MOCK_TASK.id, title: MOCK_TASK.title, similarity: 0.95 }] })}\n\n`,
        'data: [DONE]\n\n',
      ].join('');
      return route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
        body: chunks,
      });
    });
  });

  test('full workflow: login → create task → ask AI assistant', async ({ page }) => {
    // ── Step 1: Login ──────────────────────────────────────────────────────────
    await page.goto('/auth/login');
    await expect(page.locator('h2')).toContainText('Sign in');

    await page.fill('input[name="email"]',    'e2e@test.com');
    await page.fill('input[name="password"]', 'password123');
    await page.click('button[type="submit"]');

    await page.waitForURL('**/dashboard', { timeout: 10_000 });

    // ── Step 2: Dashboard — insights card visible ──────────────────────────────
    await expect(page.locator('h1')).toContainText('Dashboard');
    await expect(page.locator('.insights-card')).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('.insights-card .insight')).toContainText('overdue');

    // ── Step 3: Navigate to Tasks ──────────────────────────────────────────────
    await page.locator('a[routerLink="/tasks"]').click();
    await page.waitForURL('**/tasks', { timeout: 5_000 });
    await expect(page.locator('h1')).toContainText('Tasks');

    // ── Step 4: Create a new task ──────────────────────────────────────────────
    await page.locator('button.btn-primary', { hasText: 'New Task' }).click();
    await expect(page.locator('.create-form')).toBeVisible();

    await page.locator('.create-form input[type="text"]').first().fill('E2E Test Task');
    await page.locator('.create-form button.btn-primary', { hasText: 'Create' }).click();

    // Modal closes after creation
    await expect(page.locator('.create-form')).not.toBeVisible({ timeout: 5_000 });

    // ── Step 5: Open chat panel from dashboard ─────────────────────────────────
    await page.locator('a[routerLink="/dashboard"]').click();
    await page.waitForURL('**/dashboard', { timeout: 5_000 });

    await page.locator('.action-card', { hasText: 'Ask AI Assistant' }).click();
    await expect(page.locator('.chat-drawer.open')).toBeVisible({ timeout: 3_000 });

    // ── Step 6: Ask a question ────────────────────────────────────────────────
    await page.locator('.chat-drawer textarea').fill('What tasks do I have?');
    await page.locator('.chat-drawer .send-btn').click();

    // ── Step 7: Verify streamed response and source card ─────────────────────
    await expect(
      page.locator('.chat-drawer .message.assistant .bubble').last(),
    ).toContainText('E2E Test Task', { timeout: 15_000 });

    await expect(
      page.locator('.chat-drawer .source-card').first(),
    ).toBeVisible({ timeout: 5_000 });

    await expect(
      page.locator('.chat-drawer .source-title').first(),
    ).toContainText('E2E Test Task');
  });
});
