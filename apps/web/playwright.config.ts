import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests for the web app. They run against the dev servers; start them first (`npm run dev` at the repo root),
 * or let Playwright start them (reuseExistingServer keeps a running server in place).
 */
const WEB = process.env.WEB_URL ?? 'http://localhost:5173';
const API = process.env.API_URL ?? 'http://localhost:4000';

export default defineConfig({
  testDir: './e2e',
  testIgnore: ['**/ai-smart-import.spec.ts', '**/ai-company-import.spec.ts', '**/site-ui.spec.ts', '**/review-workflow.spec.ts'],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: WEB, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: 'npm run dev -w @jobsetu/api', url: `${API}/health/ready`, reuseExistingServer: true, timeout: 120_000, cwd: '../..' },
    { command: 'npm run dev', url: WEB, reuseExistingServer: true, timeout: 120_000 },
  ],
});
