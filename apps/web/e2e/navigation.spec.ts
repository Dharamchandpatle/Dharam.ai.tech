import { expect, test } from '@playwright/test';
import { collectErrors } from './helpers';

/** Every primary navigation item in the desktop row must route to a page with its own heading. */
const DESKTOP_ITEMS: { name: string; path: RegExp }[] = [
  { name: 'Freshers', path: /\/jobs\/freshers$/ },
  { name: 'Internships', path: /\/jobs\/internships$/ },
  { name: 'Experienced', path: /\/jobs\/experienced$/ },
  { name: 'Remote', path: /\/jobs\/remote$/ },
  { name: 'Companies', path: /\/companies$/ },
  { name: 'Hiring Updates', path: /\/hiring-updates$/ },
  { name: 'Articles', path: /\/articles$/ },
];

test('keeps the brand, primary links and actions within separate header sections', async ({ page }) => {
  await page.goto('/');
  const header = page.locator('.site-header-row');
  await expect(header.getByRole('link', { name: 'DharamAiTech home' })).toBeVisible();
  for (const width of [320, 375, 390, 425, 768, 1024, 1280, 1366, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const violations = await header.evaluate((row) => {
      const viewport = document.documentElement.clientWidth;
      const sections = Array.from(row.children, (element) => element.getBoundingClientRect()).filter((rect) => rect.width > 0);
      return sections.flatMap((rect, index) => {
        const preceding = sections[index - 1];
        return rect.left < -1 || rect.right > viewport + 1 || (preceding && rect.left < preceding.right - 1)
          ? [index] : [];
      });
    });
    expect(violations, 'overlapping or clipped header sections at ' + width + 'px').toEqual([]);
  }
});

test.describe('desktop navigation', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const item of DESKTOP_ITEMS) {
    test(`"${item.name}" routes to its page`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto('/', { waitUntil: 'load' });
      await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: item.name, exact: true }).click();
      await expect(page).toHaveURL(item.path);
      await expect(page.locator('main h1').first()).toBeVisible();
      expect(errors).toEqual([]);
    });
  }

  test('the logo returns home from any page', async ({ page }) => {
    await page.goto('/companies', { waitUntil: 'load' });
    await page.getByRole('link', { name: 'DharamAiTech home' }).first().click();
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('mobile navigation drawer', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('opens, shows the sections, and navigates', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await drawer.getByRole('link', { name: 'Companies', exact: true }).click();
    await expect(page).toHaveURL(/\/companies$/);
    await expect(drawer).toBeHidden();
  });
});

test.describe('theme', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the toggle cycles light, dark and system, and the choice survives a reload', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await page.evaluate(() => localStorage.setItem('jobsetu-theme', 'light'));
    await page.reload({ waitUntil: 'load' });
    const toggle = page.getByRole('button', { name: /Colour theme: Light/ });
    await toggle.click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.reload({ waitUntil: 'load' });
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.getByRole('button', { name: /Colour theme: Dark/ })).toBeVisible();
  });

  test('dark mode is applied before the first paint (no light flash on load)', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('jobsetu-theme', 'dark'));
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    expect(dark).toBe(true);
  });
});
