import { expect, test } from '@playwright/test';

test('previews draft navigation and saves its reordered draft without changing live navigation', async ({ page }) => {
  await page.goto('/admin/login');
  await page.getByLabel('Email', { exact: true }).fill('import-browser@example.org');
  await page.getByLabel('Password', { exact: true }).fill('Browser-Only-Import-Test-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  const liveBefore = (await (await page.request.get('/api/v1/site-settings')).json()).data['cms.navigation'];
  expect(liveBefore.items.map((item: { label: string }) => item.label)).toEqual(['Resources', 'Jobs']);
  await page.goto('/admin/content/edit/navigation');
  const preview = page.getByRole('region', { name: 'Draft preview' });
  await expect(preview).toBeVisible();
  await expect(preview.getByText('Resources', { exact: true })).toBeVisible();
  await preview.getByRole('button', { name: 'Resources', exact: true }).click();
  await expect(preview.getByText('Guides', { exact: true })).toBeVisible();

  await page.getByLabel('Preview device').selectOption('mobile');
  const mobilePreview = page.getByRole('region', { name: 'Draft preview' });
  await mobilePreview.getByRole('navigation', { name: 'Draft navigation' }).locator('summary').filter({ hasText: 'Resources' }).click();
  await expect(mobilePreview.getByText('Guides', { exact: true })).toBeVisible();

  const jobsItem = page.locator('details').filter({ hasText: 'Jobs' }).last();
  await jobsItem.locator('summary').click();
  const companiesItem = page.locator('details').filter({ hasText: 'Resources' }).last();
  await jobsItem.getByRole('button', { name: 'Drag Jobs to reorder', exact: true }).dragTo(companiesItem);
  await expect(mobilePreview.getByRole('navigation', { name: 'Draft navigation' }).locator('summary').filter({ hasText: 'Jobs' })).toBeVisible();
  const resourcesItem = page.locator('details').filter({ hasText: 'Resources' }).last();
  await resourcesItem.locator('summary').click();
  await resourcesItem.getByRole('group', { name: 'Dropdown links' }).getByRole('button', { name: 'Move down', exact: true }).click();
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  const saved = (await (await page.request.get('/api/v1/admin/cms/navigation')).json()).data;
  expect(saved.draft.items.map((item: { label: string }) => item.label)).toEqual(['Jobs', 'Resources']);
  expect(saved.draft.items[1].children.map((item: { label: string }) => item.label)).toEqual(['Contact', 'Guides']);
  expect((await (await page.request.get('/api/v1/site-settings')).json()).data['cms.navigation']).toEqual(liveBefore);
});
