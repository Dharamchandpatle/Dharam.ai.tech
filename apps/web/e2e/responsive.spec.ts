import { expect, test } from '@playwright/test';
import { collectErrors, horizontalOverflow } from './helpers';

const WIDTHS = [320, 360, 375, 390, 430, 768, 1024, 1280, 1440, 1920];
const ROUTES = ['/', '/jobs', '/jobs/freshers', '/jobs/internships', '/jobs/remote', '/jobs/government', '/companies', '/articles', '/hiring-updates', '/login', '/register', '/forgot-password', '/faq', '/about', '/contact'];

for (const width of WIDTHS) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: width < 768 ? 800 : 900 } });

    for (const route of ROUTES) {
      test(`${route} has no horizontal scroll and no page errors`, async ({ page }) => {
        const errors = collectErrors(page);
        await page.goto(route, { waitUntil: 'load' });
        await expect(page.locator('main, #root').first()).toBeVisible();
        const overflow = await horizontalOverflow(page);
        expect(overflow, `horizontal overflow at ${width}px on ${route}`).toBe(0);
        expect(errors, `errors on ${route}`).toEqual([]);
      });
    }
  });
}
