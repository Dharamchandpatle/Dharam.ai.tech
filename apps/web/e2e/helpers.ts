import type { Page } from '@playwright/test';

/** Problems that make a page unusable: uncaught errors and failed React renders. Warnings from third parties are ignored. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // The API answers 404 for an unknown slug or 401 for signed-out staff pages; both are expected responses.
    if (/Failed to load resource: the server responded with a status of (401|404)/.test(text)) return;
    errors.push(`console: ${text}`);
  });
  return errors;
}

/** Pixels the document is wider than the viewport. Anything above zero is horizontal scrolling. */
export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
}
