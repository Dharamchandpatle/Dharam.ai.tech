# System architecture

## Topology

```
Browser ──► Vercel (apps/web, static SPA)
   │            dev: Vite proxy /api,/health → :4000 (same-origin)
   └──────► Render (apps/api, Express) ──► MongoDB Atlas
                    │  later: Redis/BullMQ (alerts, emails), Cloudinary (logos), Resend (mail)
```

In production the web app and API are cross-site, so auth cookies are `SameSite=None; Secure` (`COOKIE_SECURE=true`), CORS is an explicit allow-list (`CORS_ORIGINS`), and `trust proxy` is set to Render's hop count.

## Monorepo

```
apps/api          Express REST API
apps/web          React SPA
packages/shared   Source-only TS package: enums, Zod schemas, DTO/API types
docs/             Architecture and process docs
scripts/          Repo-level Node scripts (setup-env, health-check)
```

npm workspaces. `@jobsetu/shared` ships TypeScript source (no build step): tsx and Vite compile it directly, and tsup bundles it into `apps/api/dist`. It is marked `sideEffects: false` so the web bundle tree-shakes it.

## API layers (`apps/api/src`)

| Folder | Responsibility | Rule |
|---|---|---|
| `config/` | env (Zod-validated, fail-fast), logger, database, CORS and cookie policy | Only place that reads `process.env` |
| `routes/` | URL → middleware → controller wiring | No logic |
| `middleware/` | request ID, HTTP logging, validation, rate limits, auth/RBAC, errors | |
| `validators/` | Zod schemas for params, query and body (reused from shared) | |
| `controllers/` | HTTP adapter: read validated input, call a service, send the envelope, set cache headers | No DB access |
| `services/` | Business rules, plus explicit DTO mapping in `mappers.ts` | Never returns raw documents |
| `repositories/` | Mongoose queries, population, projections | Only layer that touches models |
| `models/` | Schemas, indexes, cross-field validation, plugins (soft delete) | |
| `jobs/` | Scheduled/background tasks (job expiry today; BullMQ later) | |
| `db/` | Seed, RBAC defaults, index sync CLIs | |
| `utils/` | ApiError, response helpers, password, tokens, pagination, strings | |

Request flow: `requestId → pino-http → helmet → cors → compression → json(100kb) → cookies → [/health] → /api/v1 rate limit → validate → controller → service → repository → mapper → envelope`. Errors from any layer go to `errorHandler`, which normalises Zod, Mongoose, duplicate-key and body-parser errors into the standard envelope.

## Web layers (`apps/web/src`)

| Folder | Responsibility |
|---|---|
| `app/` | Router (lazy, route-level code splitting), providers, route error boundary |
| `layouts/` | `RootLayout` (header, footer, skip link, Suspense) |
| `pages/` | Route screens |
| `components/ui` | shadcn-style primitives (Button, Badge, Card, Sheet, form controls, Skeleton) |
| `components/{jobs,layout,common,brand}` | Feature and shared components |
| `hooks/` | TanStack Query hooks plus the query-key factory, URL-synced filter state |
| `services/` | `api-client` (unwraps the envelope, throws `ApiRequestError`) and resource services |
| `contexts/` | Theme (light/dark/system) |
| `lib/` | `cn`, formatting (₹ LPA, relative dates), icon map |
| `types/` | Frontend-only typings (Vite env) |

**The URL is the state for search**: `useJobFilters` parses `useSearchParams` with the same `jobListQuerySchema` the API uses, so every filtered view can be shared and bookmarked.

## Cross-cutting decisions

- **Public by default**: job, catalog and company reads need no auth. `optionalAuth`, `requireAuth(kind)` and `requirePermission('job:publish')` are ready for later stages.
- **Accounts**: three collections (`User` = job seeker, `Employer` = recruiter, `Admin` = staff with Role → Permission RBAC). The JWT carries `kind` and, for staff, permission keys.
- **Soft delete** on business entities, with partial unique indexes (see DATABASE_SCHEMA.md).
- **Deadlines** are evaluated against the start of the day in IST. A scheduler flips overdue jobs to `expired`, and public queries also exclude them, so correctness doesn't depend on the scheduler.
- **Scaling notes**: the in-memory rate-limit store and the in-process scheduler assume one instance. Move them to Redis and BullMQ before scaling horizontally (stage 11).
