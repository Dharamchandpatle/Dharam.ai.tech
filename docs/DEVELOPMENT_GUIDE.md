# Development guide

## Prerequisites

Node ≥ 20.19 (`.nvmrc`) and npm 10. MongoDB is optional locally: the API can run an in-memory instance (the binary is downloaded once by `mongodb-memory-server`).

## First run

```bash
npm install
npm run setup     # .env files plus random JWT secrets (never overwrites)
npm run dev
```

- Web: http://localhost:5173. API: http://localhost:4000. Status page: http://localhost:5173/status
- In-memory mode reseeds on every API restart. For persistent data, put a development database URI in `MONGODB_URI` and set `MONGODB_IN_MEMORY=false`. Use `npm run db:seed -- --demo` if you want fictional listings in that development database.
- To create a super admin, set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (12+ characters) and run `npm run db:seed`.

## Auth in development

- Without `RESEND_API_KEY`, verification and reset emails are printed to the API console. Copy the link from there.
- Staff sign-in is at `/admin/login`. Create the first super admin with `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`, then run `npm run db:seed`.
- Windows: if `npm run dev` reports "Port 5173 is already in use", a previous run left a Node process behind. Stop it in Task Manager or with `Stop-Process`.

## Environment

All API variables are validated in `apps/api/src/config/env.ts`. An invalid configuration exits at boot with a list of problems. Production additionally **requires** `MONGODB_URI`, non-default JWT secrets and `COOKIE_SECURE=true`, and forbids in-memory MongoDB. Empty `KEY=` lines count as unset.

## Quality gates

```bash
npm run typecheck   # all workspaces
npm run lint        # ESLint (typescript-eslint + react-hooks)
npm run test        # Vitest + supertest against an in-memory MongoDB
npm run verify      # all of the above + production builds
```

The API tests cover the envelope, request IDs, CORS and Helmet, every job filter, text search, annual salary comparison, validation errors, detail, apply and similar, catalog counts, expiry, soft delete with partial unique indexes, model validation, password hashing and audit-log immutability.

## Conventions

- TypeScript strict everywhere, ESM, `import type` for types (lint-enforced).
- Never read `process.env` outside `config/env.ts`.
- Controllers never touch models; services never return raw documents (use `mappers.ts`).
- User input that reaches a regex goes through `escapeRegex`.
- Every visible control must be backed by a working API call. No placeholder buttons.
- Seed data uses fictional companies and `example.com` links only.

## Deploying

- **API → Render**: `render.yaml` (build, index-sync pre-deploy, `/health/ready` health check). Set `MONGODB_URI`, `WEB_APP_URL` and `CORS_ORIGINS`.
- **Web → Vercel**: root `apps/web`, build `npm run build`, output `dist`. Set `VITE_API_URL` to the API origin. `vercel.json` provides the SPA fallback and security headers.
- After deploying: `API_URL=… WEB_URL=… npm run health`.
