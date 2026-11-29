# API-to-feature map

Audit of every frontend feature against the backend, with the test files that exercise each flow end to end.
Status: **Connected** means the page calls a real endpoint, the endpoint reads or writes MongoDB, and an automated test covers the flow.
**Partial** and **Missing** are listed in the last section, not glossed over.

Base path: `/api/v1`. Every response uses the envelope in `docs/API_CONVENTIONS.md`.

## Public

| Feature (page) | Endpoints | Data | Tests | Status |
|---|---|---|---|---|
| Job search, filters, facets (`/jobs`) | `GET /jobs` | `Job`, facets from aggregation | `discovery.test.ts` (41) | Connected |
| Keyword suggestions (search box) | `GET /search/suggestions` | `Job`, `Company`, `Skill`, `Category`, `Location` | `discovery.test.ts` | Connected |
| Job detail (`/jobs/:slug`) | `GET /jobs/:slug`, `GET /jobs/:slug/related`, `GET /jobs/:slug/similar` | `Job`, `JobEvent` | `job-detail-company.test.ts`, `jobs.test.ts` | Connected |
| Apply click (Apply now) | `POST /jobs/:slug/apply` | `Job.stats`, `JobEvent` | `jobs.test.ts`, `job-detail-company.test.ts` | Connected |
| Share / copy link | `POST /jobs/:slug/events` | `JobEvent` | `job-detail-company.test.ts` | Connected |
| Report a job (`/report-job`) | `POST /jobs/:slug/report` | `Report` | `job-report.test.ts` (7) | Connected (was a placeholder; fixed this stage) |
| Company directory (`/companies`) | `GET /companies` | `Company` + open-job aggregation | `job-detail-company.test.ts` | Connected |
| Company profile (`/companies/:slug`) | `GET /companies/:slug` | `Company`, `Job` aggregation | `job-detail-company.test.ts` | Connected |
| Hiring updates (`/hiring-updates`) | `GET /jobs?drive=true` | `Job` (drive flag) | `discovery.test.ts` | Connected (uses the jobs API) |
| Articles list and detail (`/articles`, `/articles/:slug`) | `GET /articles`, `GET /articles/:slug` | `Article` | `articles.test.ts` (16) | Connected (was static sample content; fixed this stage) |
| Job collections (fresher, remote, government, …) | `GET /jobs` with preset filters | `Job` | `discovery.test.ts` | Connected |
| Public stats (home) | `GET /meta/stats` | `Job`, `Company` aggregation | `jobs.test.ts` | Connected |
| Categories, locations, skills (filters) | `GET /categories`, `/locations`, `/skills` | taxonomy models | `discovery.test.ts` (facets) | Connected (read-only) |
| Health and status page | `GET /health`, `/health/ready` | database ping | `health.test.ts` | Connected |
| Unsubscribe from alert email | `POST /alerts/unsubscribe` | `JobAlert` | `workspace.test.ts` | Connected |

## Accounts

| Feature (page) | Endpoints | Tests | Status |
|---|---|---|---|
| Register, login, logout, logout-all | `POST /auth/register`, `/login`, `/logout`, `/logout-all`, `POST /auth/employer/register` | `auth.test.ts` (24) | Connected |
| Session bootstrap, silent refresh | `GET /auth/session`, `POST /auth/refresh` | `auth.test.ts`, `workspace.test.ts` (expiry) | Connected |
| Email verification, resend | `POST /auth/verify-email`, `/resend-verification` | `auth.test.ts` | Connected |
| Forgot and reset password | `POST /auth/forgot-password`, `/reset-password` | `auth.test.ts`, `email-logs.test.ts` | Connected |
| Change password | `POST /auth/change-password` | `auth.test.ts` | Connected |
| Profile (name, phone) | `GET/PATCH /auth/me`, `GET/PATCH /me/profile` | `auth.test.ts`, `workspace.test.ts` | Connected |
| Device sessions (list, sign out one) | `GET /auth/sessions`, `DELETE /auth/sessions/:id` | `sessions.test.ts` (5) | Connected |
| Google sign-in | `GET /auth/google`, `/google/callback`, `GET /auth/providers` | `google-oauth.test.ts` (5) | Connected when configured; disabled otherwise |
| Notifications (bell, page) | `GET /me/notifications`, `/unread-count`, `PATCH …/read`, `POST …/read-all`, `DELETE` | `workspace.test.ts` | Connected |
| Saved jobs | `GET/PUT/PATCH/DELETE /me/saved-jobs…` | `workspace.test.ts` | Connected |
| Recently viewed | `GET/DELETE /me/recently-viewed` | `workspace.test.ts` | Connected |
| Job alerts | `GET/POST /me/alerts`, `PUT/PATCH/DELETE /me/alerts/:id`, matches | `workspace.test.ts` | Connected |
| Application tracker | `GET/POST /me/applications`, `GET/PATCH/DELETE …/:id`, `/stats` | `workspace.test.ts` | Connected |
| Dashboard summary | `GET /me/dashboard` | `workspace.test.ts` | Connected |
| Consent, notification preferences | `PUT /me/consent`, `PUT /me/notification-preferences` | `workspace.test.ts` | Connected |
| Activity history | `GET /me/activity` | `workspace.test.ts`, `sessions.test.ts` | Connected |
| Data export, account deletion | `GET /me/export`, `DELETE /me` | `workspace.test.ts` | Connected |

