import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/admin/login');
  await page.getByLabel('Email', { exact: true }).fill('import-browser@example.org');
  await page.getByLabel('Password', { exact: true }).fill('Browser-Only-Import-Test-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto('/admin/content/ai-importer/pdf-to-job');
});

test('previews original PDF pages, selects one position, saves its notification fields and publishes the approved draft', async ({ page }) => {
  await page.getByLabel('Recruitment PDF', { exact: true }).setInputFiles(fileURLToPath(
    new URL('../../api/tests/fixtures/pdf/recruitment-notice.pdf', import.meta.url),
  ));
  await expect(page.getByText('Page 1 of 3', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Page 2 of 3', { exact: true })).toBeVisible();
  await page.getByLabel('Start page', { exact: true }).fill('2');
  await page.getByLabel('End page', { exact: true }).fill('3');
  const upload = page.waitForResponse((response) => response.url().includes('/sessions/pdf?') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Start import' }).click();
  const intake = await upload;
  expect(intake.status()).toBe(202);
  expect((await intake.json()).data.pdf).toEqual({ pages: 3, range: { start: 2, end: 3 } });
  await expect(page.getByText('2 extracted · 0 confirmed reviewed')).toBeVisible();
  await page.getByLabel('Record to review').selectOption({ label: 'Survey Technician' });
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('Survey Technician');
  await page.getByText('Published vacancies (1 rows)', { exact: true }).click();
  await expect(page.getByRole('cell', { name: '7', exact: true })).toBeVisible();
  await page.getByText('Additional source details (1)', { exact: true }).click();
  await page.getByRole('button', { name: 'Page 3', exact: true }).click();
  await expect(page.getByText('Page 3 of 3', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Application deadline (IST)', { exact: true })).toHaveValue('');
  await page.getByRole('combobox', { name: 'Job type', exact: true }).selectOption('full_time');
  await page.getByRole('combobox', { name: 'Work mode', exact: true }).selectOption('onsite');
  await page.getByRole('combobox', { name: 'Experience', exact: true }).selectOption('entry');
  await page.getByRole('combobox', { name: 'Sector', exact: true }).selectOption('government');
  await page.getByLabel('Application email', { exact: true }).fill('applications@atlas.example.org');
  await page.getByText('Eligibility, compensation and SEO', { exact: true }).click();
  await expect(page.getByLabel('Notification number', { exact: true })).toHaveValue('AEB/2031/04');
  await page.getByLabel('Notification vacancies for this post', { exact: true }).fill('7');
  await page.getByRole('button', { name: 'Preview job' }).click();
  const preview = page.getByRole('dialog', { name: 'Job preview' });
  await expect(preview.getByRole('heading', { name: 'Survey Technician' })).toBeVisible();
  await preview.getByRole('button', { name: 'Back to editing' }).click();
  await page.getByRole('button', { name: 'Continue to save and publish' }).click();
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByRole('heading', { name: 'Draft saved', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish now', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page.getByRole('heading', { name: 'Job submitted for review' })).toBeVisible();
  await page.getByRole('button', { name: 'Approve job' }).click();
  await page.getByRole('button', { name: 'Publish now', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Job published', exact: true })).toBeVisible();
  const path = await page.getByRole('link', { name: 'View published job' }).getAttribute('href');
  const published = await page.request.get('/api/v1' + path);
  expect((await published.json()).data.government).toMatchObject({ advertisementNumber: 'AEB/2031/04', totalVacancies: 7 });
  const omitted = await page.request.get('/api/v1/admin/jobs?q=Records%20Analyst');
  expect((await omitted.json()).data).toEqual([]);
});

test('extracts structured fields and page evidence from a scan-only PDF', async ({ page }) => {
  await page.getByLabel('Recruitment PDF', { exact: true }).setInputFiles(fileURLToPath(
    new URL('../../api/tests/fixtures/pdf/scanned-vacancy-table.pdf', import.meta.url),
  ));
  await expect(page.getByText('Page 1 of 1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start import' }).click();
  await expect(page.getByText('2 extracted · 0 confirmed reviewed')).toBeVisible();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Application deadline (IST)', { exact: true })).toHaveValue('');
  const id = new URL(page.url()).searchParams.get('session');
  const { data } = await (await page.request.get('/api/v1/admin/ai/imports/sessions/' + id)).json();
  expect(data.pdf).toEqual({ pages: 1, range: { start: 1, end: 1 } });
  expect(data.items[0]).toMatchObject({
    fields: { referenceNumber: 'AE-01', companyName: 'Atlas Engineering Board', governmentAdvertisementNumber: 'AEB/2031/04' },
    unresolved: { title: null },
    evidence: expect.arrayContaining([expect.objectContaining({ field: 'referenceNumber', page: 1, verification: 'model_transcription' })]),
  });
  expect(data.items[1].fields.referenceNumber).toBe('AE-02');
  await page.getByText('Vacancies and qualifications (2 rows)', { exact: true }).click();
  await expect(page.getByRole('cell', { name: '7', exact: true })).toBeVisible();
});
