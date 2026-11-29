# QA, security and performance report

Scope: the JobSetu monorepo (`apps/api`, `apps/web`, `packages/shared`) as it stands after this pass. Every result below comes from a command run in this session, with the date and the exact counts. Anything not run is listed under **Not verified**. This report does not claim the application is production-ready. It records what was checked and what remains.

Run date: 2026-11-29 (local machine, Windows 11, Node per `.nvmrc`).

---

## 1. Results of test execution

| Suite | Command | Result |
|---|---|---|
| API unit and integration | `npm test -w @jobsetu/api` (vitest 4.1.12) | **24 files, 515 tests: all passed. 0 failed, 0 skipped.** |
| API before this pass (vitest 3.2.7) | same, earlier run | 21 files, 458 passed (one earlier run timed out in `admin-console` on a MongoDB start-up hook; it passed in the later run) |
| Web unit (pure logic) | `npm test -w @jobsetu/web` | **1 file, 9 tests: all passed** (new in this pass) |
| TypeScript, all workspaces | `npm run typecheck` | **No errors** |
| Web production build | `vite build` | **Succeeds** (output to scratchpad, not the tracked `dist`) |
| ESLint, whole repo | `npm run lint` | **0 errors.** One warning was found (stale directive in `apps/web/src/lib/analytics.ts`); removed, and the file re-lints clean. The full repo was not re-linted after that single edit. |
| Route link check | `node scripts/check-routes.mjs` | **67 routes registered, 142 internal links checked, all resolve** (re-run after the security edits) |
| Dependency audit | `npm audit` | Started with **2 critical, 1 high**; now **1 high** (see §4). |

### New tests added in this pass

| File | Tests | What it proves |
|---|---|---|
| `apps/api/tests/outbound-url.test.ts` | 44 | IP classification (private, loopback, link-local, metadata address, CGNAT, IPv4-mapped IPv6, multicast, documentation ranges); URL syntax refusal (http, credentials, localhost, internal names, IP literals); DNS-rebinding refusal (public name resolving to a private address, mixed answers, no answers, resolver failure); the application-link checker never requests an internal redirect target, follows only public hops, stops redirect loops, and records network failures without throwing. |
| `apps/api/tests/rate-limit.test.ts` | 3 | Limiter returns 429 in the standard error shape once the limit is spent; sends draft-7 headers; does not send legacy headers. |
| `apps/api/tests/security-http.test.ts` | 10 | Security headers (no `X-Powered-By`, `nosniff`, CSP `default-src 'none'`); CORS answers only the configured origin, with credentials; unsafe requests from a foreign origin are refused; operator-object NoSQL injection refused in the login body and in a query string; 150 KB body refused with 413; mass assignment of role, status, verification and `_id` at sign-up and profile update ignored; **a suspended account's existing access token is refused on the next request**. |
| `apps/web/src/lib/structured-data.test.ts` | 9 | JobPosting uses only confirmed fields; no salary unless disclosed; `validThrough` only with a stated deadline; remote mapping; apprenticeship mapping; meta-description snippet cuts at a word boundary and never exceeds its limit. |

### Existing coverage relied on (not re-written)

The existing suites already cover these, and they passed in this pass:

- Authentication: registration, lockout after repeated failures, generic error for wrong password and unknown email, refresh rotation with reuse detection, forged or missing refresh tokens, logout and logout-all, password reset (single-use, sessions revoked), change password, identical forgot-password responses, Google sign-in and open-redirect refusal (`auth.test.ts`, `sessions.test.ts`, `google-oauth.test.ts`).
- Employer isolation: cross-company 404s, company-scoped roles, invitations, verification, submission lifecycle (`employer-portal.test.ts`, 42 tests).
- Admin RBAC: job-seeker and anonymous refusal on every admin route, staff suspension effective on the next request, role-matrix lock rules, analyst restrictions, audited changes (`admin-console.test.ts`, 45 tests).
- Jobs, filters, pagination, date boundaries, expiry and status transitions (`discovery.test.ts` 45, `jobs.test.ts` 18, `job-detail-company.test.ts` 30).
- Workspace: saved jobs, alerts, applications (`workspace.test.ts` 28, `notifications-engine.test.ts` 27).
- Import pipeline, normalisation, duplicates, CSV formula neutralisation (`import-*.test.ts`).
- SEO, sitemaps, redirects, landing pages, articles (`seo.test.ts` 28, `articles.test.ts` 16).

