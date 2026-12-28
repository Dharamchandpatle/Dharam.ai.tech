# API documentation

The JobSetu API is a JSON HTTP API under `/api/v1`, served by `apps/api`. The web app is its only client. This page explains the conventions and the groups of endpoints. The router files are the authority for exact paths, methods and permissions:

- `apps/api/src/routes/index.ts`: the public router, mounted at `/api/v1`
- `apps/api/src/routes/*.routes.ts`: each module (`auth`, `me`, `admin`, `employer`, `seo`, `article`, and the rest)
- `docs/API_FEATURE_MAP.md`: which screen uses which endpoint
- `docs/API_CONVENTIONS.md`: naming and pagination rules

The request and response schemas are the Zod schemas in `packages/shared/src/schemas/`.

---

## 1. Conventions

### 1.1 Base URL
- Production: `https://api.example.in/api/v1/...` (see `docs/DEPLOYMENT_GUIDE.md`).
- Development: `http://localhost:4000/api/v1/...`, or `/api/v1/...` through the Vite proxy.

Health endpoints are not under `/api/v1`: `GET /health` and `GET /health/ready`.

### 1.2 Success envelope
Every successful JSON response has this shape:

```json
{ "success": true, "data": { … }, "requestId": "7c1e…" }
```

Paginated lists add `meta.pagination`:

```json
{
  "success": true,
  "data": [ … ],
  "meta": { "pagination": { "page": 1, "limit": 20, "total": 84, "totalPages": 5, "hasNextPage": true, "hasPrevPage": false } },
  "requestId": "…"
}
```

### 1.3 Error envelope
Every error uses one shape, with an HTTP status that matches the code:

```json
{ "success": false, "error": { "code": "RATE_LIMITED", "message": "Too many attempts, please try again later" }, "requestId": "…" }
```

Validation errors include `details` listing each field. Error codes are defined in `packages/shared/src/constants/errors.ts`. Common ones: `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `VALIDATION_ERROR` (422), `RATE_LIMITED` (429). Responses for 5xx errors do not expose stack traces; the `requestId` is what support needs.

Send the `X-Request-Id` header to choose the request id; otherwise the API generates one.

### 1.4 Authentication
- Signing in sets two `HttpOnly` cookies: `js_at` (access, 15 minutes) and `js_rt` (refresh, 7 days, sent only to `/api/v1/auth`).
- Browsers send the cookies automatically. Other clients may send `Authorization: Bearer <access token>` instead.
- The web app refreshes the access token through `POST /api/v1/auth/refresh`. A refresh token is single-use: using it issues a new one. Reusing an old one revokes the whole session family.
- Staff tokens are checked against the database on each request, so role changes and suspensions take effect immediately. Job-seeker and employer accounts are checked too.

### 1.5 CSRF
Unsafe methods (`POST`, `PATCH`, `PUT`, `DELETE`) with an `Origin` header that is not in `CORS_ORIGINS` are refused with 403. Browsers always send `Origin` on cross-site unsafe requests.

### 1.6 Rate limits
Each response carries `RateLimit` headers (draft-7). Limits:

| Scope | Limit | Window |
|---|---|---|
| All `/api/v1` requests | `RATE_LIMIT_MAX` (300) | `RATE_LIMIT_WINDOW_MS` (15 minutes) |
| Sign-in, sign-up, password reset, verification, job reports, applications, job event logging, employer writes | `AUTH_RATE_LIMIT_MAX` (20) | 15 minutes |
| Job listing and search suggestions | `SEARCH_RATE_LIMIT_MAX` (120) | 1 minute |

A limited request returns 429 with `RATE_LIMITED`.

### 1.7 Caching
Public listings send short `Cache-Control` values (30 to 120 seconds). Staff and account endpoints send `no-store` or `private, no-store`. Sitemaps and robots responses are cached for an hour.

### 1.8 Request size
JSON and form bodies are limited to 100 KB. Larger requests return 413. CSV imports accept up to 2 MB as text inside the JSON body (`csv` field), after the feed checks in `docs/JOB_IMPORT.md`.

---

## 2. Endpoint groups

Access levels: **public** (no sign-in), **account** (job seeker or employer), **employer** (employer account with a company role), **staff** (admin account with a permission).

### 2.1 Health (not under `/api/v1`)

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health` | public | Process is running |
| GET | `/health/ready` | public | Process can reach the database; returns 503 otherwise. Render's health check uses this |

