# Super Admin setup

Use the same persistent MongoDB database for the API and the first staff account. Keep the database URI and seed password in the ignored `apps/api/.env` or the API host's secret store.

---

## 1. Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `SEED_ADMIN_EMAIL` | for provisioning and recovery | Staff email. The seed and sign-in both trim whitespace and lowercase it. |
| `SEED_ADMIN_PASSWORD` | for creation and rotation | At least 12 characters and at most 72 UTF-8 bytes. Stored as a bcrypt hash using `BCRYPT_SALT_ROUNDS` (default 12). |
| `SEED_ADMIN_NAME` | optional | Display name. Defaults to `Platform Admin`. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | optional aliases | These take precedence over the corresponding `SEED_ADMIN_*` values when set. |
| `MONGODB_URI` | yes | Use the same database as the API. For production, use the existing Atlas URI with `/DharamAiTech` before the query string. |
| `MONGODB_IN_MEMORY` | set to `false` | The seed and bootstrap commands require a persistent connection. Production rejects in-memory mode at startup. |
| `WEB_APP_URL`, `CORS_ORIGINS` | for browser sign-in and recovery | Set the web origin in `WEB_APP_URL`; if you specify `CORS_ORIGINS`, include that exact origin. |
| `RESEND_API_KEY`, `MAIL_FROM` | yes in production | Sends the reset email. `MAIL_FROM` must use a verified domain. |
| `COOKIE_SECURE` | yes in production | Must be `true`. The session cookies are `HttpOnly`; this makes them HTTPS-only. |

Remove the seed password after creation or rotation. Keep the configured email so a repeat run can identify the account.

---

## 2. How the account is created

From the repository root, run `npm run db:seed`. The command pings MongoDB and prints the selected database name before writing. On first setup it synchronizes roles and permissions, inserts missing system defaults, seeds reference taxonomy in empty collections, and creates the first Super Admin. Demo fixtures use a separate development-only command, `npm run db:seed -- --demo`.

| Situation | Result |
|---|---|
| First run with a valid email and password | `created`. The account is active and verified, with the `super_admin` role. |
| Repeat run for the same Super Admin | `unchanged`, or `repaired` when active status or verification needed updating. The original password is preserved. |
| Same Super Admin with `--rotate-password` | `password_rotated`. Password reset links and failed-login lockout are cleared, and existing access and refresh cookies stop working. |
| Matching staff account with another role, when no Super Admin exists | `--promote-existing --rotate-password` changes that account in place and returns `promoted`. Both flags are required. |
| Conflicting email, missing seed email, or invalid required values | `db:seed` exits with code 2 and prints the reason. Use the admin console to add staff when a different Super Admin already exists. |
| Invalid database configuration, connection failure, or write failure | Exit code 1. The command reports the failed stage without logging credentials. |

If MongoDB rejects the connection credentials, update the Atlas database-user credentials in `MONGODB_URI` before retrying. `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` control the JobSetu account created after the database connection succeeds.

### Exact commands

Source checkout, including development with a persistent database:

```bash
npm run db:seed
npm run db:seed -- --rotate-password
npm run db:seed -- --promote-existing --rotate-password
```

In Windows PowerShell, use `npm.cmd` for commands with flags so npm receives the `--` separator. For example, run `npm.cmd run db:seed -- --rotate-password`.

On a built Render deployment, run the equivalent from the API service shell:

```bash
node apps/api/dist/db/seed-cli.js
node apps/api/dist/db/seed-cli.js --rotate-password
node apps/api/dist/db/seed-cli.js --promote-existing --rotate-password
```

`db:bootstrap` also supports these account options. Use it when you want to initialize database defaults with optional staff provisioning.

---

## 3. Staff sign-in

- **URL:** `<web-origin>/admin/login`. The page shows "Staff sign in" and "For JobSetu team members only."
- **Fields:** email and password.
- **Calls:** `POST <api-origin>/api/v1/auth/login` with `accountType: "admin"`.
- **On success:** the API sets the `HttpOnly` session cookies and the browser opens `/admin`.
- **HTTP 401:** check that the running API was restarted after setting `MONGODB_IN_MEMORY=false` and that its URI selects the same cluster and database printed by `db:seed`. Then confirm the configured email and password, or explicitly rotate the password. The API uses the same message for an unknown staff email and an incorrect password.
- **Sign-in succeeds but the session disappears:** check that the frontend sends requests with cookies and points to the intended API (`VITE_API_URL`, or the Vite proxy locally). Keep `COOKIE_DOMAIN` unset unless your deployment needs a shared cookie domain. Use `COOKIE_SECURE=false` for local HTTP and `COOKIE_SECURE=true` for production HTTPS. If the web and API use unrelated domains, browser third-party cookie settings can affect sign-in.
- **Lockout:** five failed sign-ins lock the account for a short period. It unlocks by itself.
- **Rate limit:** 20 sign-in attempts per 15 minutes per client IP (`AUTH_RATE_LIMIT_MAX`).
- **Authorisation check:** every admin request reloads the staff account and its role from the database. A suspended, deleted or unroled account gets 401 or 403 on the next request, even with a valid token.