These were **not** re-audited for completeness against every requirement in the brief.

---

## 2. Security findings

Status: **Fixed** = changed and covered by a test that passes. **Fixed, untested** = changed, verified by reading only. **Open** = not changed, with the reason.

| # | Finding | Severity | Status | Evidence |
|---|---|---|---|---|
| S1 | **SSRF through the application-link checker.** `defaultCheckLink` followed redirects to any host, so an employer-supplied link could make the server request internal addresses such as the cloud metadata endpoint. | High | **Fixed** | Redirects are now followed by hand, each hop is checked by syntax and by DNS answer, at most 3 hops. Test: "never requests a redirect target that is an internal address". |
| S2 | **DNS rebinding / internal names in feed URLs.** Feed URLs were checked only as text, so a public-looking name resolving to a private address was accepted. | High | **Fixed** | `assertResolvesPublic` runs on the initial URL and each redirect. Test: "refuses a public-looking name that resolves to an internal address". |
| S3 | **Suspended job seekers and employers keep access until their access token expires (up to 15 minutes).** Only staff were re-checked against the database. | Medium | **Fixed** | `requireAuth` now loads the account status for `User` and `Employer` on each protected request. Test: "an access token issued before suspension stops working on the next request". Cost: one indexed lookup per protected request. |
| S4 | **Forgot-password response time revealed whether an email is registered.** The reset email was awaited only for existing accounts. | Medium | **Fixed, untested** | The mail send is now background and failures are logged. A timing test would be flaky, so this is verified by reading the code only. The response body was already identical. |
| S5 | **Request logs recorded full query strings** (OAuth codes, search text, any token passed in a URL). | Low | **Fixed, untested** | The log serializer now records the path only. Verified by reading. |
| S6 | **No throttle on search and listing endpoints** (`/jobs`, `/search/suggestions`) beyond the global 300 requests per 15 minutes. | Medium | **Fixed** | Dedicated limiter, 120 requests per minute per client (`SEARCH_RATE_LIMIT_MAX`). The limiter itself is tested; the wiring on these two routes is not tested with live requests. |
| S7 | **Web app lacked HSTS and a Permissions-Policy.** | Low | **Fixed, untested** | Added to `apps/web/vercel.json`. Takes effect after deployment; not checked against a live response. |
| S8 | **Critical advisories in the test runner** (`vitest` ≤ 4.1.10 and `tinypool`). Dev-only: not shipped in the production bundle. | Critical (dev-only) | **Fixed** | `vitest` upgraded 3.2.7 → 4.1.12 in `apps/api`. Full API suite passes on the new version (515/515). |
| S9 | **`zod` high advisory GHSA-mrhx-c7xc-m3w5** ("can exhaust memory while validating oversized constrained collections"). The only patched versions are 4.6.6 and later; every 3.x release is affected. | High | **Open** | See §4. Mitigated by the 100 KB body limit (tested) and `.max()` on arrays in the shared schemas. Not fixed because zod 4 changes the record, default and error APIs used across shared, API and web schemas, and `@hookform/resolvers` needs a matching major. |

### Verified controls (read in code and/or covered by tests)

