import { expect, test, type Page } from '@playwright/test';

const companyName = 'Marigold Systems Workshop';
const description = 'Marigold Systems Workshop builds monitoring tools for industrial equipment.';
const newSource = [
  'Company: ' + companyName, 'Description: ' + description, 'Industry: Software', 'Headquarters: Pune, India',
  'Company size: 51–200 employees', 'Founded: 2016', 'Website: https://marigold.example.org/',
  'Careers: https://marigold.example.org/careers', 'LinkedIn: https://www.linkedin.com/company/marigold-systems',
  'Company type: Privately held', 'Office: Chennai, India', 'Products: Equipment monitoring',
].join('\n');
const newDescription = 'Updated profile reviewed against an official company notice.';
const duplicateSource = ['Company: Juniper Reference Studio', 'Description: ' + newDescription,
  'Website: https://juniper.example.org/about', 'Industry: Design'].join('\n');

async function extract(page: Page, source: string) {
  await page.getByRole('textbox', { name: 'Company information', exact: true }).fill(source);
  await page.getByRole('button', { name: 'Extract company with AI' }).click();
  await expect(page.getByRole('heading', { name: 'Company extraction results' })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/admin/login');
  await page.getByLabel('Email', { exact: true }).fill('import-browser@example.org');
  await page.getByLabel('Password', { exact: true }).fill('Browser-Only-Import-Test-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
});

test('Company Import creates, previews, uploads a logo and links a new company to a job', async ({ page }) => {
  await page.getByRole('button', { name: 'Company management', exact: true }).first().click();
  await page.getByRole('link', { name: 'AI Company Import', exact: true }).first().click();
  await expect(page).toHaveURL(/\/admin\/companies\/ai-import$/);
  await page.getByLabel('Include SEO suggestions').check();
  await extract(page, newSource);
  await expect(page.getByLabel('Company name', { exact: true })).toHaveValue(companyName);
  await expect(page.getByLabel('Company size', { exact: true })).toHaveValue('51-200');
  await expect(page.getByLabel('Founded year')).toHaveValue('2016');
  await expect(page.getByLabel('SEO title')).toHaveValue(/Marigold/);
  await expect(page.getByLabel('Verified identity')).not.toBeChecked();
  await page.getByText('Source evidence and review-only facts', { exact: true }).click();
  await expect(page.getByText('Products And Services', { exact: false })).toBeVisible();
  const unpublished = await page.request.get('/api/v1/companies/marigold-systems-workshop');
  expect(unpublished.status()).toBe(404);

  await page.getByRole('button', { name: 'Choose from Media Library', exact: true }).first().click();
  await page.getByLabel('Company logo image').setInputFiles({ name: 'fixture-logo.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kv1sAAAAASUVORK5CYII=', 'base64') });
  let releaseUpload: (() => void) | undefined;
  const uploadGate = new Promise<void>((resolve) => { releaseUpload = resolve; });
  await page.route((url) => url.pathname === '/api/v1/admin/media', async (route) => {
    if (route.request().method() === 'POST') await uploadGate;
    await route.continue();
  });
  try {
    await page.getByRole('button', { name: 'Upload and select logo' }).click();
    await expect(page.getByRole('button', { name: 'Save and publish company' })).toBeDisabled();
  } finally {
    releaseUpload?.();
  }
  await expect(page.getByLabel('Logo URL', { exact: true })).toHaveValue(/^\/api\/v1\/media\/[a-f0-9]{24}$/);

  await page.getByRole('button', { name: 'Preview company' }).click();
  const preview = page.getByRole('dialog', { name: 'Company preview' });
  await expect(preview.getByRole('heading', { name: companyName })).toBeVisible();
  await preview.getByRole('button', { name: 'Back to editing' }).click();
  await page.getByRole('button', { name: 'Save and publish company' }).click();
  await expect(page.getByRole('heading', { name: 'Company saved', exact: true })).toBeVisible();
  const publicHref = await page.getByRole('link', { name: 'View public company' }).getAttribute('href');
  const publicPage = await page.context().newPage();
  await publicPage.goto(publicHref!);
  await expect(publicPage.getByRole('heading', { level: 1, name: /^Marigold Systems Workshop/ })).toBeVisible();
  await expect(publicPage.getByText(description, { exact: true })).toBeVisible();
  const company = (await (await page.request.get('/api/v1' + publicHref)).json()).data;
  expect(company).toMatchObject({ name: companyName, isVerified: false, foundedYear: 2016 });
  expect((await page.request.get(company.logoUrl)).ok()).toBe(true);
  await publicPage.close();

  await page.getByRole('link', { name: 'Use in Job Importer' }).click();
  await expect(page).toHaveURL(/\/admin\/jobs\/ai-import\?companyId=/);
  await expect(page.getByRole('list', { name: 'Selected source company (optional)', exact: true })).toContainText(companyName);
  await expect(page.getByRole('list', { name: 'Selected company', exact: true })).toContainText(companyName);
  await page.getByRole('textbox', { name: 'Hiring information', exact: true }).fill([
    'Title: Marigold Field Systems Engineer', 'Description: Build and maintain industrial monitoring deployments for enterprise customers.',
    'Type: Full-time', 'Work mode: Remote', 'Experience: 2 to 4 years',
  ].join('\n'));
  await page.getByRole('button', { name: 'Extract with AI', exact: true }).click();
  await expect(page.getByLabel('Job title', { exact: true })).toHaveValue('Marigold Field Systems Engineer');
  await page.getByRole('button', { name: 'Save as draft', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Draft saved', exact: true })).toBeVisible();
  const jobs = (await (await page.request.get('/api/v1/admin/jobs?q=Marigold%20Field%20Systems%20Engineer')).json()).data;
  expect(jobs).toEqual([expect.objectContaining({ title: 'Marigold Field Systems Engineer', companyName })]);
});

test('Company Import selects a duplicate and changes only approved or blank fields', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/companies/ai-import');
  await page.getByRole('button', { name: /^Theme: light\./ }).click();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await extract(page, duplicateSource);
  await page.getByRole('button', { name: 'Review existing Juniper Reference Studio Ltd', exact: true }).click();
  await expect(page.getByLabel('Company name', { exact: true })).toHaveValue('Juniper Reference Studio Ltd');
  await expect(page.getByLabel('Description', { exact: true })).toHaveValue('Original reviewed company information.');
  await expect(page.getByLabel('Industry', { exact: true })).toHaveValue('Design');
  await expect(page.getByRole('heading', { name: 'Review existing values' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: 'Use suggested Description', exact: true }).click();
  await page.getByRole('button', { name: 'Save company', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Company saved', exact: true })).toBeVisible();
  const response = await page.request.get('/api/v1/companies/juniper-reference-studio');
  expect((await response.json()).data).toMatchObject({ name: 'Juniper Reference Studio Ltd', description: newDescription,
    website: 'https://juniper.example.org', isVerified: true, industry: 'Design' });
});

test('uploads a company cover, replaces it and clears it on the public profile', async ({ page }) => {
  const name = 'Cover Workflow Studio';
  await page.goto('/admin/companies/new');
  await page.getByLabel('Company name', { exact: true }).fill(name);
  await page.getByLabel('Logo URL', { exact: true }).fill('https://example.org/cover-workflow-logo.png');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kv1sAAAAASUVORK5CYII=', 'base64');
  async function upload(filename: string) {
    await page.getByRole('button', { name: 'Choose from Media Library', exact: true }).last().click();
    await page.getByLabel('cover image', { exact: true }).setInputFiles({ name: filename, mimeType: 'image/png', buffer: png });
    const response = page.waitForResponse((res) => new URL(res.url()).pathname === '/api/v1/admin/media' && res.request().method() === 'POST');
    await page.getByRole('button', { name: 'Upload and select cover image' }).click();
    const uploaded = await response;
    expect(uploaded.status()).toBe(201);
    const { data } = await uploaded.json();
    await expect(page.getByLabel('Cover image URL')).toHaveValue(data.path);
    return data.path as string;
  }
  const first = await upload('first-company-cover.png');
  await page.getByRole('button', { name: 'Save company', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/companies$/);
  const profile = await page.context().newPage();
  await profile.setViewportSize({ width: 390, height: 844 });
  await profile.goto('/companies/cover-workflow-studio');
  const image = (path: string) => profile.locator('img[src$="' + path + '"]');
  await expect(image(first)).toBeVisible();
  await expect.poll(() => image(first).evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  const result = await page.request.get('/api/v1/admin/companies?q=' + encodeURIComponent(name));
  const { data: [company] } = await result.json();
  await page.goto('/admin/companies/' + company.id);
  const second = await upload('second-company-cover.png');
  await page.getByRole('button', { name: 'Save company', exact: true }).click();
  await expect(page.getByText('Company changes saved.', { exact: true })).toBeVisible();
  await profile.reload();
  await expect(image(second)).toBeVisible();
  await expect(image(first)).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove cover image' }).click();
  await page.getByRole('button', { name: 'Save company', exact: true }).click();
  await expect.poll(async () => (await (await page.request.get('/api/v1/companies/cover-workflow-studio')).json()).data.coverUrl).toBeNull();
  await profile.reload();
  await expect(profile.getByRole('heading', { name, exact: false })).toBeVisible();
  await expect(image(second)).toHaveCount(0);
  const publicData = (await (await page.request.get('/api/v1/companies/cover-workflow-studio')).json()).data;
  expect(publicData.logoUrl).toBe('https://example.org/cover-workflow-logo.png');
  await profile.close();
});

test('Company Import offers AI Auto-Fill on create and edit forms', async ({ page }) => {
  await page.goto('/admin/companies/new');
  await page.getByRole('button', { name: 'AI Auto-Fill', exact: true }).click();
  await extract(page, 'Company: Inline Company Draft');
  await expect(page.getByLabel('Company name', { exact: true })).toHaveValue('Inline Company Draft');
  const rows = (await (await page.request.get('/api/v1/admin/companies?q=Juniper')).json()).data;
  await page.goto('/admin/companies/' + rows[0].id);
  await page.getByRole('button', { name: 'AI Auto-Fill', exact: true }).click();
  await extract(page, duplicateSource);
  await expect(page.getByRole('button', { name: 'Use suggested Website', exact: true })).toBeVisible();
  await expect(page.getByLabel('Website', { exact: true })).toHaveValue('https://juniper.example.org');
});
