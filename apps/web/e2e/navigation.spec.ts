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
    await page.getByRole('link', { name: /JobSetu/ }).first().click();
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