- **Passwords:** bcrypt with cost 12 by default (configurable 10–15). Length policy 8–72 characters.
- **Session cookies:** `httpOnly`; `Secure` and `SameSite=None` in production; `SameSite=Lax` in development. Refresh cookie scoped to `/api/v1/auth`.
- **Refresh tokens:** rotated on every use with an atomic claim; reuse of a rotated token revokes the whole family (tested).
- **Opaque tokens** (verification, reset, unsubscribe) are stored as SHA-256 hashes, expire, and are single-use.
- **Password reset** revokes every session and emails a notice.
- **Lockout:** 5 failures, 15 minutes, with equal timing for unknown emails.
- **Staff authorisation** reloads role and permissions from the database on every request; the token's permissions are not trusted.
- **Input validation:** Zod schemas on every route; unknown fields are stripped, so mass assignment is blocked (tested for sign-up and profile).
- **Injection:** operator objects in bodies and query strings are refused (tested). No raw query is built from user input in the files reviewed.
- **XSS:** no `innerHTML` or `dangerouslySetInnerHTML` in the web app; article bodies are plain text; no tokens in `localStorage` (only theme and recent searches are stored there).
- **CSRF:** unsafe requests carrying an `Origin` header not on the allow-list are refused (tested). See S10.
- **Open redirect:** the OAuth `next` parameter accepts only relative paths (tested).
- **CSV export:** cells starting with `= + - @` or a tab are neutralised (tested). Import uploads are capped at 2 MB.
- **Headers (API):** helmet with CSP `default-src 'none'`, no `X-Powered-By`, CORS allow-list with credentials (tested).
- **Audit trail:** admin actions, password resets and failed logins are recorded (existing tests check the entries).
- **Logs:** pino redacts `authorization`, `cookie`, `set-cookie`, `password`, `passwordHash`, `token`, `refreshToken`.

### Residual security risks (not fixed)

- **S9** above (zod 3.x).
- **S10 — requests without `Origin`.** Browsers attach `Origin` to cross-origin unsafe requests, so the check covers browser traffic. A request with no `Origin` and a cookie is still allowed. Low risk, but not a complete CSRF token scheme.
- **S11 — access tokens are not revoked on logout.** A stolen access token works until it expires (15 minutes). Refresh tokens are revoked. Shortening the TTL or adding a token version would close this.
- **S12 — DNS check is not pinned.** The address is checked, then the request resolves the name again. A changing DNS answer between the two could still reach an internal address. Closing this needs connecting to the checked IP directly.
- **S13 — no Content-Security-Policy on the web app.** The web app loads Google Analytics only when configured, and its inline styles are not inventoried. A CSP would need the API origin and the analytics hosts, so it was not added blind.
- **S14 — no file upload endpoints exist.** The configuration contains Cloudinary keys and `docs` mention logo upload, but no upload code exists. MIME, extension and size checks for uploads are therefore not applicable yet and must be built with the feature.

---

## 3. Performance and quality findings

| # | Finding | Status | Evidence |
|---|---|---|---|
| P1 | **Main JavaScript chunk is 391 kB raw, 120 kB gzipped.** Route-level lazy loading exists, but the entry chunk carries a large share of the app. Framer Motion (about 125 kB raw) is a separate chunk and its loading path was not traced. | Open | `vite build` output. |
| P2 | **Listing caches:** public job listings send `max-age=30, stale-while-revalidate=60`; company and catalog responses use 60 seconds. Caching is HTTP-level only; there is no server-side cache, so invalidation is by expiry. | Documented | Controller headers. |
| P3 | **Indexes:** the job model has compound indexes on `status` with each listing filter and sort key, plus unique slug. Query plans were **not** checked with `explain()`. | Not verified | `job.model.ts`. |
| P4 | **Retention is enforced by TTL indexes:** job views (90 days), job events (180 days), email logs (90 days), import runs (180 days), notification deliveries (180 days), account activity (365 days), in-app notifications (90 days), company invitations (on expiry). Audit log has no TTL by design. | Documented | Model files. No written policy document existed before this report. |
| P5 | **Backups:** `npm run db:backup` and `db:restore` wrap `mongodump` and `mongorestore`. `mongodump` is not installed on this machine, so **the backup and restore path was not executed**. | Not verified | `scripts/db-maintenance.mjs`. |
| P6 | **Error monitoring** is not integrated (no Sentry or equivalent). Structured logs and health checks exist (`/health`, `/health/ready`; `health.test.ts` 7 tests pass). | Open | Logger and health code. |

