import { expect, test, type Page } from '@playwright/test';

const base = '/admin/content/ai-importer';
const textJob = [
  'Title: Browser Text Analyst', 'Company: Orchid Evidence Labs',
  'Description: Maintain reviewed hiring records and write clear reports for internal teams.',
  'Type: Full-time', 'Work mode: Remote', 'Experience: Fresher', 'Apply: https://hiring.example.org/text-apply',
].join('\n');

test.beforeEach(async ({ page }) => {
  await page.goto('/admin/login');
  await page.getByLabel('Email', { exact: true }).fill('import-browser@example.org');
  await page.getByLabel('Password', { exact: true }).fill('Browser-Only-Import-Test-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
});

async function saveJob(page: Page) {
  await page.getByRole('button', { name: 'Continue to save and publish' }).click();
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByRole('heading', { name: 'Draft saved', exact: true })).toBeVisible();
}

test('runs text intake, restores corrections after reprocessing, and verifies history, settings and recorded usage', async ({ page, browser, baseURL }) => {
  await page.goto(base);
  await page.getByRole('button', { name: /Text to Job/ }).click();
  await page.getByLabel('Source text').fill(textJob);
  await page.getByLabel('Source URL (optional)').fill('https://hiring.example.org/source-notice');
  await page.getByRole('button', { name: 'Start import' }).click();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('Browser Text Analyst');
  await page.getByLabel('Job title', { exact: true }).fill('Reviewed Text Analyst');
  await page.getByRole('button', { name: 'Save edits and reprocess' }).click();
  await expect(page).toHaveURL(/retry=/);
  await page.getByLabel('Source text').fill(textJob);
  await page.getByRole('button', { name: 'Start import' }).click();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('Reviewed Text Analyst');
  await expect(page.getByLabel('Job title', { exact: true })).toHaveAttribute('data-ai-state', 'manual');
  const sessionId = new URL(page.url()).searchParams.get('session');
  expect(sessionId).toMatch(/^[a-f0-9]{24}$/);
  await saveJob(page);
  await page.getByRole('link', { name: 'Import History' }).click();
  const current = page.getByRole('link', { name: 'Resume review' }).and(page.locator(`a[href*="session=${sessionId}"]`));
  await expect(current).toBeVisible();
  await current.click();
  await page.getByRole('button', { name: 'Continue to save and publish' }).click();
  await expect(page.getByRole('heading', { name: 'Draft saved', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await page.getByRole('button', { name: 'Approve job' }).click();
  await page.getByRole('button', { name: 'Publish now', exact: true }).click();
  const publicPath = await page.getByRole('link', { name: 'View published job' }).getAttribute('href');
  const publicContext = await browser.newContext({ baseURL });
  try {
    const published = await publicContext.request.get('/api/v1' + publicPath);
    expect(published.ok()).toBe(true);
    expect((await published.json()).data.title).toBe('Reviewed Text Analyst');
    const publicPage = await publicContext.newPage();
    await publicPage.goto(publicPath!);
    await expect(publicPage.getByRole('heading', { name: 'Reviewed Text Analyst', exact: true })).toBeVisible();
  } finally {
    await publicContext.close();
  }
  await page.getByRole('link', { name: 'AI Settings' }).click();
  await expect(page.getByText('Configured', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByText(/Connected to gemini using/)).toBeVisible();
  await page.getByRole('link', { name: 'AI Usage' }).click();
  await expect(page.getByRole('heading', { name: 'Daily attempts (UTC)' })).toBeVisible();
  await expect(page.getByText('Provider attempts', { exact: true })).toBeVisible();
});

test('retrieves a fixture website through the URL importer, reviews the extraction and saves its job', async ({ page }) => {
  await page.goto(base + '/url-to-job');
  await page.getByLabel('Public URL').fill('https://hiring.example.org/roles/url-analyst');
  await page.getByRole('button', { name: 'Fetch and extract' }).click();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('Browser URL Analyst');
  await expect(page.getByText('Source retrieved', { exact: true })).toBeVisible();
  await expect(page.getByText('Public page text', { exact: true })).toBeVisible();
  await saveJob(page);
});

test('previews a CSV and saves multiple confirmed job drafts', async ({ page }) => {
  await page.goto(base + '/csv-to-jobs');
  const csv = [
    'Job Title,Company,Description,Job Type,Work Mode,Experience Level',
    'Browser CSV Engineer,Orchid Evidence Labs,Review imported technical records and maintain documentation.,Full-time,Remote,Fresher',
    'Browser CSV Coordinator,Orchid Evidence Labs,Coordinate reviews and prepare publication notes for listings.,Full-time,Remote,Fresher',
  ].join('\n');
  await page.getByLabel('Spreadsheet file').setInputFiles({ name: 'browser-roles.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Preview spreadsheet' }).click();
  await expect(page.getByRole('cell', { name: 'Browser CSV Engineer' })).toBeVisible();
  await page.getByRole('button', { name: 'Start import' }).click();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('Browser CSV Engineer');
  await page.getByRole('button', { name: 'Confirm record reviewed' }).click();
  await expect(page.getByRole('button', { name: 'Review confirmed' })).toBeDisabled();
  await page.getByLabel('Record to review').selectOption('1');
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('Browser CSV Coordinator');
  await page.getByRole('button', { name: 'Confirm record reviewed' }).click();
  await expect(page.getByRole('button', { name: 'Review confirmed' })).toBeDisabled();
  await page.getByRole('button', { name: 'Continue to save and publish' }).click();
  await page.getByRole('button', { name: 'Bulk save reviewed drafts (2)' }).click();
  const results = page.locator('section[aria-label="Review and publish"]');
  await expect(results.getByRole('button', { name: 'Browser CSV Engineer', exact: true })).toBeVisible();
  await expect(results.getByRole('button', { name: 'Browser CSV Coordinator', exact: true })).toBeVisible();
  const id = new URL(page.url()).searchParams.get('session');
  const body = await (await page.request.get('/api/v1/admin/ai/imports/sessions/' + id)).json();
  expect(body.data).toMatchObject({ savedCount: 2, failedCount: 0 });
});

test('routes a hiring update through the article draft and editorial approval workflow', async ({ page }) => {
  await page.goto(base + '/hiring-update');
  await page.getByRole('button', { name: /Plain text/ }).click();
  await page.getByLabel('Source text').fill([
    'Title: Browser Hiring Update',
    'Category: hiring_news',
    'Content: Applications open for the engineering apprenticeship programme on Monday.',
  ].join('\n'));
  await page.getByRole('button', { name: 'Start import' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Browser Hiring Update');
  await page.getByLabel('Category', { exact: true }).selectOption('hiring_news');
  await page.getByRole('button', { name: 'Continue to save and publish' }).click();
  await page.getByRole('button', { name: 'Save hiring update as draft' }).click();
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await page.getByRole('button', { name: 'Approve article' }).click();
  await page.getByRole('button', { name: 'Publish article' }).click();
  await expect(page.getByRole('link', { name: 'Open public listing' })).toBeVisible();
});

test('turns pasted About copy into a reviewed public company profile', async ({ page }) => {
  await page.goto(base + '/company');
  await page.getByRole('button', { name: /Plain text/ }).click();
  await page.getByLabel('Source text').fill([
    'Name: Browser About Company',
    'Website: https://about-company.example.org',
    'Description: Browser About Company develops hiring software for local employers.',
  ].join('\n'));
  await page.getByRole('button', { name: 'Start import' }).click();
  await expect(page.getByLabel('Company name', { exact: true })).toHaveValue('Browser About Company');
  await page.getByRole('button', { name: 'Continue to save and publish' }).click();
  await page.getByRole('button', { name: 'Publish company', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm publication' }).click();
  const publicLink = page.getByRole('link', { name: 'View public company' });
  await expect(publicLink).toBeVisible();
  const profile = await page.request.get('/api/v1' + await publicLink.getAttribute('href'));
  expect(profile.ok()).toBe(true);
  expect((await profile.json()).data.name).toBe('Browser About Company');
});

for (const [device, width] of [['desktop', 1440], ['tablet', 768], ['mobile', 375]] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`fits the source chooser and intake on ${device} in ${theme} mode`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((savedTheme) => localStorage.setItem('jobsetu-theme', savedTheme), theme);
      await page.goto(base);
      const root = page.locator('html');
      if (theme === 'dark') await expect(root).toHaveClass(/\bdark\b/);
      else await expect(root).not.toHaveClass(/\bdark\b/);
      const card = page.getByRole('button', { name: /CSV to Jobs/ });
      await expect(card).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await card.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: 'Configure import' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }
}
