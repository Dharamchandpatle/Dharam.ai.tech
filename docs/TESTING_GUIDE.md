# Testing guide

What is tested, how to run it, and what each suite proves. Results from the last recorded run are in `docs/QA_REPORT.md`. Re-run the suites after any change; a document is not evidence.

---

## 1. Commands

| Command | What it runs | Needs |
|---|---|---|
| `npm test` | API and web test suites | Nothing external. The API starts its own in-memory MongoDB |
| `npm test -w @jobsetu/api` | API suites only (vitest) | Nothing external |
| `npm test -w @jobsetu/api -- tests/auth.test.ts` | One API file | Same |
| `npm test -w @jobsetu/web` | Web unit tests (pure logic) | Nothing external |
| `npm run typecheck` | TypeScript for every workspace | Nothing external |
| `npm run lint` | ESLint | Nothing external |
| `npm run verify` | typecheck, lint, tests, build, route-link check | Nothing external |
| `npm run routes:check` | Internal links point at registered routes | Nothing external |
| `npm run health` | Smoke check of a running API and web app | Both running (`npm run dev`) |

The first API run downloads a MongoDB binary for `mongodb-memory-server` into a local cache. That download needs internet access; later runs do not.

---

## 2. Suites

### 2.1 API (`apps/api/tests`)

| File | Covers |
|---|---|
| `auth.test.ts` | Sign-up, verification, sign-in, lockout, generic errors, suspension, password reset and change, cookies, Bearer access |
| `sessions.test.ts` | Refresh rotation, reuse detection, forged and missing tokens, device list and sign-out of other devices |
| `google-oauth.test.ts` | Google sign-in flow, state and PKCE checks, open-redirect refusal |
| `security-http.test.ts` | Security headers, CORS, CSRF origin, NoSQL injection, body size, mass assignment, suspended-account tokens |
| `outbound-url.test.ts` | Private and internal address detection, DNS-rebinding refusal, application-link redirect handling |
| `rate-limit.test.ts` | 429 response shape and headers |
| `discovery.test.ts` | Public listing filters, pagination, date boundaries, salary filters, expiry |
| `jobs.test.ts`, `job-detail-company.test.ts`, `job-report.test.ts` | Job detail, similar and related jobs, reporting |
| `workspace.test.ts` | Saved jobs, job alerts, applications, notifications, recently viewed |
| `notifications-engine.test.ts`, `email-logs.test.ts` | Alert matching, digests, delivery records, unsubscribe |
| `employer-portal.test.ts` | Employer registration, company roles, cross-company isolation, invitations, listing lifecycle, submissions |
| `admin-console.test.ts` | Staff permissions by role, job lifecycle transitions, bulk actions, audit entries, staff and role management, CSV formula safety |
| `admin-catalog.test.ts` | Categories, skills and locations: validation, in-use protection |
| `import-normalize.test.ts`, `import-pipeline.test.ts`, `import-admin.test.ts` | Feed normalisation, duplicates, staging, retries and back-off, scheduled publishing |
| `articles.test.ts`, `seo.test.ts` | Article CMS, scheduling, sitemaps, robots, redirects, landing pages, admin SEO overview |
| `bootstrap.test.ts` | Production bootstrap: no demo content, idempotence, no silent second super admin, password rotation only on request |
| `health.test.ts` | Liveness and readiness, database reachability |
| `models.test.ts`, `utils.test.ts` | Schema rules, soft delete, utility functions |

Each file creates its own database, so files can run in parallel without affecting each other. Mail is captured in memory during tests (`tests/helpers.ts`). Rate limiting is disabled under `NODE_ENV=test` except where a test builds its own limiter.

### 2.2 Web (`apps/web/src`)

| File | Covers |
|---|---|
| `lib/structured-data.test.ts` | JobPosting and other JSON-LD: only confirmed fields, salary only when disclosed, deadline only when stated; meta-description helper |

The web app has no component or browser tests yet. The gap is listed in §4.

---

## 3. What a passing run means

- **API suites** check behaviour through HTTP against the real Express app and a real MongoDB (in-memory). They do not check the deployed services, the Atlas network rules, or the Vercel and Render configuration.
- **Negative tests** are included on purpose: cross-company access, foreign origins, injection payloads, suspended accounts, job-seeker access to staff routes. A feature with only happy-path tests is not considered covered.
- **Production guards** (`config/env.ts`) are tested by running the production build with an empty environment; the process must exit non-zero with the list of problems. This is not part of `npm test`; run it as in `docs/DEPLOYMENT_GUIDE.md` before a release.

---

## 4. Not covered yet

- **End-to-end browser tests** (Playwright or similar) for registration, sign-in, search, job detail, bookmarks, employer submission and the admin console. No browser harness exists in the repository.
- **Visual and responsive checks** at mobile, tablet and desktop widths.
- **Accessibility audits** (keyboard flow, contrast, screen reader) with automated tools and manual review.
- **Load and performance tests**, and query plan checks against realistic data volumes.
- **Backup restore drill** against a copy of production data.
- **Email delivery** through Resend. Tests capture mail in memory; a real send needs a verified domain and is checked manually (`docs/DEPLOYMENT_GUIDE.md` §10).

When you add one of these, document the command here and the result in `docs/QA_REPORT.md`.

---

## 5. Writing a new test

- Put API tests in `apps/api/tests/<area>.test.ts`. Start from an existing file: copy its `beforeAll` setup (`seedDatabase`, `syncRbac`) and use `signUp` or `staffLogin` helpers.
- Test the permission boundary as well as the success path. For each protected route, one test should show the refused role.
- Use `vi.fn` to stub outbound calls (fetch, mail, DNS). Do not call external services from a test.
- Web unit tests go in `apps/web/src/**/*.test.ts` and must not need a browser.

---

## 6. Troubleshooting a failing test

- **Timeout in a `beforeAll` hook**: the first MongoDB start can exceed the default hook timeout on slow machines. Re-run; if it persists, check disk space and that antivirus is not blocking the cached binary.
- **`signUp failed`**: the registration rate limit is per IP and is disabled in tests; check that `NODE_ENV=test` is set (the `setup.ts` file sets it).
- **Import tests fail with "could not be resolved"**: a feed test is calling the real DNS resolver. Inject `publicResolve` as the other import tests do.
