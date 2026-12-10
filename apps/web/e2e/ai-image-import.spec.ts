import { expect, test, type Locator } from '@playwright/test';

async function sendScreenshot(zone: Locator, type: 'paste' | 'drop', name: string) {
  await zone.evaluate(async (element, { type, name }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 760;
    canvas.height = 300;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'black';
    ctx.font = '30px sans-serif';
    ctx.fillText('Synthetic hiring screenshot ' + name, 24, 70);
    const png = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), 'image/png'));
    const transfer = new DataTransfer();
    transfer.items.add(new File([png], name, { type: 'image/png' }));
    element.dispatchEvent(type === 'paste' ? new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
      : new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
  }, { type, name });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/admin/login');
  await page.getByLabel('Email', { exact: true }).fill('import-browser@example.org');
  await page.getByLabel('Password', { exact: true }).fill('Browser-Only-Import-Test-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto('/admin/content/ai-importer/screenshot-to-job');
});

test('combines two ordered screenshots into one job with evidence from both images', async ({ page }) => {
  const zone = page.getByRole('region', { name: 'Screenshot upload and paste area' });
  await sendScreenshot(zone, 'paste', 'clipboard.png');
  await sendScreenshot(zone, 'drop', 'second.png');
  await sendScreenshot(zone, 'drop', 'discard.png');
  await page.getByRole('button', { name: 'Remove image 3' }).click();
  await page.getByRole('button', { name: 'Move image 2 earlier' }).click();
  await expect(page.getByRole('button', { name: 'Image 1 · second.png' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Image 1 zoom', exact: true }).selectOption('200');
  await expect(page.getByRole('img', { name: 'Source screenshot 1' })).toHaveAttribute('style', 'width: 200%;');
  const submit = page.waitForResponse((response) => response.url().includes('/imports/sessions/images') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Start import' }).click();
  expect((await submit).status()).toBe(202);
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('Browser Screenshot Analyst');
  await expect(page.getByRole('combobox', { name: 'Record to review' }).locator('option')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Source screenshots' })).toBeVisible();
  await page.getByText(/Source evidence \(/).click();
  await expect(page.getByRole('button', { name: 'Image 1', exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: 'Image 2', exact: true }).last().click();
  await expect(page.getByRole('img', { name: 'Source screenshot 2' })).toBeVisible();
  const id = new URL(page.url()).searchParams.get('session');
  const { data } = await (await page.request.get('/api/v1/admin/ai/imports/sessions/' + id)).json();
  expect(data.imageCount).toBe(2);
  expect(data.items[0].evidence).toEqual(expect.arrayContaining([
    expect.objectContaining({ field: 'title', imageIndex: 1 }),
    expect.objectContaining({ field: 'applyUrl', imageIndex: 2 }),
  ]));
});

test('extracts, edits and publishes a job from a single screenshot', async ({ page }) => {
  await sendScreenshot(page.getByRole('region', { name: 'Screenshot upload and paste area' }), 'paste', 'single.png');
  await page.getByRole('button', { name: 'Start import' }).click();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('Browser Screenshot Analyst');
  await expect(page.getByLabel('Application deadline (IST)', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Preview job' }).click();
  const preview = page.getByRole('dialog', { name: 'Job preview' });
  await expect(preview.getByRole('heading', { name: 'Browser Screenshot Analyst' })).toBeVisible();
  await preview.getByRole('button', { name: 'Back to editing' }).click();
  await page.getByLabel('Job title', { exact: true }).fill('Reviewed Screenshot Analyst');
  await expect(page.getByRole('button', { name: 'Publish now', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue to save and publish' }).click();
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByRole('heading', { name: 'Draft saved', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish now', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page.getByRole('heading', { name: 'Job submitted for review' })).toBeVisible();
  await page.getByRole('button', { name: 'Approve job' }).click();
  await page.getByRole('button', { name: 'Publish now', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Job published', exact: true })).toBeVisible();
  const publicPath = await page.getByRole('link', { name: 'View published job' }).getAttribute('href');
  const published = await page.request.get('/api/v1' + publicPath);
  expect(published.ok()).toBe(true);
  expect((await published.json()).data.title).toBe('Reviewed Screenshot Analyst');
});

test('saves an edited company draft across reload and publishes a company with verification off', async ({ page }) => {
  const zone = page.getByRole('region', { name: 'Screenshot upload and paste area' });
  await sendScreenshot(zone, 'paste', 'company-profile.png');
  await page.getByRole('combobox', { name: 'Extract', exact: true }).selectOption('company');
  await page.getByRole('button', { name: 'Start import' }).click();
  await expect(page.getByLabel('Company name', { exact: true })).toHaveValue('Browser Screenshot Company');
  await page.getByLabel('Company name', { exact: true }).fill('Reviewed Screenshot Company');
  await page.getByRole('button', { name: 'Continue to save and publish' }).click();
  const draft = page.waitForResponse((response) => response.url().endsWith('/company-draft') && response.request().method() === 'PATCH');
  await page.getByRole('button', { name: 'Save company draft' }).click();
  expect((await draft).status()).toBe(200);
  const before = await page.request.get('/api/v1/admin/companies?q=Reviewed%20Screenshot%20Company');
  expect((await before.json()).data).toEqual([]);
  await page.reload();
  await expect(page.getByLabel('Company name', { exact: true })).toHaveValue('Reviewed Screenshot Company');
  await page.getByRole('button', { name: 'Preview company' }).click();
  const preview = page.getByRole('dialog', { name: 'Company preview' });
  await expect(preview.getByRole('heading', { name: 'Reviewed Screenshot Company' })).toBeVisible();
  await preview.getByRole('button', { name: 'Back to editing' }).click();
  await expect(page.getByText('Verified identity', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue to save and publish' }).click();
  await page.getByRole('button', { name: 'Publish company' }).click();
  const published = page.waitForResponse((response) => response.url().endsWith('/items/0/save') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Confirm publication' }).click();
  const { id } = (await (await published).json()).data;
  const profile = (await (await page.request.get('/api/v1/admin/companies/' + id)).json()).data;
  expect(profile.isVerified).toBe(false);
  await expect(page.getByRole('link', { name: 'View public company' })).toBeVisible();
});
