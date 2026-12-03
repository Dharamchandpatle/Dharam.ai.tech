# Security guide

## December 2026 follow-up

Staff sign-in successes and failures now enter the append-only audit collection with result, role snapshot, request ID and a bounded reason code. Credential-like and common personal-information keys are redacted in change sets and metadata. The CSV audit export requires `audit_log:export`, held by Super Admin through `*:manage` by default. Existing audit rows predate these added fields and may show a blank role or inferred success. The audit trail remains best effort: an audit write failure is logged by the API and does not reverse the business transaction. Operators should monitor API errors and investigate missing audit entries. This follow-up is supported by isolated auth/admin tests; it is not an external penetration test.

The 3 December dependency audit initially found a critical `cross-spawn` advisory, a high Zod advisory and a low `esbuild` advisory. A compatible lockfile update resolved `cross-spawn`. `zod@3.25.x` remains flagged for unbounded issue accumulation on large invalid arrays. The API now rejects bodies or queries with arrays over 1,000 elements, excessive nesting or more than 10,000 visited nodes before Zod parsing; the JSON body limit remains 100 KB. This is an application boundary mitigation, not a patched Zod package. Upgrade to a patched Zod 4 release requires a planned schema migration and regression testing. The remaining low `esbuild` advisory is in the Node 20-compatible `tsup` build tool's development dependency; `tsup@9` was evaluated but requires Node 22 and was not retained. Do not expose a development server to untrusted networks.

How JobSetu protects accounts, data and secrets, what operators must do, and what is still open. Test evidence and the list of findings are in `docs/QA_REPORT.md`. This guide describes the design and the operator responsibilities; it does not claim the system has been independently audited or penetration tested.

---

## 1. Immediate action: a credential was present in a committed file

`apps/api/.env.example` contained a MongoDB Atlas connection string with a username and password. That file is meant to be committed, so the credential must be treated as **exposed**.

**[operator] Do now:**

1. In MongoDB Atlas, delete that database user, or change its password. Create a new user for each environment (§3.1).
2. Search your repository history and any shared copies of the file for the same string and remove it. The repository had no commits when this audit ran, so check the remote copy too.
3. Confirm no other service uses the old password.

The file has been replaced with a placeholder (`mongodb+srv://<user>:<password>@<cluster>.mongodb.net/...`). The local `apps/api/.env` is git-ignored and was not changed.

---

## 2. Controls in place

| Area | Control | Where |
|---|---|---|
| Passwords | bcrypt, cost 12 (10 to 15 allowed); length 8 to 72 | `utils/password.ts` |
| Sessions | Access token 15 minutes; refresh token 7 days, rotated on every use; reuse of a rotated token revokes the whole family | `services/auth.service.ts`, `services/session.service.ts` |
| Cookies | `HttpOnly`; `Secure` and `SameSite=None` in production; refresh cookie limited to `/api/v1/auth`; no `Domain` attribute unless set | `config/security.ts` |
| Logout | Revokes the refresh token; logout-all revokes every session | `services/auth.service.ts` |
| Account lockout | 5 failed sign-ins lock the account for 15 minutes; unknown emails take the same time | `services/auth.service.ts` |
| Suspension | Suspended accounts cannot sign in, and their tokens stop working on the next request | `middleware/authenticate.ts` |
| Password reset | Token is random, stored as a SHA-256 hash, expires after 60 minutes, single-use; all sessions end; response does not reveal whether the email exists | `services/auth.service.ts` |
| Email verification | Same token storage; expires; single-use | `services/auth.service.ts` |
| Authorisation | Staff role and permissions are reloaded from the database on every request; the token's permission list is not trusted | `middleware/authenticate.ts` |
| Employer isolation | Every company route checks membership; a non-member gets 404 | `middleware/company-access.ts` |
| Input | Zod schemas on every route; unknown fields are dropped (mass assignment); body limit 100 KB | `middleware/validate.ts`, `packages/shared/src/schemas` |
| NoSQL injection | Operator objects (`$ne` and similar) fail schema validation in bodies and query strings | schemas; tested in `security-http.test.ts` |
| XSS | No HTML rendering of user content; article bodies are plain text; no `innerHTML` in the web app | `packages/shared/src/schemas/content.ts` |
| CSRF | Unsafe requests from an `Origin` not in `CORS_ORIGINS` are refused | `middleware/csrf.ts` |
| CORS | Allow-list only, with credentials; no wildcard | `config/security.ts` |
| Headers (API) | helmet: `default-src 'none'` CSP, `nosniff`, HSTS, no `X-Powered-By` | `app.ts` |
| Headers (web) | HSTS, `X-Frame-Options: DENY`, `nosniff`, referrer policy, Permissions-Policy | `apps/web/vercel.json` |
| Outbound requests (SSRF) | Feeds and application-link checks: https only; no credentials; no local or internal names; every resolved address must be public; redirects re-checked | `utils/outbound-url.ts` |
| Open redirect | OAuth `next` accepts only relative paths | `controllers/auth.controller.ts` |
| CSV export | Cells starting with `= + - @` or a tab are prefixed to block formula injection | `utils/csv.ts` |
| Rate limits | Global; sign-in and account actions; job reports, applications and events; search and listing | `middleware/rate-limit.ts` |
| Audit | Admin changes, role changes, suspensions, password resets and sign-in failures are recorded; sensitive keys are redacted before storage | `services/audit.service.ts`, `services/activity.service.ts` |
| Logging | JSON logs; cookies, authorization headers, passwords and tokens redacted; query strings removed from request URLs | `config/logger.ts`, `middleware/request-context.ts` |
| Production guards | The API refuses to start with development secrets, an in-memory database, missing Resend configuration, or insecure cookies | `config/env.ts` |
| Seed data | Demo data refuses to run in production; the production bootstrap creates no demo content | `db/seed.ts`, `db/bootstrap.ts` |

