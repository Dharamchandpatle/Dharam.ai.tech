import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const requireReview = process.env.AI_IMPORT_TEST_REVIEW === 'true';
const apiPort = requireReview ? 5451 : 5450;
const webPort = requireReview ? 5491 : 5490;
const web = `http://127.0.0.1:${webPort}`;
const api = `http://127.0.0.1:${apiPort}`;
const cwd = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  testDir: './e2e',
  testMatch: ['ai-smart-import.spec.ts', 'ai-company-import.spec.ts', 'ai-image-import.spec.ts', 'ai-pdf-import.spec.ts', 'ai-spreadsheet-import.spec.ts', 'ai-universal-cms.spec.ts', 'site-ui.spec.ts', 'review-workflow.spec.ts', 'cms-navigation.spec.ts'],
  outputDir: process.env.PLAYWRIGHT_OUTPUT_DIR ?? (requireReview ? 'test-results/ai-import-review' : 'test-results/ai-import-direct'),
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 35_000 },
  reporter: 'list',
  use: { baseURL: web, channel: process.env.AI_IMPORT_BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined), trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'node --import tsx ../api/tests/ai-import-browser.ts',
      cwd,
      url: api + '/health/ready',
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        NODE_ENV: 'test', PORT: String(apiPort), MONGODB_URI: '', MONGODB_IN_MEMORY: 'true', MONGODB_AUTO_INDEX: 'true',
        MAIL_TRANSPORT: 'memory', LOG_LEVEL: 'error', BCRYPT_SALT_ROUNDS: '10', COOKIE_SECURE: 'false', COOKIE_DOMAIN: '',
        WEB_APP_URL: web, CORS_ORIGINS: web, PUBLIC_API_ORIGIN: web, RATE_LIMIT_MAX: '3000',
        AI_ENABLED: 'true', AI_JOB_IMPORT_ENABLED: 'true', AI_COMPANY_IMPORT_ENABLED: 'true', AI_SEO_GENERATION_ENABLED: 'true',
        AI_UNIVERSAL_IMPORT_ENABLED: 'true',
        AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-fixture', GEMINI_MODEL: 'browser-fixture', AI_MAX_RETRIES: '0',
        AI_MAX_INPUT_CHARS: '30000', AI_RATE_LIMIT_PER_MINUTE: '30', AI_DAILY_REQUEST_LIMIT: '100',
        REQUIRE_STAFF_JOB_REVIEW: String(requireReview),
      },
    },
    {
      command: `node ../../node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port ${webPort} --strictPort`,
      cwd,
      url: web,
      reuseExistingServer: false,
      timeout: 90_000,
      env: { VITE_DEV_API_PROXY: api, VITE_API_URL: '', PLAYWRIGHT_VITE_CACHE_DIR: 'node_modules/.vite-ai-import-' + webPort },
    },
  ],
});