## Staff console (`/admin`)

| Feature (page) | Endpoints | Permission | Tests | Status |
|---|---|---|---|---|
| Staff sign-in, identity, permissions | `POST /auth/login` (accountType admin), `GET /admin/me` | any active staff | `admin-console.test.ts` | Connected |
| Dashboard KPIs, growth, charts, distributions, CSV | `GET /admin/analytics/overview`, `GET /admin/analytics/export.csv` | `analytics:read`, `analytics:export` | `admin-console.test.ts` | Connected |
| Jobs table, filters, sort | `GET /admin/jobs` | `job:read` | `admin-console.test.ts` | Connected |
| Job edit | `PATCH /admin/jobs/:id` | `job:update` | `admin-console.test.ts` | Connected |
| Publish, unpublish, expire, close, archive, restore | `POST /admin/jobs/:id/status` | per action | `admin-console.test.ts` | Connected |
| Bulk job actions | `POST /admin/jobs/bulk` | per action | `admin-console.test.ts` | Connected |
| Feature, duplicate, job history | `POST /admin/jobs/:id/feature`, `/duplicate`, `GET …/history` | `job:update`, `job:create`, `job:read` | `admin-console.test.ts` | Connected |
| Jobs CSV export | `GET /admin/jobs/export.csv` | `job:export` | `admin-console.test.ts` | Connected |
| Approval queue (approve, reject, changes) | `GET /admin/submissions`, `GET …/:id`, `POST …/decision` | `submission:read`, `submission:approve` | `admin-console.test.ts` | Connected to existing records only (see Missing) |
| Report triage | `GET /admin/reports`, `PATCH /admin/reports/:id` | `report:read`, `report:update` (+ `job:update` to close) | `admin-console.test.ts` | Connected |
| Job seekers (suspend, reactivate) | `GET /admin/users`, `PATCH /admin/users/:id/status` | `user:read`, `user:update` | `admin-console.test.ts` | Connected |
| Staff (role, suspend) | `GET /admin/staff`, `PATCH /admin/staff/:id/role`, `…/status` | `admin:read`, `admin:manage` | `admin-console.test.ts` | Connected |
| Role permission matrix | `GET /admin/roles`, `PUT /admin/roles/:slug/permissions` | `role:read`, `role:manage` | `admin-console.test.ts` | Connected |
| Company admin (create, edit, delete, duplicates) | `/admin/companies…` | `company:*` | `job-detail-company.test.ts` | API connected; **no admin UI** |
| Article management | `GET/POST /admin/articles`, `GET/PATCH/DELETE /admin/articles/:id` | `article:*` (publish needs `article:publish`) | `articles.test.ts` | API connected; **no admin UI** |
| Audit log | `GET /admin/audit` | `audit_log:read` | `admin-console.test.ts`, `articles.test.ts` | Connected |
| Email delivery log | `GET /admin/email-logs` | `audit_log:read` | `email-logs.test.ts` | API connected; **no admin UI** |

## Missing or partial

These were in the request and are **not** functional end to end. Listed so nothing is implied.

- **Employer submissions (intake).** No public or employer endpoint creates a `JobSubmission`, so the approval queue only holds records created by other means. The employer portal is not built.
- **Categories, skills and locations management.** Read-only public endpoints exist. No admin create, edit, or delete.
- **System settings.** The `SystemSetting` model exists and is seeded. There are no read or write endpoints, and the `setting:*` permissions govern nothing yet.
- **Cloudinary uploads** (company logos, article images). Not implemented. Logos and cover images are accepted as https URLs only. No upload endpoint, no file type or size checks, no Cloudinary SDK.
- **Swagger / OpenAPI.** Not written. This file is the only API inventory.
- **Axios.** The web app uses one centralised `fetch`-based client (`apps/web/src/services/api-client.ts`) with TanStack Query. Axios was not introduced.
- **Admin UI for articles, companies, email logs.** The API exists and is tested. The console pages do not.
- **Database backups.** `npm run db:backup` and `npm run db:restore` are written and their guards are verified (missing URI, credential redaction, dry run, confirmation, database name check). A real dump was not run: the MongoDB Database Tools are not installed in this environment.
- **Migrations.** Index sync (`npm run db:indexes`) and seeding exist. There is no versioned migration framework.
- **Live staff check for job seekers.** Suspended job seekers keep access until their access token expires. Staff are checked on every request.
- **Popular searches.** Not recorded, so not shown.
