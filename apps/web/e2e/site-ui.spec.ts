import { expect, test, type Page } from '@playwright/test';

const loader = '.water-wave-loader';
const socialPath = '/admin/content/edit/social-media';
const cmsApi = '/api/v1/admin/cms/';

async function holdRequest(page: Page, path: string, method = 'GET') {
  let openGate: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => { openGate = resolve; });
  await page.route((url) => url.pathname === path, async (route) => {
    if (route.request().method() === method) await gate;
    await route.continue();
  });
  return () => openGate?.();
}

async function signIn(page: Page, observePending = false) {
  await page.goto('/admin/login');
  await page.getByLabel('Email', { exact: true }).fill('import-browser@example.org');
  await page.getByLabel('Password', { exact: true }).fill('Browser-Only-Import-Test-2026');
  const release = observePending ? await holdRequest(page, '/api/v1/auth/login', 'POST') : undefined;
  try {
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    if (observePending) await expect(page.locator('button[aria-busy=true]').locator(loader)).toHaveAttribute('data-size', '16');
  } finally { release?.(); }
  await expect(page).toHaveURL(/\/admin$/);
}

async function publishFromEditor(page: Page, observePending = false) {
  const release = observePending ? await holdRequest(page, cmsApi + 'social-media/draft', 'PUT') : undefined;
  const save = page.getByRole('button', { name: 'Save draft', exact: true });
  try {
    await save.click();
    if (observePending) await expect(save.locator(loader)).toHaveAttribute('data-size', '16');
  } finally { release?.(); }
  const review = page.getByRole('button', { name: 'Submit for review' });
  await expect(review).toBeEnabled();
  await review.click();
  await page.getByRole('button', { name: 'Approve draft' }).click();
  await page.getByRole('button', { name: 'Publish changes', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm publish changes' }).click();
  await expect(page.getByText(/Live since/)).toBeVisible();
}

test('publishes ordered social profiles with device and footer visibility at three widths', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('aside.social-panel')).toHaveCount(0);
  await signIn(page, true);
  await expect(page.getByText('Floating social links need configuration')).toBeVisible();
  await page.getByRole('link', { name: 'Open Social Media Settings' }).click();
  await expect(page).toHaveURL(new RegExp(socialPath + '$'));

  const x = page.locator('details').filter({ has: page.locator('summary', { hasText: /^X \(Twitter\)$/ }) });
  await x.locator('summary').click();
  await x.getByLabel('Enable platform', { exact: true }).check();
  await expect(x.getByText('Enter a valid HTTPS URL before publishing this enabled profile.')).toBeVisible();
  await x.getByLabel('Social media URL').fill('https://example.org/social-fixture-x');
  await x.getByLabel('Display order').fill('20');
  await x.getByLabel('Show on mobile', { exact: true }).uncheck();
  const linkedin = page.locator('details').filter({ has: page.locator('summary', { hasText: /^LinkedIn$/ }) });
  await linkedin.locator('summary').click();
  await linkedin.getByLabel('Social media URL').fill('https://example.org/social-fixture-linkedin');
  await linkedin.getByLabel('Enable platform', { exact: true }).check();
  await linkedin.getByLabel('Display order').fill('2');
  await linkedin.getByLabel('Show in footer', { exact: true }).uncheck();
  await publishFromEditor(page, true);
  await expect(page.getByText('Floating social links need configuration')).toHaveCount(0);

  const settings = await page.request.get('/api/v1/site-settings');
  expect(settings.headers()['cache-control']).toEqual('public, max-age=0, must-revalidate');
  expect((await settings.json()).data['cms.social-media'].links.map((link: { platform: string }) => link.platform)).toEqual(['linkedin', 'x']);
  await page.reload();
  await linkedin.locator('summary').click();
  await expect(linkedin.getByLabel('Social media URL')).toHaveValue('https://example.org/social-fixture-linkedin');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const sidebar = page.locator('aside.social-panel:visible');
    await expect(sidebar).toHaveCount(1);
    if (width >= 1024) {
      await expect(sidebar.getByRole('link')).toHaveCount(2);
      await expect(sidebar.getByRole('link').first()).toHaveAttribute('aria-label', 'LinkedIn');
      const icon = sidebar.getByRole('link', { name: 'X (Twitter)' });
      await icon.hover();
      await expect(icon.getByRole('tooltip')).toHaveCSS('opacity', '1');
      await expect(page.locator('footer').getByRole('link', { name: 'X (Twitter)' })).toBeVisible();
      await expect(page.locator('footer').getByRole('link', { name: 'LinkedIn' })).toHaveCount(0);
      await sidebar.getByRole('button', { name: 'Collapse social links' }).click();
      await expect(sidebar.getByRole('link')).toHaveCount(0);
    } else {
      await sidebar.getByRole('button', { name: 'Show social links' }).click();
      await expect(sidebar.getByRole('link')).toHaveCount(1);
      await expect(sidebar.getByRole('link', { name: 'LinkedIn' })).toBeVisible();
      await expect(sidebar.getByRole('link', { name: 'X (Twitter)' })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(sidebar.getByRole('link')).toHaveCount(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

test('renders the published light and dark logo beside the brand and recovers from a missing variant', async ({ page }) => {
  await signIn(page);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kv1sAAAAASUVORK5CYII=', 'base64');
  const paths: string[] = [];
  for (const name of ['test-logo-light.png', 'test-logo-dark.png']) {
    const response = await page.request.post('/api/v1/admin/media?name=' + name, { headers: { 'Content-Type': 'image/png' }, data: png });
    expect(response.ok()).toBe(true);
    paths.push((await response.json()).data.path);
  }
  await page.goto('/admin/content/edit/branding');
  await expect(page.getByText('Add the official DharamAiTech logo to display it beside the site name.')).toBeVisible();
  await page.getByLabel('Logo URL', { exact: true }).fill(paths[0]!);
  await page.getByLabel('Dark mode logo', { exact: true }).fill(paths[1]!);
  await publishFromEditor(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const brand = page.locator('header').getByRole('link', { name: 'DharamAiTech home', exact: true });
  const image = brand.locator('img:visible');
  await expect(image).toHaveAttribute('src', new RegExp(paths[0]! + '$'));
  await expect(image).toHaveCSS('width', '32px');
  await page.getByRole('button', { name: /Switch to dark/i }).click();
  await expect(image).toHaveAttribute('src', new RegExp(paths[1]! + '$'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
  await page.route((url) => url.pathname === paths[1], (route) => route.fulfill({ status: 404 }));
  await page.reload();
  await expect(image).toHaveAttribute('src', new RegExp(paths[0]! + '$'));
});

test('shows water waves only while startup, listings, search and admin extraction are pending', async ({ page }) => {
  const startup = await holdRequest(page, '/src/main.tsx');
  try {
    await page.goto('/', { waitUntil: 'commit' });
    const indicator = page.getByRole('status', { name: 'Loading DharamAiTech', exact: true });
    await expect(indicator).toHaveAttribute('data-size', '56');
    await expect(indicator).toHaveCSS('width', '56px');
    expect(await indicator.evaluate((node) => {
      const first = getComputedStyle(node, '::before');
      const second = getComputedStyle(node, '::after');
      return first.animationName !== 'none' && first.animationDuration !== second.animationDuration && first.opacity !== second.opacity;
    })).toBe(true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await indicator.evaluate((node) => getComputedStyle(node, '::before').animationName)).toBe('none');
  } finally { startup(); }
  await expect(page.getByRole('status', { name: 'Loading DharamAiTech', exact: true })).toHaveCount(0);
  await page.waitForLoadState('load');

  const route = await holdRequest(page, '/src/pages/jobs-page.tsx');
  const jobList = await holdRequest(page, '/api/v1/jobs');
  try {
    await page.goto('/jobs', { waitUntil: 'commit' });
    await expect(page.locator('main ' + loader + '[data-size="40"]')).toBeVisible();
    route();
    await expect(page.getByRole('status', { name: 'Loading jobs', exact: true }).locator(loader)).toBeVisible();
  } finally { route(); jobList(); }
  await expect(page.getByRole('status', { name: 'Loading jobs', exact: true })).toHaveCount(0);

  const companies = await holdRequest(page, '/api/v1/companies');
  try {
    await page.goto('/companies', { waitUntil: 'commit' });
    await expect(page.locator('#company-results').locator(loader)).toBeVisible();
  } finally { companies(); }
  await expect(page.locator('#company-results').locator(loader)).toHaveCount(0);

  const search = await holdRequest(page, '/api/v1/jobs');
  try {
    await page.getByRole('button', { name: /Search \(Control or Command K\)/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox').fill('Orchid');
    await expect(dialog.getByRole('status').filter({ hasText: 'Searching…' }).locator(loader)).toBeVisible();
  } finally { search(); }
  await expect(page.getByRole('dialog').getByRole('status').filter({ hasText: 'Searching…' })).toHaveCount(0);

  const dashboard = await holdRequest(page, '/api/v1/admin/analytics/overview');
  try {
    await signIn(page);
    await expect(page.getByRole('status', { name: 'Loading admin content', exact: true }).locator(loader)).toBeVisible();
  } finally { dashboard(); }
  await page.goto('/admin/jobs/ai-import');
  const extraction = await holdRequest(page, '/api/v1/admin/ai/jobs/extract', 'POST');
  try {
    await page.getByRole('textbox', { name: 'Hiring information' }).fill('Title: Loader Verification Job');
    await page.getByRole('button', { name: 'Extract with AI', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Extracting…' }).locator(loader)).toHaveAttribute('data-size', '16');
  } finally { extraction(); }
  await expect(page.getByRole('textbox', { name: 'Job title', exact: true })).toHaveValue('Loader Verification Job');
});