---

## 3. Operator responsibilities

### 3.1 Secrets
- Store `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `RESEND_API_KEY`, `GOOGLE_CLIENT_SECRET` and `SEED_ADMIN_PASSWORD` only in Render's environment (or the provider's secret store). Never in a committed file, a chat, a ticket or a `VITE_` variable.
- Use one set of credentials per environment. A development database user must not reach production data.
- Atlas user: `readWrite` on `jobsetu` only. Network access: the Render egress addresses, not `0.0.0.0/0`, once you have them.
- Rotate on suspicion of exposure, and on staff departure for anyone who had access to the variables. Rotating the JWT secrets signs every user out.
- Delete `SEED_ADMIN_PASSWORD` from Render after the first super admin is created (`docs/DEPLOYMENT_GUIDE.md` §7).

### 3.2 Administrators
- Give each person a named account with the narrowest role (`docs/ADMIN_GUIDE.md` §2). Share no logins.
- Remove or suspend accounts when people leave. Suspension ends sessions immediately.
- Review the audit log for role changes and suspensions regularly.
- Two-factor authentication for staff is **not implemented**. Until it is, protect staff email accounts with two-factor authentication at the email provider.

### 3.3 Backups
- Turn on Atlas continuous backup or a snapshot schedule, and test a restore before launch (`docs/DEPLOYMENT_GUIDE.md` §11).
- Backups contain personal data (names, emails, phone numbers, application records). Restrict who can restore them and where copies are stored.

### 3.4 Retention
Operational records expire automatically through TTL indexes. Current windows (from the model files):

| Data | Retained for |
|---|---|
| Job views | 90 days |
| Job events (views, apply clicks) | 180 days |
| Email logs | 90 days |
| Import runs | 180 days |
| Notification deliveries | 180 days |
| In-app notifications | 90 days |
| Account activity | 365 days |
| Company invitations | until they expire |
| Audit log | No automatic expiry (kept for accountability) |

Account deletion and a documented policy for personal data are not yet built in the console. Decide the policy with counsel before launch; the database enforces only the windows above.

### 3.5 Privacy
- GA4 is off unless `VITE_GA_MEASUREMENT_ID` is set. The site has no consent banner yet. Do not enable analytics until your privacy policy describes it and users can decline where the law requires.
- Personal data (names, emails, phone numbers) is stored in MongoDB. Exports from the console are CSV and should be handled as personal data: store them only where needed and delete them afterwards.

---

## 4. Reporting a vulnerability

Do not open a public issue for a suspected vulnerability. Send the details to the security contact your team publishes. Include the endpoint, the steps to reproduce, and the account type needed. Do not test against accounts that are not yours or against production data you do not own.

---

## 5. Known gaps

These are recorded in `docs/QA_REPORT.md` §2 and §7 with their status:

- The `zod` 3.x high advisory (GHSA-mrhx-c7xc-m3w5). Planned upgrade to zod 4.
- Access tokens remain valid for up to 15 minutes after logout (refresh tokens are revoked immediately).
- No Content-Security-Policy on the web app.
- Requests without an `Origin` header are not refused by the CSRF check.
- The DNS check for outbound requests is not pinned to the checked address.
- No two-factor authentication for staff.
- No file upload endpoints exist; upload validation must be built with the feature.