---

## 4. Dependency audit

| Package | Severity | Status |
|---|---|---|
| `vitest`, `tinypool` (dev-only) | Critical | **Fixed** by upgrading `vitest` to 4.1.12. |
| `zod` 3.25.76 (shipped in API, shared and web) | High, GHSA-mrhx-c7xc-m3w5 | **Open.** Requires zod ≥ 4.6.6. Migration: `z.record` key typing, `.default` input/output semantics, error shape (`issues`), and `@hookform/resolvers` to a v4-compatible release. Estimated as a separate piece of work touching all schemas. |

Run `npm audit` again after the zod migration. The shipped code's only known high advisory is the zod one.

---

## 5. Accessibility, responsive layout and UI navigation

**Not verified.** No browser ran in this pass. Nothing here establishes keyboard navigation, colour contrast, screen-reader output, reduced-motion handling, or breakpoint behaviour. Several admin screens added earlier in this project were type-checked and built, but never rendered.

---

## 6. End-to-end tests

**Not done.** The brief asks for Playwright tests of the homepage, search, filtering, job detail, registration, login, bookmarks and administration. No Playwright dependency or browser binary is installed, and no harness starts the API and web app together with a database. Building that harness is a separate task. No E2E result is claimed.

---

## 7. Remaining risks, ordered

1. **zod 3.x high advisory (S9)**: plan and execute the zod 4 migration.
2. **No browser verification** of the admin screens, public pages, or responsive behaviour.
3. **No E2E suite** for the critical user journeys.
4. **Backups never executed**: run `db:backup` and `db:restore` against a copy of the database and record the result.
5. **Access tokens survive logout** for up to 15 minutes (S11).
6. **No CSP** on the web app (S13).
7. **Frontend bundle size** (P1): profile the entry chunk and split what the first screen does not need.
8. **Query plans unchecked** (P3): run `explain()` on the listing and search queries against realistic data volumes.
9. **Error monitoring not connected** (P6).

## 8. Changes made in this pass

- `apps/api/src/utils/outbound-url.ts` (new): shared outbound-URL guard.
- `apps/api/src/services/import/automation.service.ts`: link checker rewritten to check each hop.
- `apps/api/src/services/import/connectors.ts`, `pipeline.service.ts`: DNS check on each feed hop; `resolve` dependency for tests.
- `apps/api/src/middleware/authenticate.ts`: suspension check for job seekers and employers.
- `apps/api/src/middleware/rate-limit.ts`: `createLimiter` factory; `searchRateLimiter`.
- `apps/api/src/config/env.ts`: `SEARCH_RATE_LIMIT_MAX`.
- `apps/api/src/routes/index.ts`: search limiter on `/jobs` and `/search/suggestions`.
- `apps/api/src/services/auth.service.ts`: reset email sent in the background.
- `apps/api/src/middleware/request-context.ts`: log path without query string.
- `apps/api/package.json`: `vitest` 3.2.7 → 4.1.12.
- `apps/api/tests/`: `outbound-url.test.ts`, `rate-limit.test.ts`, `security-http.test.ts` (new); `import-pipeline.test.ts` injects a public resolver; `seo.test.ts` unchanged in this pass.
- `apps/web/vercel.json`: HSTS and Permissions-Policy.
- `apps/web/src/lib/analytics.ts`: stale directive removed.
- `apps/web/package.json`, `apps/web/vitest.config.ts`, `apps/web/src/lib/structured-data.test.ts` (new): web unit tests.
- `docs/QA_REPORT.md` (this file).

No database models or migrations changed. No API endpoint was added or removed. One behaviour change: job-seeker and employer requests now fail with 401 after suspension, and search endpoints return 429 above 120 requests per minute per client.
