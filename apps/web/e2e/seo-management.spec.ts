import { expect, test } from '@playwright/test';

test('staff can save a page title and search exclusion from the SEO dashboard', async ({ page }) => {
  let saved: Record<string, unknown> | null = null;
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = {};
    let meta: unknown;
    if (path.endsWith('/auth/session')) data = { account: { kind: 'Admin', id: 'staff', name: 'Fixture editor', role: 'super_admin', status: 'active' } };
    if (path.endsWith('/admin/me')) data = { roleSlug: 'super_admin', perms: ['*:manage'] };
    if (path.endsWith('/admin/seo/overview')) data = {
      indexing: { enabled: true, landingMinJobs: 3 }, sitemaps: [], sitemapsGeneratedAt: new Date().toISOString(),
      expiredListingsHidden: 0, noindexArticles: 0, slugRedirects: 0,
      brokenApplyLinks: { count: 0, sample: [] },
      articleMetadata: { missingDescription: 0, missingDescriptionSample: [], duplicateTitleGroups: [] },
      listingMetadata: { missingDescription: 0, missingDescriptionSample: [], duplicateTitleGroups: [] },
    };
    if (path.endsWith('/admin/seo/pages')) {
      if (route.request().method() === 'POST') saved = route.request().postDataJSON();
      else {
        data = [];
        meta = { pagination: { page: 1, totalPages: 0, hasNextPage: false } };
      }
    }
    await route.fulfill({ json: { success: true, data, ...(meta ? { meta } : {}) } });
  });
  await page.goto('/admin/seo');
  await page.getByLabel('Public page path').fill('/jobs');
  await page.getByLabel('Page title').fill('Current opportunities');
  await page.getByLabel('Exclude this page from search').check();
  await page.getByRole('button', { name: 'Save page metadata' }).click();
  await expect.poll(() => saved).toMatchObject({ path: '/jobs', title: 'Current opportunities', noindex: true });
});
