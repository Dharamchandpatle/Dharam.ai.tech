# API conventions

Base URL: `/api/v1`. Probes are outside the version prefix and rate limiting: `GET /health` (liveness) and `GET /health/ready` (MongoDB ping; returns **503** when the database is down).

## Envelope

```jsonc
// success
{ "success": true, "data": …, "meta": { "pagination": { "page", "limit", "total", "totalPages", "hasNextPage", "hasPrevPage" } }, "requestId": "…" }
// failure
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [{ "path": "limit", "message": "…" }] }, "requestId": "…" }
```

`meta` appears only on paginated lists. Types: `ApiSuccess`, `ApiFailure` and `PaginatedMeta` in `@jobsetu/shared`.

## Error codes

| HTTP | code | When |
|---|---|---|
| 400 | BAD_REQUEST | Malformed JSON, invalid ObjectId |
| 401 | UNAUTHORIZED | Missing or invalid token |
| 403 | FORBIDDEN | Wrong account kind or missing permission |
| 404 | NOT_FOUND | Unknown route or resource (expired jobs included) |
| 409 | CONFLICT | Duplicate unique key |
| 413 | PAYLOAD_TOO_LARGE | Body > 100 KB |
| 422 | VALIDATION_ERROR | Zod or Mongoose validation (`details[]` lists fields) |
| 429 | RATE_LIMITED | Global 300 per 15 min per IP; sensitive endpoints 20 per 15 min |
| 503 | SERVICE_UNAVAILABLE | Dependency down |
| 500 | INTERNAL_ERROR | Unexpected (message is hidden in production; logged with requestId) |

## Request rules

- **Request IDs**: a valid incoming `X-Request-Id` (8–128 chars of `[A-Za-z0-9._-]`) is reused; otherwise one is generated. It is echoed in the header, the body and every log line.
- **Validation**: `validate({ params, query, body })` with Zod. Parsed query and params land on `res.locals` (Express 5 `req.query` is read-only); read them with `validatedQuery(res, schema)`.
- **Lists**: `page` (default 1) and `limit` (default 20, max 50). Multi-value filters accept CSV (`jobType=internship,full_time`) or repeated params.
- **Slugs, not ids**, appear in public URLs. An unknown taxonomy slug yields an empty result rather than being ignored.
- **Caching**: public GETs send `Cache-Control: public, max-age=…, stale-while-revalidate`. Health and mutations send `no-store` or nothing.
- **Naming**: plural nouns, kebab-case paths, camelCase JSON, ISO-8601 UTC dates, money in INR integers.
- **Auth (stage 2+)**: httpOnly cookies `js_at` (access, 15 min) and `js_rt` (refresh, 7 days, path `/api/v1/auth`). A Bearer header is accepted for tools.

## Endpoints (stage 1)

| Method | Path | Notes |
|---|---|---|
| GET | `/jobs` | Filters: `q` (text search), `category`, `location`, `company`, `jobType`, `workMode`, `experienceLevel`, `sector`, `batch`, `salaryMin` (annual INR), `postedWithin` (1d/3d/7d/30d), `featured`, `drive`; `sort` = recent, relevance, salary_desc or deadline |
| GET | `/jobs/:slug` | Full detail; records a view |
| GET | `/jobs/:slug/similar?limit=6` | Same category or overlapping skills |
| POST | `/jobs/:slug/apply` | Records an apply click; returns `{ applyMethod, applyUrl, applyEmail }` (stricter rate limit) |
| GET | `/categories` | With `openJobs` counts |
| GET | `/locations` | Popular first, with counts |
| GET | `/companies?q&type&page&limit` | Search is regex-escaped |
| GET | `/companies/:slug` | With `openJobs` |
| GET | `/meta/stats` | openJobs, companies, newThisWeek, remoteJobs, internships, governmentJobs |
| GET | `/health` | Readiness report (same as `/health/ready`) |

## Authentication endpoints (stage 2) — `/api/v1/auth`

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/register` | — | Job seeker `{ name, email, password }`. Sets cookies and sends a verification email |
| POST | `/employer/register` | — | `+ companyName, designation?, phone?`. Status starts `pending` |
| POST | `/login` | — | `{ email, password, accountType: user\|employer\|admin }`. Generic 401; 429 after 5 failures (15-min lock) |
| GET | `/session` | cookies | Bootstraps the client: account, a silent refresh, or `{ account: null }` (never 401) |
| POST | `/refresh` | refresh cookie | Rotates the refresh token. Replaying a rotated token after 30 s revokes the whole session family |
| POST | `/logout` | — | Revokes the current session, clears cookies (idempotent) |
| POST | `/logout-all` | any | Revokes every session for the account |
| GET / PATCH | `/me` | any / User, Employer | Read profile; update `{ name?, phone? }` (Indian mobile normalised) |
| POST | `/verify-email` | — | `{ token }`, single-use, 24 h |
| POST | `/resend-verification` | User, Employer | |
| POST | `/forgot-password` | — | `{ email, accountType }`. Same response whether or not the account exists |
| POST | `/reset-password` | — | `{ token, password, accountType }`, single-use, 60 min. Revokes all sessions |
| POST | `/change-password` | any | Verifies the current password, revokes other sessions, re-issues this one |

Security notes:
- Tokens are httpOnly cookies only; they never appear in response bodies.
- Unknown emails still run a bcrypt compare, so timing doesn't reveal which accounts exist.
- Opaque tokens and IPs are stored as SHA-256 hashes.
- Admin logins and password resets/changes are written to AuditLog.
- **CSRF**: every unsafe method under `/api/v1` is rejected with 403 if its `Origin` header isn't on the CORS allow-list (`middleware/csrf.ts`).

## Adding an endpoint

1. Zod schema in `packages/shared` if the web app uses it, otherwise in `validators/`.
2. Repository method, then service (business rules plus DTO mapping), then controller (envelope and cache header), then route with `validate(...)`.
3. A supertest case in `apps/api/tests`.
4. A service function and query hook in the web app.
