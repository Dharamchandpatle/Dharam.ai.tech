# JobSetu

India's job discovery platform: fresher jobs, internships, experienced roles, remote work, government and PSU vacancies, MNC hiring and recruitment drives. **Anyone can browse without signing up.**

> Scope rule: JobSetu is only for discovering jobs and recruitment. It does not include resume builders, ATS tools, coding or interview practice, or learning content.

## Stack

| Layer | Technology |
|---|---|
| Web (`apps/web`) | React 19, Vite 6, TypeScript, Tailwind CSS v4, Framer Motion, Lucide, React Router 7, TanStack Query 5, React Hook Form + Zod |
| API (`apps/api`) | Node 22, Express 5, TypeScript, Mongoose 8, Zod, Pino, Helmet, express-rate-limit, bcrypt, JWT |
| Shared (`packages/shared`) | Enums, Zod schemas, API contract and DTO types used by both apps |
| Database | MongoDB Atlas in production; an in-memory MongoDB in development |
| Hosting | Render for the API (`render.yaml`); Vercel for the web app (`apps/web/vercel.json`) |
| Email | Resend (production); console logging in development |

Upstash Redis can share rate limits across API instances. Scheduled jobs and CMS media use MongoDB. See [external integrations](docs/EXTERNAL_INTEGRATIONS.md).

## Quick start (development)

Requirements: Node 22 recommended (see `.nvmrc`), npm 10 or newer.

```bash
npm install
npm run setup        # creates apps/api/.env and apps/web/.env with generated JWT secrets
npm run dev          # API on :4000, web on :5173 (Vite proxies /api)
npm run health       # smoke-checks API, database, web and the proxy
```

With `MONGODB_IN_MEMORY=true` (the default in `.env.example`), the API starts an in-memory MongoDB and loads **fictional sample data** (companies, jobs, articles marked "Sample"). None of this data is real. To use a real database, set `MONGODB_URI` to a development database and `MONGODB_IN_MEMORY=false`, then run `npm run db:bootstrap` (see below).

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | API and web with hot reload |
| `npm run build` | Production builds into `apps/api/dist` and `apps/web/dist` |
| `npm run typecheck` | TypeScript for every workspace |
| `npm run lint` | ESLint for the repository |
| `npm test` | API tests (`apps/api`) and web unit tests (`apps/web`) |
| `npm run verify` | Typecheck, lint, tests, build and route-link check, in that order |
| `npm run routes:check` | Fails when an internal link points at an unregistered route |
| `npm run db:bootstrap` | Initialize roles, default settings, taxonomy and the first Super Admin. See [Production deployment](docs/PRODUCTION_DEPLOYMENT_GUIDE.md#5-preserve-or-initialize-the-super-admin). |
| `npm run db:seed` | Provision the first Super Admin in the API's persistent database. Supports explicit password rotation and staff promotion. See [SUPER_ADMIN_SETUP.md](docs/SUPER_ADMIN_SETUP.md) |
| `npm run db:seed -- --demo` | Fictional companies, jobs and articles for a persistent development database. `--reset` replaces the catalog fixtures. |
| `npm run db:indexes` | Reconcile MongoDB indexes manually. Render uses `--create-only` in pre-deploy. |
| `npm run db:backup` / `db:restore -- <file> --confirm` | Backup and restore with `mongodump` / `mongorestore` |
| `npm run health` | End-to-end smoke check (`API_URL`, `WEB_URL` override the targets) |

## Configuration

The production guide lists the variables for each host. [Environment variables](docs/PRODUCTION_DEPLOYMENT_GUIDE.md#4-environment-variables)

- `apps/api/.env` and `apps/web/.env` are git-ignored. Only the `.env.example` files are committed, and they contain placeholders only.
- Store backend secrets on the API host. The Vite build exposes only the configured API origin and public analytics and verification identifiers.
- In production the API refuses to start with development secrets, an in-memory database, or missing mail configuration (`apps/api/src/config/env.ts`).

## Documentation

| Document | Covers |
|---|---|
| [PRODUCTION_DEPLOYMENT_GUIDE.md](docs/PRODUCTION_DEPLOYMENT_GUIDE.md) | Atlas, Render, Vercel, Resend, domains, environment variables, first Super Admin |
| [SUPER_ADMIN_SETUP.md](docs/SUPER_ADMIN_SETUP.md) | Initial Super Admin: variables, bootstrap, staff sign-in, password reset and recovery |
| [ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md) | Every admin module, role, permission, and approval flow |
| [EMPLOYER_GUIDE.md](docs/EMPLOYER_GUIDE.md) | Employer registration, company verification, job submission |
| [API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md) | Endpoints, envelopes, errors, authentication |
| [DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | Collections, indexes, soft delete, retention |
| [SECURITY_GUIDE.md](docs/SECURITY_GUIDE.md) | Controls, secrets handling, backups, known risks |
| [TESTING_GUIDE.md](docs/TESTING_GUIDE.md) | Test suites, how to run them, what they cover |
| [TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Common production and development failures |
| [SEO.md](docs/SEO.md) | Metadata, sitemaps, robots, structured data, analytics |
| [QA_REPORT.md](docs/QA_REPORT.md) | Last recorded test results, findings and risks |
| [SYSTEM_ARCHITECTURE.md](docs/SYSTEM_ARCHITECTURE.md) · [API_CONVENTIONS.md](docs/API_CONVENTIONS.md) · [JOB_IMPORT.md](docs/JOB_IMPORT.md) · [NOTIFICATIONS.md](docs/NOTIFICATIONS.md) · [EMPLOYER_PORTAL.md](docs/EMPLOYER_PORTAL.md) | Design notes for individual subsystems |
"# Dharam.ai.tech" 
