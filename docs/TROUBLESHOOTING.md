# Troubleshooting

Symptoms, the cause the code points to, and the fix. Messages quoted here are the exact text the code produces. Start with the request id: every error response includes a `requestId`, and the API logs it, so you can find the matching log line in Render.

---

## 1. Startup

### The API exits immediately with `[env] Invalid environment configuration`
The process lists every problem, for example:

```
[env] Invalid environment configuration:
  - MONGODB_IN_MEMORY: Not allowed in production
  - RESEND_API_KEY: Required in production (verification and reset emails)
  - COOKIE_SECURE: Must be true in production
```

Fix each listed variable in the Render dashboard (`docs/DEPLOYMENT_GUIDE.md` §4.1). The API will not start with development secrets, an in-memory database or insecure cookies in production. This is deliberate.

Other messages you may see:
- `MONGODB_URI`: startup validation runs before connecting. On Render, confirm the existing Atlas `mongodb+srv://` URI contains `/DharamAiTech` before the query string, with percent-encoded credentials and TLS verification enabled. See [production Atlas setup](PRODUCTION_DEPLOYMENT_GUIDE.md#1-prepare-mongodb-atlas).
- `Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI together (or none)`: set all three or remove all three.
- `JWT_ACCESS_SECRET: Set a strong secret in production`: the value starts with the development secret. Let Render generate one.

### Warning: `Using built-in development JWT secrets`
You are running without `JWT_*_SECRET` set. Run `npm run setup` locally. In production this warning cannot appear, because the variables are required.

### `/health/ready` returns 503 or Render marks the deploy as failed
The API cannot reach MongoDB. Check, in order:
1. `MONGODB_URI` is the Atlas `mongodb+srv://` URI for `DharamAiTech`, with reserved characters in credentials percent-encoded.
2. The Atlas database user exists and has `readWrite` on `DharamAiTech`.
3. Atlas **Network Access** allows the Render egress addresses for your region. Atlas refuses connections from addresses not on its list, and the error appears only in the API logs as a server selection timeout.
4. The cluster is not paused (M0 clusters pause when idle).

### Deploy fails at the pre-deploy step (`sync-indexes.js`)
Index sync failed. Read the Render log for the error. Common causes: a unique index that cannot be built because existing data has duplicates, or no database connection (see above). Fix the data or the connection and redeploy; the old version keeps serving until the new one is healthy.

### `bootstrap-cli.js` exits with code 2
`superAdmin.action: conflict`. A different super admin already exists, so the script refuses to create another from the environment. Create additional administrators in the admin console. Do not edit the database by hand to bypass this.

### `bootstrap-cli.js` reports `skipped`
No super admin exists and `SEED_ADMIN_EMAIL` or `SEED_ADMIN_PASSWORD` is missing or too short (12 characters minimum). Set both in Render and run the command again.

---

## 2. Sign-in and sessions

### Sign-in succeeds, then the user is signed out on the next page
The browser did not keep the cookies. Check:
- `CORS_ORIGINS` includes the exact web origin, scheme and host included. `https://example.in` and `https://www.example.in` are different origins.
- `COOKIE_SECURE=true` and the site is served over HTTPS on both the web app and the API. Browsers refuse `SameSite=None` cookies that are not `Secure`.
- `WEB_APP_URL` is the web origin. Browsers block cookies from third-party contexts in some privacy modes; test in a normal window.
- `TRUST_PROXY=1` on Render. Without it, the rate limiter and any IP-based checks see the proxy address instead of the client.

### `403 {"error":{"code":"FORBIDDEN","message":"Cross-site request blocked"}}`
The request has an `Origin` header that is not in `CORS_ORIGINS`. Add the origin to the variable and redeploy the API, or call the API from an allowed origin.

### `401 Session expired or invalid` after the account was active
- The access token expired (15 minutes). The web app refreshes it automatically; a client that does not refresh must call `POST /api/v1/auth/refresh`.
- The account was suspended. Check the People module.
- The refresh token was reused. Reusing a rotated token revokes the session family on purpose; sign in again.

### `429 Too many attempts`
The sign-in limit (`AUTH_RATE_LIMIT_MAX`, 20 per 15 minutes per client IP) was reached. Wait 15 minutes. If many real users behind one corporate or carrier NAT share an IP, raise the limit deliberately rather than removing it. Check `TRUST_PROXY` first: a wrong value makes every user look like one client.

### `429` with `Too many failed attempts. Try again in N minutes.`
Five failed sign-ins locked the account. It unlocks automatically. Confirm the user is the owner of the account before resetting the password.

### Password reset email arrives but the link says it is invalid
The link is single-use and expires after 60 minutes. Request a new one. A newer request invalidates an older one.

---

## 3. Email

### No verification or reset email arrives
1. Check the Render log for `Password reset email failed to send` or a Resend error. The reset request still returns the same response to the user, by design.
2. Confirm `RESEND_API_KEY` is a sending key for the production environment.
3. Confirm `MAIL_FROM` uses the verified domain. Resend rejects other senders.
4. Check the Resend dashboard for bounces or suppression (an address that bounced earlier is blocked).
5. Check the spam folder. Confirm SPF and DKIM are verified for the domain.

In the admin console, the email log shows what the API attempted to send.

---

## 4. Web app (Vercel)

### Refreshing any page other than the home page returns 404
The rewrite to `index.html` is missing. `apps/web/vercel.json` must be deployed with the project, and the project's Root Directory must be `apps/web`.

### `/robots.txt` or `/sitemap.xml` returns the website's HTML
The crawler routes are not wired to the API yet. Add the rewrites in `docs/SEO.md` §9.1, pointing at your API host. This is a known gap.

### The app loads but every request fails with a network error
`VITE_API_URL` was empty or wrong when the web app was **built**. Vite compiles it in, so changing it in Vercel requires a redeploy. Confirm the value in the built bundle or in the browser's network tab.

### Analytics does not record anything
`VITE_GA_MEASUREMENT_ID` must match `G-XXXXXXXX` and was set before the last build. Content blockers commonly stop GA4; test in a clean profile.

### A page shows an old title or description after navigation
Client-side navigation updates metadata after the script runs. Crawlers that do not execute JavaScript see the first HTML only. See `docs/SEO.md` §11.

---

## 5. Data

### A job shows as expired though its deadline is in the future
Dates are interpreted in India Standard Time. The last date to apply is compared to the start of the current day in IST. Check the stored `lastDateToApply` value in the admin console (the time shown there is local to the browser, so compare carefully).

### A job or company I deleted is still visible
Deletion is soft, and the public job page answers as gone. Sitemaps refresh within ten minutes, and public listing responses can be cached for up to a minute or two. If a page still shows the record after that, check its status and `isDeleted` in the admin console, and check whether a browser or CDN cache is involved.

### An import created duplicates or missed rows
Open the import run and its error CSV. Rows that fail validation are rejected with a reason, and possible duplicates are flagged for review rather than created silently. See `docs/JOB_IMPORT.md` for the rules.

### Seed or demo data appears in production
The seed command blocks `--demo` and `--reset` in production. The default seed and bootstrap create no companies, jobs or articles. If you see demo companies or jobs, check whether a development environment was connected to the production database. Restore a clean backup or remove the records by id, then record the incident.

---

## 6. Scheduled work

### Alerts, expiry or imports run twice
The scheduler runs inside the API process. Two API instances each run every task. Scale to one instance, or move the scheduler to a separate worker, before adding instances.

### Expired jobs stay visible for a while
The expiry sweep runs every `JOB_EXPIRY_INTERVAL_MINUTES` (default 60). Between sweeps, the public site already treats past-deadline jobs as expired; they are shown as expired, not open.

---

## 7. Local development

### `npm run dev` fails with a port in use
Another process is on port 4000 or 5173. Stop it, or start the API with `PORT=4001` and point `VITE_DEV_API_PROXY` at it.

### Tests or the dev API hang on startup
The in-memory database is downloading its binary on first use. Wait, then retry. If it fails, delete the `mongodb-memory-server` cache folder and retry with internet access.

### TypeScript errors after pulling changes
Run `npm install` at the repository root. The workspaces share `packages/shared`; a stale build of it can cause confusing errors.

### `npm run db:bootstrap` in development does nothing with the super admin
Set `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` and `MONGODB_IN_MEMORY=false` in the ignored `apps/api/.env` or the API's environment. `npm run db:seed` checks the persistent connection and returns a failure if it cannot provision the configured account.

---

## 8. Getting more information

- Render: the service's **Logs** tab shows the JSON log lines. Filter by `requestId`.
- Health: `GET /health` (process) and `GET /health/ready` (database).
- Database: Atlas **Metrics** and **Logs**.
- Audit: the admin console's audit log for what staff changed and when.

If none of this explains the problem, open an issue with the request id, the time, the endpoint and the steps taken. Do not include passwords, tokens or cookie values.
