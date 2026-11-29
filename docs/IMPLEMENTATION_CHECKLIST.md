# Implementation checklist — 15 stages

All stages build on the same architecture (see SYSTEM_ARCHITECTURE.md). Scope stays limited to job discovery and recruitment.

## Stage 1 — Foundation ✅ (this stage)

- [x] npm-workspaces monorepo: `apps/web`, `apps/api`, `packages/shared`, `docs`, `scripts`
- [x] Shared enums, Zod schemas, API envelope and DTO types
- [x] Env validation (fail-fast; production guards), `.env.example` files, `npm run setup`
- [x] Helmet, CORS allow-list, rate limiting (global + sensitive), cookie policy, bcrypt, JWT utils, auth/RBAC middleware
- [x] Request IDs, Pino structured logs with redaction, central error handler, Zod validation middleware
- [x] 18 Mongoose models with enums, refs, indexes, partial unique keys, soft delete, audit immutability
- [x] RBAC defaults (85 permissions, 4 roles), seed CLI, index-sync migration CLI
- [x] Public API: jobs (filters, search, sort, detail, similar, apply tracking), categories, locations, companies, stats
- [x] Health/readiness probes and job expiry scheduler
- [x] Web: layout, theme, home, jobs search with URL filters, job detail, companies, company detail, status, 404
- [x] 47 API tests, lint, typecheck, production builds, live health check
- [x] Render blueprint and Vercel config

## Stage 2 — Authentication ✅

- [x] Job-seeker and employer registration (employers start `pending`); login for all three account types
- [x] httpOnly cookie sessions; refresh rotation with reuse detection (Session model, 30 s multi-tab grace)
- [x] Logout, logout-all, session bootstrap endpoint
- [x] Email verification and resend; forgot/reset password with no account enumeration; change password
- [x] Per-account lockout (5 failures → 15 min), equalised timing for unknown emails, stricter rate limits
- [x] CSRF origin check on all unsafe requests
- [x] Resend mail transport (console in dev, memory in tests) with HTML + text templates
- [x] Audit log for admin logins and password changes
- [x] Web: auth context with silent refresh, login (job seeker / employer / `/admin/login`), register, employer register, verify email, forgot/reset password, protected account page (profile, verification, password, sessions), header account controls
- [x] 24 new API tests (71 total)

## Upcoming stages

3. **Saved jobs & profile preferences**: save/unsave, saved list, deadline reminders flag
4. **Job alerts**: CRUD, matching engine, BullMQ daily/weekly digests, one-click unsubscribe
5. **Notifications**: in-app feed, unread counts, mark read
6. **Employer portal**: onboarding, company claim/verification, Cloudinary logo upload, post and manage jobs
7. **Public job submissions & moderation queue**: approve to Job, reject, request changes
8. **Admin panel I**: jobs, companies and taxonomy CRUD with audit logging
9. **Admin panel II**: users, employers, staff, roles, system settings, audit log viewer
10. **Reports / trust & safety**: report listing, triage workflow, auto-hide thresholds
11. **Scale**: Redis rate-limit store, BullMQ scheduler, response caching, query profiling
12. **Hiring news (Article)**: editor CRUD, public listing and detail, related jobs
13. **SEO**: SSR/prerender for job pages, JSON-LD `JobPosting`, sitemaps, landing pages per category, location and company
14. **Observability & hardening**: error tracking, metrics, security review, load tests, backups
15. **Launch**: CI/CD pipeline, production data import, runbooks, analytics dashboard

## Known follow-ups

- Dependencies are pinned to proven majors (TypeScript 5.8, Mongoose 8, Zod 3, Vite 6, React Router 7, Express 5). Newer majors exist (TypeScript 7, Mongoose 9, Zod 4, Vite 8, React Router 8); evaluate the upgrades separately.
- The web app has no automated UI tests yet. Add Vitest + Testing Library or Playwright in stage 2.
- Public job pages are client-rendered; stage 13 addresses SEO.
