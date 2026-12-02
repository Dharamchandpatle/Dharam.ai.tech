import { expect, test } from '@playwright/test';

test.describe('job filters (desktop)', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('ticking an opportunity filter writes it to the URL and clears with "Clear all"', async ({ page }) => {
    await page.goto('/jobs', { waitUntil: 'load' });
    await expect(page.getByText(/^\d+ open jobs?$/).first()).toBeVisible({ timeout: 30_000 });
    const fresher = page.locator('#opp-fresher');
    await fresher.click();
    await expect(fresher).toBeChecked();
    await expect(page).toHaveURL(/experienceLevel=fresher/);
    await page.getByRole('button', { name: /Clear all \d+ filters/ }).click();
    await expect(page).not.toHaveURL(/experienceLevel=/);
    await expect(fresher).not.toBeChecked();
  });
});

test.describe('job filters (mobile sheet)', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('the filter sheet opens with a results button and a clear action', async ({ page }) => {
    await page.goto('/jobs', { waitUntil: 'load' });
    await expect(page.getByText(/^\d+ open jobs?$/).first()).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: /^Filters/ }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', { name: 'Clear all' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /^Show \d+ results$/ })).toBeVisible();
  });
});
