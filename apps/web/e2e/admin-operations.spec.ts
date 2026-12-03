import { expect, test } from '@playwright/test';

for (const viewport of [{ width: 1440, height: 900 }, { width: 768, height: 900 }, { width: 390, height: 844 }]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`audit and health render at ${viewport.width}px in ${theme} mode`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript((selected) => localStorage.setItem('jobsetu-theme', selected), theme);
      let auditQuery = '';
      await page.route('**/api/v1/**', async (route) => {
        const url = new URL(route.request().url());
        const path = url.pathname;
        let data: unknown = {};
        let meta: unknown;
        if (path.endsWith('/auth/session')) data = { account: { kind: 'Admin', id: 'staff', name: 'Fixture admin', role: { slug: 'super_admin', name: 'Super Admin' }, status: 'active' } };
        if (path.endsWith('/admin/me')) data = { roleSlug: 'super_admin', perms: ['*:manage'] };
        if (path.endsWith('/admin/audit')) {
          auditQuery = url.search;
          data = [{ id: 'audit-1', actor: { kind: 'Admin', id: 'staff', email: null, role: 'super_admin' }, action: 'auth.login_failed', result: 'failure', reason: 'incorrect_password', resource: { type: 'Admin', id: 'staff' }, createdAt: new Date().toISOString(), requestId: 'fixture-request' }];
          meta = { pagination: { page: 1, limit: 25, total: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false } };
        }
        if (path.endsWith('/admin/system/health')) data = { status: 'ok', version: '0.1.0', timestamp: new Date().toISOString(), checks: { database: { status: 'up', latencyMs: 1 } }, databaseMode: 'in-memory', databaseName: 'fixture', scheduler: { running: true, tasks: [{ name: 'Job expiry', status: 'succeeded', completedAt: new Date().toISOString(), durationMs: 2 }], lastSuccessfulTask: { name: 'Job expiry', completedAt: new Date().toISOString() }, recentFailures: [] } };
        if (path.endsWith('/admin/audit/export.csv')) return route.fulfill({ status: 200, contentType: 'text/csv', body: 'Timestamp,Action\n' });
        await route.fulfill({ json: { success: true, data, ...(meta ? { meta } : {}) } });
      });
      await page.goto('/admin/audit');
      await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
      await expect(page.getByText('auth.login_failed')).toBeVisible();
      await page.getByLabel('Result').selectOption('failure');
      await expect.poll(() => auditQuery).toContain('result=failure');
      await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
      if (viewport.width < 1024) {
        await page.getByRole('button', { name: 'Open navigation' }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
      }
      await page.goto('/admin/health');
      await expect(page.getByRole('heading', { name: 'System health' })).toBeVisible();
      await expect(page.getByText('Job expiry', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    });
  }
}
