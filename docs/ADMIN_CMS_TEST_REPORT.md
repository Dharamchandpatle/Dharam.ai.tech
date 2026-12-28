# Admin and CMS verification report

## Final regression audit — 28 December 2026

This section supersedes earlier release-gate claims below for the final audit. It records the current workspace, not a deployed system.

- `npm run verify` was attempted. TypeScript and ESLint passed, then default Vitest config loading failed before test startup because esbuild could not traverse outside the Windows sandbox. Both workspace test scripts now include `--configLoader runner`. A later full direct API run completed 35 test files with 638 passing and 29 skipped; `jobs.test.ts` failed its MongoDB setup hook under the full run. It passed separately with 26/26 tests. This is not a clean single-run full-suite pass.
- The web Vitest suite passed 12/12. Focused final SEO/import/link regressions passed 108/108 API tests across 3 files on isolated MongoDB 7.0.24.
- Playwright fixture run: 30/31 passed. The remaining review test asserted the fuzzy job search returned no jobs at all; it was corrected to assert the exact fixture title. The isolated review workflow rerun passed 2/2. Thus all 31 distinct fixture cases passed across the full run and targeted rerun. Fixtures used in-memory MongoDB and mocked AI.
- TypeScript and ESLint passed. API and web production builds passed after retrying outside the Windows workspace traversal restriction. Web build emitted the existing large-chunk warning and Rollup warnings for dependency `@__PURE__` comments.
- Route check passed: 109 routes and 321 internal links (112 distinct web paths). API-doc generation passed with 272 declarations across 225 paths and regenerated OpenAPI/Postman artifacts. `.env.example` and Postman environment contain no populated credentials.
- No production database, mail recipient, external provider, live Gemini call, or hosted site was used. Production worker configuration, sitemap counts and public rendering remain deployment checks.
- The tracker has no original report text for E19–E28 and K01–K07. Those IDs cannot be reproduced from repository evidence and are recorded as Not Reproducible (original observation unavailable).
- Staff 2FA is absent in the implemented authentication flow. The Admin security guide records it as unresolved instead of treating other session controls as a substitute.

## Earlier phase notes

Date: 3 December 2026. API tests run against an isolated MongoDB test database, never the operator's Atlas data.

## Completed so far

- TypeScript checks passed for shared, API and web workspaces after the audit and monitoring changes.
- ESLint passed after the audit and monitoring changes.
- Targeted API suites for admin console, auth and health initially passed 87/87 tests. A later health status assertion exposed that the test harness connects directly to MongoDB; the mode label was corrected to `externally-managed` when the application connection function has not run.
- `npm run api:docs` generated 243 route declarations across 198 paths.
- `npm run verify` passed: TypeScript, ESLint, all API and web tests, both production builds and route validation (288 links, 104 registered routes).
- Isolated Edge fixture suite passed 8/8 tests. Audit/health pages rendered at 1440, 768 and 390 pixels in light and dark modes, and navigation drawer/theme/filter behavior was checked. Import workbook preview and SEO page metadata fixture tests passed.
- After the request-structure guard and scheduler history change, 99/99 focused API tests passed across security HTTP, admin console, auth and health. TypeScript, ESLint, API/web builds, route checks and `git diff --check` passed separately.
- `npm audit` found three advisories initially. The critical `cross-spawn` issue was resolved. A high Zod 3 advisory and a low development `esbuild` advisory remain. The API input bound mitigates the identified Zod attack path but does not clear the package advisory.

## Pending final gate

Live Atlas, real provider mail, restore operations, full job/company/CMS browser CRUD flows and deployed browser cookies were not exercised by these isolated checks. Prior phase coverage is recorded in `ADMIN_CMS_IMPLEMENTATION_PLAN.md`. The Postman collection is a route inventory with template requests; destructive CRUD workflows require isolated data and filled request bodies.
