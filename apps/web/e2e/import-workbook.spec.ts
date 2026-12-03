import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

test('Excel uploads enter preview with quoted fields and require a separate commit', async ({ page }) => {
  let preview = '';
  let committed = false;
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = {};
    if (path.endsWith('/auth/session')) data = { account: { kind: 'Admin', id: 'staff', name: 'Fixture editor', role: 'super_admin', status: 'active' } };
    if (path.endsWith('/admin/me')) data = { roleSlug: 'super_admin', perms: ['*:manage'] };
    if (path.endsWith('/upload/preview')) {
      preview = route.request().postDataJSON().csv;
      data = { totalRows: 1, malformedRows: 0, counts: { needs_review: 1 }, rows: [{ row: 2, status: 'needs_review', title: 'Design, research', companyName: 'Fixture', issues: [] }] };
    }
    if (path.endsWith('/upload/commit')) committed = true;
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('/admin/imports?tab=upload');
  await page.getByLabel('CSV or Excel file').setInputFiles(fileURLToPath(new URL('./fixtures/job-import.xlsx', import.meta.url)));
  const csv = '"sourceIdentifier","title","companyName"\n"DEMO-1","Design, research","Fixture ""Lab"""';
  await expect(page.getByLabel('CSV contents')).toHaveValue(csv);
  await page.getByRole('button', { name: 'Preview rows' }).click();
  await expect(page.getByText('1 total rows', { exact: false })).toBeVisible();
  expect(preview).toBe(csv);
  expect(committed).toBe(false);
});
