import { expect, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

function workbook() {
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const sheets = ['Engineering', 'Operations'];
  const headings = ['Position label', 'Company', 'Description', 'Job type', 'Work mode', 'Experience Level'];
  const record = (title: string, workMode: string) => [title, 'Orchid Evidence Labs',
    'Maintain operational reporting and review processes with the hiring team.', 'Full-time', workMode, 'Fresher'];
  const worksheet = (...records: string[][]) => `<worksheet xmlns="${ns}"><sheetData>${[
    ['December hiring'], headings, ...records,
  ].map((cells, index) => `<row r="${index + 1}">${cells.map((value, column) =>
    `<c r="${String.fromCharCode(65 + column)}${index + 1}" t="inlineStr"><is><t>${value}</t></is></c>`,
  ).join('')}</row>`).join('')}</sheetData></worksheet>`;
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>'),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>${sheets.map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(worksheet(record('Platform Engineer', 'Remote'))),
    'xl/worksheets/sheet2.xml': strToU8(worksheet(record('Operations Analyst', 'Remote'),
      record('Operations Coordinator', 'Unsupported'), record('', 'Remote'))),
  }));
}

test('maps unfamiliar Excel headings, validates rows and bulk saves reviewed drafts from the chosen worksheet', async ({ page }) => {
  await page.goto('/admin/login');
  await page.getByLabel('Email', { exact: true }).fill('import-browser@example.org');
  await page.getByLabel('Password', { exact: true }).fill('Browser-Only-Import-Test-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto('/admin/content/ai-importer/excel-to-jobs');
  await page.getByLabel('Spreadsheet file').setInputFiles({ name: 'jobs.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: workbook() });
  await page.getByRole('button', { name: 'Preview spreadsheet', exact: true }).click();
  await expect(page.getByText(/Header detected on row 2/)).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Platform Engineer' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Worksheet' }).selectOption({ label: 'Operations' });
  await expect(page.getByRole('cell', { name: 'Operations Analyst' })).toBeVisible();
  await page.getByRole('button', { name: 'Start import', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review extracted records' })).toBeVisible();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('Operations Analyst');
  await expect(page.getByText('Platform Engineer', { exact: true })).toHaveCount(0);
  await expect(page.getByText('1 row(s) in Operations had no usable job title. Source rows: 5.')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm record reviewed' }).click();
  await expect(page.getByRole('button', { name: 'Review confirmed' })).toBeDisabled();
  await page.getByLabel('Record to review').selectOption({ label: 'Operations Coordinator' });
  await expect(page.getByText('Missing required information · Work mode', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Work mode', { exact: true })).toHaveValue('');
  await page.getByLabel('Work mode', { exact: true }).selectOption('remote');
  await page.getByRole('button', { name: 'Confirm record reviewed' }).click();
  await expect(page.getByRole('button', { name: 'Review confirmed' })).toBeDisabled();
  await page.getByRole('button', { name: 'Continue to save and publish' }).click();
  await page.getByRole('button', { name: 'Bulk save reviewed drafts (2)' }).click();
  await expect(page.getByRole('button', { name: 'Bulk save reviewed drafts (0)' })).toBeDisabled();
  const id = new URL(page.url()).searchParams.get('session');
  const { data } = await (await page.request.get('/api/v1/admin/ai/imports/sessions/' + id)).json();
  expect(data).toMatchObject({ savedCount: 2, failedCount: 1, validationFailures: 1 });
  const saves = Object.values(data.saves) as { status: string; slug: string }[];
  expect(saves).toHaveLength(2);
  for (const save of saves) {
    expect(save.status).toBe('draft');
    const listing = await page.request.get('/api/v1/jobs/' + save.slug);
    expect(listing.status()).toBe(404);
  }
});
