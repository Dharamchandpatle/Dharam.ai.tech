import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/admin/login');
  await page.getByLabel('Email', { exact: true }).fill('import-browser@example.org');
  await page.getByLabel('Password', { exact: true }).fill('Browser-Only-Import-Test-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
});

test('reviews a submitted job and publishes it in a separate action', async ({ page }) => {
  await page.goto('/admin/review');
  await page.getByRole('button', { name: 'View submission Review Fixture Engineer', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'Submission review' });
  await expect(review.getByRole('link', { name: 'View application source' })).toHaveAttribute('href', 'https://hiring.example.org/review-fixture');
  await review.getByRole('button', { name: 'Start review' }).click();
  await expect(review.getByText('Submission is under review.', { exact: true })).toBeVisible();
  await review.getByRole('button', { name: 'Approve submission' }).click();
  await expect(review.getByText('Submission is approved.', { exact: true })).toBeVisible();
  const query = '/api/v1/jobs?q=' + encodeURIComponent('Review Fixture Engineer');
  const unpublishedMatches = (await (await page.request.get(query)).json()).data.filter((job: { title: string }) => job.title === 'Review Fixture Engineer');
  expect(unpublishedMatches).toHaveLength(0);
  await review.getByRole('button', { name: 'Publish approved job' }).click();
  await expect(review.getByText('Submission is published.', { exact: true })).toBeVisible();
  await review.getByText('Review history', { exact: true }).click();
  await expect(review.getByText(/· publish$/i)).toBeVisible();
  const publishedMatches = (await (await page.request.get(query)).json()).data.filter((job: { title: string }) => job.title === 'Review Fixture Engineer');
  expect(publishedMatches).toEqual([expect.objectContaining({ title: 'Review Fixture Engineer' })]);
});

test('assigns and resolves a company report in its own queue', async ({ page }) => {
  await page.goto('/admin/review?tab=company-reports');
  await expect(page.getByRole('tab', { name: 'Company reports' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('The contact information on the public profile needs checking.', { exact: false })).toBeVisible();
  const moderator = page.getByRole('combobox', { name: 'Moderator' });
  await expect(moderator.locator('option')).toHaveCount(2);
  await moderator.selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Assign', exact: true }).click();
  await page.getByLabel('Show', { exact: true }).selectOption('investigating');
  await expect(page.getByText(/^Assigned to /)).toBeVisible();
  await page.getByLabel('Resolution note').fill('Confirmed the correct contact with the company.');
  await page.getByRole('button', { name: 'Resolve', exact: true }).click();
  await page.getByLabel('Show', { exact: true }).selectOption('resolved');
  await expect(page.getByText('Resolution: Confirmed the correct contact with the company.', { exact: true })).toBeVisible();
});