### 2.2 Authentication (`/api/v1/auth`)

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/register` | public | Job-seeker sign-up; sends a verification email |
| POST | `/employer/register` | public | Employer sign-up |
| POST | `/login` | public | Sign in; body includes `accountType` (`user`, `employer`, `admin`) |
| POST | `/logout` | public | Revokes the current refresh token and clears cookies |
| POST | `/logout-all` | account | Revokes every session |
| POST | `/refresh` | public (refresh cookie) | Rotates the session |
| GET | `/session` | public | Returns the current account or `null`; refreshes silently when only the refresh cookie is present |
| GET | `/me` | account | Current account |
| PATCH | `/me` | account | Update name and phone |
| POST | `/verify-email` | public | Consumes the emailed token |
| POST | `/resend-verification` | account | Sends a new verification email |
| POST | `/forgot-password` | public | Always answers the same way, whether or not the email exists |
| POST | `/reset-password` | public | Consumes the reset token; ends all sessions |
| POST | `/change-password` | account | Requires the current password |
| GET | `/google`, `/google/callback` | public | Google sign-in (only when configured) |

### 2.3 Jobs and discovery (public)

| Method | Path | Purpose |
|---|---|---|
| GET | `/jobs` | Paginated listing with filters (category, location, job type, work mode, experience, salary, deadline, sort). Expired jobs are excluded from the default listing |
| GET | `/jobs/:slug` | Job detail. Includes lifecycle state: open, closed, expired |
| GET | `/jobs/:slug/related` | Related jobs |
| GET | `/jobs/:slug/similar` | Similar jobs |
| POST | `/jobs/:slug/events` | Records a view or apply click (rate limited) |
| POST | `/jobs/:slug/apply` | Records an application click and returns the employer's link or email (rate limited) |
| POST | `/jobs/:slug/report` | Reports a listing (rate limited; optional sign-in) |
| GET | `/search/suggestions` | Keyword suggestions for the search box |
| GET | `/categories`, `/locations`, `/skills` | Reference lists for filters |
| GET | `/companies`, `/companies/:slug` | Company directory and profile |
| GET | `/landing` (under `/seo`) | Landing page data for a city, category or job kind |

### 2.4 Account features (account, under `/api/v1/me` unless stated)

| Area | Paths | Purpose |
|---|---|---|
| Dashboard and profile | `GET /me/dashboard`, `GET /me/profile`, `PATCH /me/profile` | Overview and job-seeker profile |
| Saved jobs | `GET /me/saved-jobs`, `GET /me/saved-jobs/slugs`, `PUT`/`PATCH`/`DELETE /me/saved-jobs/:slug` | Bookmarks |
| Applications | `GET`/`POST /me/applications`, `GET`/`PATCH`/`DELETE /me/applications/:id`, `GET /me/applications/stats` | Application tracking |
| Job alerts | `GET`/`POST /me/alerts`, `PUT`/`PATCH`/`DELETE /me/alerts/:id`, `GET /me/alerts/:id/matches` | Alerts and their matches |
| Alert unsubscribe | `POST /alerts/unsubscribe` | One-click unsubscribe from an email link (no sign-in) |
| Recently viewed | `GET`/`DELETE /me/recently-viewed` | View history |
| Notifications | `GET /me/notifications`, `GET /me/notifications/unread-count` | In-app feed |
| Notification choices | `PUT /me/notification-preferences`, `GET`/`PUT /me/notification-settings`, `PUT /me/messaging-consent`, `PUT /me/consent`, `POST`/`DELETE /me/push-subscriptions` | Channels and consent |
| Email links (public) | `GET`/`POST /notifications/unsubscribe`, `GET /notifications/click` | Unsubscribe and tracked links from emails |

### 2.5 Employer portal (`/api/v1/employer`, employer accounts)

Every route is scoped to one company. A user who is not a member of the company receives 404, not 403, so the company's existence is not revealed.

| Area | Purpose |
|---|---|
| Register and verify | `POST /employer/register` on `/auth`; company creation requires a verified email |
| Company | create, update profile, request verification (website-domain email) |
| Team | list members, invite (email must match the invitation), accept invitation, change role, remove member |
| Listings | create and edit drafts; submit for review; duplicate a live listing; pause, resume, close |
| Submissions | status and staff feedback for each submission |
| Dashboard and activity | counts from the company's records; activity log |

Full behaviour is in `docs/EMPLOYER_GUIDE.md` and `docs/EMPLOYER_PORTAL.md`.

### 2.6 Articles and SEO (public)

| Method | Path | Purpose |
|---|---|---|
| GET | `/articles` | Published articles whose publish date has passed; filter by category, search text |
| GET | `/articles/:slug` | One published article |
| GET | `/seo/config` | Indexing switches the web app reads |
| GET | `/seo/robots.txt` | robots rules |
| GET | `/seo/sitemap.xml`, `/seo/sitemaps/:kind?page=N` | Sitemap index and files |
| GET | `/seo/resolve?type=&slug=` | Resolves an old address: ok, redirect, gone (410) or not found |
| GET | `/seo/landing` | Landing-page data and whether the page is indexable |

### 2.7 Staff administration (`/api/v1/admin`, staff accounts)

Every route under `/admin` first requires a staff session, so an unauthenticated request receives 401 whether or not the path exists. Each route then checks its own permission. The authoritative list is `apps/api/src/routes/admin.routes.ts` and the `admin*.routes.ts` files it mounts.

| Module | Paths | Permissions |
|---|---|---|
| Jobs | `GET /admin/jobs`, `POST /admin/jobs`, `GET`/`PATCH /admin/jobs/:id`, `POST /admin/jobs/:id/feature`, `POST /admin/jobs/:id/duplicate`, `POST /admin/jobs/:id/status`, `GET /admin/jobs/:id/history`, `POST /admin/jobs/bulk` | `job:read`, `job:create`, `job:update`, `job:publish`, `job:delete` |
| Submissions | `GET /admin/submissions`, `GET /admin/submissions/:id`, `POST /admin/submissions/:id/decision` | `submission:read`, `submission:approve` |
| Submission publication | `POST /admin/submissions/:id/publish` | `submission:read` and `job:publish` |
| Reports | `GET /admin/reports`, `PATCH /admin/reports/:id` | `report:read`, `report:update` |
| Companies | `/admin/companies` (list, duplicates, create, detail, update, delete) | `company:read`, `company:update`, `company:manage` |
| Company verification | `GET /admin/company-verifications`, `POST /admin/company-verifications/:id/decision` | `company:read`, `company:manage` |
| Categories, skills, locations | `/admin/categories`, `/admin/skills`, `/admin/locations` | `category:*`, `skill:*`, `location:*` |
| Articles | `/admin/articles`, `/admin/articles/:id` | `article:read`, `article:create`, `article:update`, `article:delete` (publishing is checked against `article:publish`) |
| Imports | `/admin/import/*` (sources, runs, staged candidates, upload preview and commit) | `import:read`, `import:update`, `import:approve` |
| Notifications | `/admin/announcements`, `/admin/notifications/analytics`, `/admin/notifications/failures`, `/admin/notifications/deliveries/:id/retry` | `notification:read`, `notification:create`, `notification:update` |
| Users | `GET /admin/users`, `PATCH /admin/users/:id/status` | `user:read`, `user:update` |
| Staff | `GET /admin/staff`, `PATCH /admin/staff/:id/role`, `PATCH /admin/staff/:id/status` | `admin:read`; changes need `admin:manage` (super admin) |
| Roles | `GET /admin/roles`, `PUT /admin/roles/:slug/permissions` | `role:read`; changes need `role:manage` (super admin) |
| Audit and email log | `GET /admin/audit`, `GET /admin/email-logs` | `audit_log:read` |
| SEO | `GET /admin/seo/overview` | `setting:read` |
| Settings | `/admin/settings` | `setting:read`, `setting:configure` |

Role definitions and what each role may do: `docs/ADMIN_GUIDE.md` §2.

---

## 3. Examples

Sign in (sets cookies):

```bash
curl -i -X POST https://api.example.in/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -H 'Origin: https://www.example.in' \
  -d '{"email":"seeker@example.in","password":"…","accountType":"user"}'
```

List jobs in a city (public):

```bash
curl -s 'https://api.example.in/api/v1/jobs?page=1&limit=20&location=bengaluru'
```

A refused request, for example a foreign origin:

```bash
curl -s -X POST https://api.example.in/api/v1/auth/login \
  -H 'Origin: https://evil.example' -H 'Content-Type: application/json' -d '{}'
# 403 {"success":false,"error":{"code":"FORBIDDEN","message":"Cross-site request blocked"},"requestId":"…"}
```

Staff call with a bearer token (non-browser client):

```bash
curl -s https://api.example.in/api/v1/admin/jobs?page=1 \
  -H "Authorization: Bearer $ACCESS_TOKEN"
```

---

## 4. Verifying the API

- `npm test -w @jobsetu/api` runs the integration suites against an in-memory database. They exercise the envelopes, the permission checks and the flows described above.
- `npm run health` checks a running API and web app end to end.
- Against production, use the checks in `docs/DEPLOYMENT_GUIDE.md` §10.

Endpoints listed here are those mounted in `apps/api/src/routes`. If you add an endpoint, add it to the router, the shared schema and this page in the same change.
