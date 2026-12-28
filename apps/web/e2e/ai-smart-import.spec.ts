import { expect, test } from '@playwright/test';

const title = 'Browser Evidence Analyst';
const description = 'Review job postings, validate important facts and help hiring teams prepare evidence-based listings.';
const source = [
  'Title: ' + title, 'Company: Orchid Evidence Labs', 'Description: ' + description, 'Type: Full-time',
  'Work mode: Remote', 'Experience: 2 to 4 years', 'Category: Evidence Analytics', 'Skill: Evidence Review QA',
  'City: Orchid Bay', 'Apply: https://hiring.example.org/roles/evidence-analyst',
  'Deadline: 2031-06-15T01:15:12.435Z',
].join('\n');

test.beforeEach(async ({ page }) => {
  await page.goto('/admin/login');
  await page.getByLabel('Email', { exact: true }).fill('import-browser@example.org');
  await page.getByLabel('Password', { exact: true }).fill('Browser-Only-Import-Test-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
});

test('extracts a pasted post, creates an explicitly confirmed skill and publishes through the real API', async ({ page }) => {
  await page.getByRole('button', { name: 'Job management', exact: true }).first().click();
  await page.getByRole('link', { name: 'AI Smart Import', exact: true }).first().click();
  await expect(page).toHaveURL(/\/admin\/jobs\/ai-import$/);
  await page.getByRole('textbox', { name: 'Hiring information', exact: true }).fill(source);
  await page.getByRole('button', { name: 'Extract with AI', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Extraction results/ })).toBeVisible();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue(title);
  await expect(page.getByLabel('Work mode', { exact: true })).toHaveValue('remote');
  await expect(page.getByRole('list', { name: 'Selected locations' })).toContainText('Orchid Bay');
  await expect(page.locator('input[name="title"]')).toHaveAttribute('data-ai-state', 'extracted');
  await expect(page.getByLabel('Application deadline date', { exact: true })).toHaveValue('2031-06-15');
  await expect(page.getByLabel('Application deadline time', { exact: true })).toHaveValue('06:45:12.435');
  const before = await page.request.get('/api/v1/admin/jobs?q=' + encodeURIComponent(title));
  expect((await before.json()).data).toEqual([]);

  await page.getByRole('button', { name: 'Create skill', exact: true }).click();
  const catalog = page.getByRole('dialog', { name: 'Create skill' });
  await expect(catalog.getByLabel('Name')).toHaveValue('Evidence Review QA');
  await catalog.getByLabel('Confirm creation of this catalog record').check();
  await catalog.getByRole('button', { name: 'Create and select' }).click();
  await expect(catalog).toBeHidden();
  await expect(page.getByRole('list', { name: 'Selected skills' })).toContainText('Evidence Review QA');

  await page.getByRole('button', { name: 'Preview job' }).click();
  const preview = page.getByRole('dialog', { name: 'Job preview' });
  await expect(preview.getByRole('heading', { name: title })).toBeVisible();
  await expect(preview.getByText(description)).toBeVisible();
  await preview.getByRole('button', { name: 'Back to editing' }).click();

  if (process.env.AI_IMPORT_TEST_REVIEW === 'true') {
    await expect(page.getByRole('button', { name: 'Publish now', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Save as draft' }).click();
    await page.getByRole('button', { name: 'Submit for review' }).click();
    await expect(page.getByRole('heading', { name: 'Job submitted for review' })).toBeVisible();
    await page.getByRole('button', { name: 'Approve job' }).click();
  }
  await page.getByRole('button', { name: 'Publish now', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Job published', exact: true })).toBeVisible();
  const link = page.getByRole('link', { name: 'View published job' });
  const path = await link.getAttribute('href');
  expect(path).toMatch(/^\/jobs\//);
  await link.click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  const publicJob = await page.request.get('/api/v1' + path);
  expect((await publicJob.json()).data.lastDateToApply).toBe('2031-06-15T01:15:12.435Z');
  await page.goto('/jobs?q=' + encodeURIComponent(title));
  await expect(page.getByRole('link', { name: title, exact: true }).first()).toBeVisible();
});

test('keeps manual changes through inline extraction and handles provider throttling on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/jobs/new');
  await page.getByRole('button', { name: /^Theme: light\./ }).click();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await page.getByLabel('Job title', { exact: true }).fill('Manually reviewed title');
  await page.getByRole('button', { name: 'AI Auto-Fill' }).click();
  const input = page.getByRole('textbox', { name: 'Hiring information', exact: true });
  await input.fill('Fixture rate limit');
  await page.getByRole('button', { name: 'Extract with AI', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('provider quota');
  await input.fill(source);
  await page.getByRole('button', { name: 'Extract with AI', exact: true }).click();
  const conflict = page.getByRole('dialog', { name: 'Review before overwriting' });
  await expect(conflict.getByText('Job title', { exact: true })).toBeVisible();
  await conflict.getByRole('button', { name: 'Keep current values' }).click();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('Manually reviewed title');
  await expect(page.getByLabel('Description', { exact: true })).toHaveValue(description);
  await input.fill(source + '\nAdditional note from the hiring team.');
  await page.getByRole('button', { name: 'Re-extract with AI' }).click();
  await conflict.getByRole('button', { name: 'Keep current values' }).click();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('Manually reviewed title');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('schedules an extracted job and keeps it off public listings until publication', async ({ page }) => {
  const scheduledTitle = 'Scheduled Evidence Coordinator';
  await page.goto('/admin/jobs/ai-import');
  await page.getByRole('textbox', { name: 'Hiring information', exact: true })
    .fill(source.replace(title, scheduledTitle).replace('/evidence-analyst', '/scheduled-coordinator'));
  await page.getByRole('button', { name: 'Extract with AI', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Job title', exact: true })).toHaveValue(scheduledTitle);
  if (process.env.AI_IMPORT_TEST_REVIEW === 'true') {
    await page.getByRole('button', { name: 'Save as draft' }).click();
    await page.getByRole('button', { name: 'Submit for review' }).click();
    await page.getByRole('button', { name: 'Approve job' }).click();
  }
  await page.getByRole('button', { name: 'Schedule publication' }).click();
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 16);
  await page.getByLabel('Publishing date and time (IST)', { exact: true }).fill(tomorrow);
  await page.getByRole('button', { name: 'Confirm schedule' }).click();
  await expect(page.getByRole('heading', { name: 'Job scheduled', exact: true })).toBeVisible();
  const query = encodeURIComponent(scheduledTitle);
  const scheduled = await page.request.get('/api/v1/admin/jobs?queue=scheduled&q=' + query);
  const { data: [job] } = await scheduled.json() as { data: Array<{ slug: string; title: string }> };
  expect(job).toEqual(expect.objectContaining({ title: scheduledTitle }));
  const visible = await page.request.get('/api/v1/jobs?q=' + query);
  expect((await visible.json()).data).not.toContainEqual(expect.objectContaining({ slug: job.slug }));
  expect((await page.request.get('/api/v1/jobs/' + job.slug)).status()).toBe(404);
});

test('creates and edits a manual draft with keyboard catalog selection, batches and deadline clearing', async ({ page }) => {
  const title = 'Manual Catalog Designer';
  await page.goto('/admin/jobs/new');
  await page.getByLabel('Job title', { exact: true }).fill(title);
  await page.getByLabel('Description', { exact: true }).fill('Design reviewed catalog workflows and maintain source records for the hiring team.');
  await page.getByLabel('Experience level', { exact: true }).selectOption('entry');
  await page.getByRole('button', { name: 'Company', exact: true }).press('ArrowDown');
  const companySearch = page.getByRole('combobox', { name: 'Search company' });
  await companySearch.fill('Orchid');
  await expect(page.getByRole('option', { name: 'Orchid Evidence Labs', exact: true })).toBeVisible();
  await companySearch.press('ArrowDown');
  await companySearch.press('Enter');
  await expect(page.getByRole('list', { name: 'Selected company' })).toContainText('Orchid Evidence Labs');
  await page.getByRole('button', { name: 'Graduation batches', exact: true }).click();
  const yearSearch = page.getByRole('combobox', { name: 'Search graduation batches' });
  await yearSearch.fill('202');
  await page.getByRole('option', { name: '2026', exact: true }).click();
  await page.getByRole('option', { name: '2027', exact: true }).click();
  await yearSearch.press('Escape');
  const noDeadline = page.getByLabel('No deadline', { exact: true });
  if (await noDeadline.isChecked()) await noDeadline.uncheck();
  await page.getByLabel('Application deadline date', { exact: true }).fill('2032-04-05');
  await page.getByLabel('Application deadline time', { exact: true }).fill('18:30');
  await page.getByText('Advanced SEO', { exact: true }).click();
  await expect(page.getByText(title + ' at Orchid Evidence Labs', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Suggest with Gemini', exact: true }).click();
  await page.getByRole('button', { name: 'Use suggestion in empty fields' }).click();
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page).toHaveURL(/\/admin\/jobs\?status=draft$/);
  await page.getByRole('button', { name: 'Edit ' + title, exact: true }).click();
  await expect(page.getByLabel('Application deadline time', { exact: true })).toHaveValue(/^18:30/);
  await expect(page.getByRole('list', { name: 'Selected graduation batches' })).toContainText('2027');
  await page.getByRole('button', { name: 'Remove 2026', exact: true }).click();
  await page.getByRole('button', { name: 'Clear deadline' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Changes saved.', { exact: true })).toBeVisible();
  const list = await page.request.get('/api/v1/admin/jobs?q=' + encodeURIComponent(title));
  const { data: [row] } = await list.json();
  const result = await page.request.get('/api/v1/admin/jobs/' + row.id);
  expect((await result.json()).data).toMatchObject({
    batches: [2027], lastDateToApply: null, companyName: 'Orchid Evidence Labs',
    seo: { metaTitle: title + ' at Orchid Evidence Labs' },
  });
});