---

## 4. Forgot password

- **URL:** `<web-origin>/forgot-password?type=admin`, linked from the staff sign-in page.
- The response is the same whether or not the email has an account.
- If the account exists, an email with a reset link is sent. The link:
  - goes to `<web-origin>/reset-password?token=…&type=admin`;
  - is single-use;
  - expires after 60 minutes;
  - is replaced if you request another one.
- After a successful reset, all existing sessions are signed out and a confirmation email is sent.
- No password is ever sent by email.

---

## 5. Changing the password

Options, in order of preference:

1. **Forgot-password flow** (section 4). Works from the staff sign-in page.
2. **API change-password** (`POST /api/v1/auth/change-password` with `currentPassword` and `newPassword`). The endpoint accepts staff accounts and signs out every other session. The web app has a change-password form, but it is on the job seeker and employer account settings. The admin console does not expose it yet, so use this option only from a tool you control.
3. **Operator rotation**, when email is not working: set the seed password to the new value on the API host, run the `--rotate-password` command in section 2, then remove the seed password from the host.

---

## 6. Recovering access

Work through these in order.

1. **Forgot password.** Works when the email provider is sending. Check the spam folder first.
2. **Operator rotation.** Set the existing staff email and new seed password on the host. Use the recovery command in section 2 with the exact configured account.
3. **Wrong email on record.** The bootstrap never changes a Super Admin's email, and the admin console does not offer an email change for staff. If the recorded address is no longer reachable, escalate to whoever operates the database and follow your change-control process. Do not create a second Super Admin to get around this: the bootstrap refuses, and that refusal is deliberate.
4. **Suspended account.** Set the account status back to active from another administrator with `admin:manage`. The bootstrap also repairs status on a repeat run, but only when the bootstrap is run for that email.

Keep at least two people who can reach the Super Admin mailbox, or keep a second Super Admin account created through the admin console.

---

## 7. How Super Admin permissions work

- The `super_admin` role holds the wildcard permission `*:manage`. That grants every resource and action, including the ones added later.
- Authorisation is enforced on the server. The `perms` claim in the token is replaced on each request by the role's permissions from the database. The frontend only hides or shows controls; it never grants access.
- Modules the Super Admin reaches: Admin Dashboard, Jobs, Companies and verifications, Users, Employers and Staff, Articles, Hiring updates, Categories, Skills, Locations, Reports, Analytics, Notifications, Roles and Permissions, Audit logs, System settings, Email logs.
- Regular job seekers and employers receive 403 on every admin route (see `apps/api/tests/super-admin-access.test.ts`).
- The Super Admin is the only role that can permanently delete (purge) catalogue records (`tests/admin-catalog.test.ts`).

**Design note:** the staff sign-in page accepts any active staff account that has a role. It does not require the `super_admin` role. Other staff roles sign in on the same page and get only their own permissions. If you want sign-in itself to be limited to the Super Admin, that is a separate decision and would need a check in `apps/api/src/services/auth.service.ts`.

---

## 8. Verification

The following are covered by automated tests (`npm test -w @jobsetu/api`):

- `tests/bootstrap.test.ts` checks idempotent provisioning, explicit promotion, password rotation, lockout recovery, the wildcard permission, and audit entries.
- `tests/super-admin-access.test.ts` runs the seed CLI against the same named MongoDB test database used by the API. It checks bcrypt verification, repeated seeding, production's in-memory guard, sign-in, cookies, session retrieval, admin API access, job-seeker denial, and rejection of stale cookies after rotation.

Not covered by automated tests: the Staff sign-in page in a real browser, and the real database and email provider in production. Verify those after the first deployment (section 9).

---

## 9. First-deployment checklist

1. Set the seed email and password and the persistent database configuration on the API host.
2. Run `seed-cli.js`. Confirm the selected database name and the `[created]` result.
3. Remove the seed password from the host.
4. Open `<web-origin>/admin/login` and sign in. Confirm you land on `/admin`.
5. Trigger a forgot-password email and check that it arrives and the link works once.
6. Create named administrators for other people (`docs/ADMIN_GUIDE.md`). Do not share the Super Admin login.
