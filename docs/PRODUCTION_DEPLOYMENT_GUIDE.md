# DharamAiTech production deployment

The GitHub repository supplies both deployments. Render runs the Express API and scheduled jobs. Vercel serves the Vite application and its public SEO document function. MongoDB Atlas stores the application data, media, staff accounts and refresh sessions. Use `www.example.com` and `api.example.com` below as placeholders for domains under the same registrable domain you control.

## 1. Prepare MongoDB Atlas

1. Use the existing Atlas cluster and the `DharamAiTech` database. Back up that database and record the expected counts for staff accounts, jobs, companies and published CMS records before the cutover.
2. Create or reuse an Atlas database user with `readWrite` on that database. The Render pre-deploy step requires permission to create indexes. Add the IP ranges shown on the Render service's **Connect → Outbound** panel to the Atlas project's **Network Access** IP access list. Temporarily add the operator's IP if running a first-time bootstrap from a workstation.
3. Use Atlas **Connect → Drivers** to obtain the SRV connection string for the existing cluster. Replace the template's `/` before `?` with `/DharamAiTech`. Keep the Atlas query options and percent-encode reserved characters in credentials. Store the complete URI without quotes as `MONGODB_URI` in the Render dashboard. Production requires the exact database name in the path and TLS verification.

   ```text
   mongodb+srv://<user>:<encoded-password>@<atlas-host>/DharamAiTech?retryWrites=true&w=majority
   ```

4. For a move from another database, restore a verified backup into the intended Atlas database before switching traffic. A URI with a different database name points to a different set of collections and accounts. Leave `MONGODB_IN_MEMORY=false` and use the existing production secrets and credentials during cutover. [Render's Atlas setup](https://render.com/docs/connect-to-mongodb-atlas) · [Render outbound IP addresses](https://render.com/docs/outbound-ip-addresses)

## 2. Configure Render

After approval, link the GitHub repository and the intended release branch in Render. Use `render.yaml` at the repository root for a Blueprint, or apply its settings to the existing service. Reuse the existing service when its URL or domain is already in use. Automatic deploys are off in the Blueprint. The existing `starter` instance type and `singapore` region are preserved. Confirm the region, instance type and associated charges before applying the Blueprint.

- Web Service `jobsetu-api`, Node runtime, Node version `>=22.0.0 <23.0.0`, root directory `.` (repository root).
- Health check path `/health/ready`. Render supplies `PORT`, and the process binds to `0.0.0.0`.
- Apply the environment settings in section 4 before the first build is promoted.

**Build**

```sh
npm ci --include=dev --workspace @jobsetu/api --workspace @jobsetu/shared --include-workspace-root && npm run typecheck -w @jobsetu/api && npm run build -w @jobsetu/api
```

**Pre-deploy**

```sh
node apps/api/dist/db/sync-indexes.js --create-only
```

**Start**

```sh
node apps/api/dist/server.js
```

The pre-deploy command creates missing schema indexes and synchronizes system RBAC roles and permissions. If an existing index conflicts with the new schema, it stops the deployment so the operator can inspect the conflict. It leaves existing indexes in place. The shared TypeScript package is linked during install and bundled into the API by tsup. Render's paid web service supports pre-deploy commands and keeps the process available for scheduled work. [Render Blueprint specification](https://render.com/docs/blueprint-spec) · [Render deploys](https://render.com/docs/deploys)

## 3. Configure Vercel

After approval, import the same GitHub repository. Set **Root Directory** to `apps/web`, enable **Include source files outside of the Root Directory in the Build Step**, and select **Node.js 22.x** and the **Vite** framework preset. Set the **Production Branch** to the approved release branch. An existing connected Vercel project can deploy on pushes, so check its Git settings before pushing the release. Commit the root `package-lock.json` together with all workspace source changes.

`apps/web/vercel.json` supplies these project settings. Leave dashboard overrides aligned with the file.

- Install command `npm ci --include=dev --workspace @jobsetu/web --workspace @jobsetu/shared --include-workspace-root`.
- Build command `npm run build`, which runs `tsc -p tsconfig.app.json && vite build` in `apps/web`.
- Output directory `dist` relative to `apps/web`. Vercel serves it directly and invokes `api/document.ts` for public SEO paths. The browser bundle requires no start command.
- The Vercel function includes `dist/index.html`. Public detail and index routes, robots and sitemaps use the document function. The catch-all rewrite serves `index.html` for React Router URLs such as `/admin/jobs/ai-import` and `/dashboard/settings`.
- Set the Production `VITE_API_URL` before building. Configure Preview separately using staging domains, credentials and a staging API if authenticated previews are needed. [Vercel monorepo setup](https://vercel.com/docs/monorepos) · [Vercel monorepo settings](https://vercel.com/docs/monorepos/monorepo-faq) · [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)

## 4. Environment variables

### Frontend · Vercel

- **Required** `VITE_API_URL=https://api.example.com`. Use the HTTPS origin without `/api/v1`. The browser uses it for all API calls, media links and health checks. Redeploy Vercel after changing it.
- **Optional** `SEO_API_ORIGIN` overrides the document function's server-side API origin. It defaults to `VITE_API_URL`. Use a bare HTTPS origin.
- **Optional public metadata** `VITE_GA_MEASUREMENT_ID`, `VITE_GOOGLE_SITE_VERIFICATION`.
- **Local only** `VITE_DEV_API_PROXY` defaults to `http://localhost:4000`. A blank local `VITE_API_URL` uses Vite's `/api` and `/health` proxy. `PLAYWRIGHT_VITE_CACHE_DIR` can separate local fixture build caches.

### Backend · Render

Enter secrets in the Render environment UI and keep those values out of GitHub, Vercel and any `VITE_` variable. Production reads the process environment. The checked-in `.env.example` files are for local setup.

- **Required secrets** `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `RESEND_API_KEY`. Reuse the existing JWT pair for an existing service. On a new service, generate two separate random values of at least 32 characters. Run `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"` twice in a private terminal and store each result directly in Render.
- **Required origins and sender** Set `WEB_APP_URL` to the deployed frontend's HTTPS origin and `PUBLIC_API_ORIGIN=https://dharam-ai-tech.onrender.com` for the existing Render service. Set `MAIL_FROM` to a sender on the verified Resend domain, such as `DharamAiTech <no-reply@mail.example.com>`.
- **Set by the Blueprint** `NODE_ENV=production`, `NODE_VERSION` set to `>=22.0.0 <23.0.0`, `MONGOMS_DISABLE_POSTINSTALL=true`, `TRUST_PROXY=1`, `MONGODB_IN_MEMORY=false`, `MONGODB_AUTO_INDEX=false`, `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=lax`, `MAIL_TRANSPORT=resend`. `PORT` is provided by Render. `MONGOMS_DISABLE_POSTINSTALL` skips the development MongoDB binary download during dependency installation.
- **Optional access and deployment settings** `CORS_ORIGINS`, `COOKIE_DOMAIN`, `JWT_ACCESS_TTL` (15m), `JWT_REFRESH_TTL` (7d), `BCRYPT_SALT_ROUNDS` (12), `LOG_LEVEL` (info), `SERVICE_NAME` (jobsetu-api), `BACKUP_DIR` (operator archive inventory).
- **Optional account policies** `ALLOW_USER_REGISTRATION`, `ALLOW_EMPLOYER_REGISTRATION`, `REQUIRE_VERIFIED_JOBSEEKER_WORKSPACE`, `REQUIRE_STAFF_JOB_REVIEW`, `REQUIRE_APPROVED_EMPLOYER_SUBMISSIONS`.
- **Optional rate-limit and scheduler settings** `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX`, `SEARCH_RATE_LIMIT_MAX`, `JOB_EXPIRY_INTERVAL_MINUTES` (60), `ALERT_DISPATCH_INTERVAL_MINUTES` (15). For the two intervals, `0` disables the respective task.
- **Optional Upstash Redis** `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` together, using the REST credentials from the Upstash console. This shares API, sensitive-endpoint and search rate limits across instances. The API uses local rate limits if Upstash is absent or temporarily unreachable. `REDIS_URL` remains a legacy configuration indicator. Give staging its own Redis database or `SERVICE_NAME`. [Upstash TypeScript SDK](https://upstash.com/docs/redis/sdks/ts/getstarted)
- **Optional Google sign-in** Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` together. Set `GOOGLE_REDIRECT_URI` to `https://api.example.com/api/v1/auth/google/callback` and register that exact URL in Google Cloud Console.
- **Optional Gemini AI import** Set `AI_ENABLED=true`, `AI_PROVIDER=gemini`, `GEMINI_API_KEY`, and `AI_JOB_IMPORT_ENABLED=true` and/or `AI_COMPANY_IMPORT_ENABLED=true`. `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`. Additional options are `AI_SEO_GENERATION_ENABLED`, `AI_BULK_IMPORT_ENABLED`, `AI_AUTO_PUBLISH`, `AI_TIMEOUT_MS`, `AI_MAX_INPUT_CHARS`, `AI_MAX_OUTPUT_TOKENS`, `AI_MAX_RETRIES`, `AI_RATE_LIMIT_PER_MINUTE`, `AI_DAILY_REQUEST_LIMIT`. Start with bulk import and auto-publish flags off and use the staff review workflow. [Gemini model documentation](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite)
- **Optional Universal AI Importer** Set `AI_ENABLED=true`, `AI_UNIVERSAL_IMPORT_ENABLED=true` and `GEMINI_API_KEY` on Render. Universal inference uses the Gemini import models configured by `AI_IMPORT_FAST_MODEL` and `AI_IMPORT_SMART_MODEL`. The Render pre-deploy command installs the importer’s queue, cache and cleanup indexes and synchronizes `ai:universal_import`. Grant that permission and the relevant CMS permissions to the intended staff roles. Keep the Universal Importer off until the staging checks pass. [Universal AI Import](UNIVERSAL_AI_IMPORT_PLAN.md)
- **Optional alternate AI providers** `OPENAI_API_KEY` and `OPENAI_MODEL`, `ANTHROPIC_API_KEY` and `CLAUDE_MODEL`, or `OLLAMA_BASE_URL` and `OLLAMA_MODEL`, depending on `AI_PROVIDER`. A loopback Ollama URL on Render can only reach a process on that same service.
- **Cloudinary configuration** `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` are recognized and reported in the staff integrations page. CMS uploads and replacements currently persist in MongoDB. Cloudinary has no active media adapter in this release.
- **One-time database setup only** `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, or their `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME` aliases. `MONGODB_DB` is a local operator setting for the restore utility, not a runtime database selector.

In Resend, add the sending domain, publish the SPF and DKIM DNS records shown in its dashboard, and wait for verified status. Use a sending key scoped to the production domain. Validate email verification and password reset from a dedicated test mailbox after cutover. [Resend verified domains](https://resend.com/docs/dashboard/domains/introduction)

## 5. Preserve or initialize the Super Admin

For an existing database, sign in at `/admin/login` with the existing Super Admin account. Leave the seed variables unset and preserve the existing database URI and signing secrets. Keep any existing `COOKIE_DOMAIN` during a same-host deploy if clearing it would require migrating existing cookies. Moving to a different API hostname can require a fresh sign-in because the browser stores host-only cookies per host.

For a brand-new database, verify its name and set the one-time `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12 characters minimum and 72 UTF-8 bytes maximum) and optional `ADMIN_NAME` in a secure operator environment. On the built API service, run this once from the repository root via the Render shell:

```sh
node apps/api/dist/db/seed-cli.js
```

The command initializes system settings, reference taxonomy and RBAC, then creates the first Super Admin. Remove the provisioning password after successful sign-in. An existing account's password is preserved by this command. Keep recovery, demo and reset flags out of normal deploy steps.

## 6. Custom domains, CORS and cookies

1. Add `www.example.com` in **Vercel → Project → Settings → Domains** and enter the DNS record shown there. If the apex should redirect to `www`, add it and configure the redirect in Vercel.
2. Add `api.example.com` in **Render → Service → Settings → Custom Domains** and create the DNS record shown there. Wait for both providers to verify the domains and issue TLS certificates. [Vercel custom domains](https://vercel.com/docs/domains/set-up-custom-domain) · [Render custom domains](https://render.com/docs/custom-domains)
3. Set `WEB_APP_URL` to the canonical frontend, `PUBLIC_API_ORIGIN` and `VITE_API_URL` to the API hostname, and leave `CORS_ORIGINS` empty unless additional exact HTTPS origins must call the API. The canonical frontend is always allowed. The API sets credentialed CORS headers and rejects state-changing browser requests from unlisted origins. The browser sends requests with credentials included.
4. Use `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=lax` and a blank `COOKIE_DOMAIN` for new deployments. Access and refresh cookies are `HttpOnly`. The refresh cookie is scoped to `/api/v1/auth`. The HTTPS sibling domains share a site and keep the cookies first-party. Separate `vercel.app` and `onrender.com` domains are useful for public smoke tests. Authenticated traffic on those separate domains needs `COOKIE_SAME_SITE=none` and a browser that accepts third-party cookies. Use the sibling domains for production login.

## 7. Scheduled jobs and health checks

- `https://api.example.com/health` checks process liveness. `https://api.example.com/health/ready` and `https://api.example.com/api/v1/health` check MongoDB readiness (HTTP 200 when ready, 503 when degraded). The frontend exposes `/status` and authorized staff can see `/admin/health`.
- Render runs job expiry, alert and reminder dispatch, email delivery, announcements, imports, publishing and maintenance, and the weekly digest in the API process. MongoDB task leases coordinate overlapping instances during a deploy. Durable queues and last-run results stay in MongoDB. Shutdown stops new dispatch and gives in-flight work time to finish. After an interrupted task, its lease can take up to five minutes to expire before another instance can claim it.
- The selected Starter web service supports this in-process scheduler. Free Render web services sleep after inactivity, which can pause background work. Vercel functions serve public documents and do not schedule these tasks. [Render free instance limits](https://render.com/docs/free)

## 8. Post-deployment verification

1. Verify the correct Git commit in both host dashboards. Confirm the TLS certificates, the database name, and both health probes. Run the read-only smoke script from the repository root after setting `API_URL` and `WEB_URL` to the live HTTPS origins.

   ```sh
   API_URL=https://api.example.com WEB_URL=https://www.example.com npm run health
   ```

2. Open `/`, `/jobs`, a known job detail, `/companies`, a company detail and a published CMS page directly and reload each. Check `/robots.txt`, `/sitemap.xml` and its child sitemaps. Verify the canonical hostname and indexing policy. Confirm unpublished and protected content stays private.
3. Sign in as the existing Super Admin at `/admin/login`, reload a protected deep link, and confirm the session survives access-token expiry/refresh and an API restart with the same secrets. Sign out and confirm the protected page redirects to sign-in. Verify a user account cannot access staff endpoints.
4. Check `/admin/content/media`, CMS draft/preview, `/admin/jobs/ai-import` and `/admin/companies/ai-import` with synthetic or approved sample text. Confirm the provider status and generated draft, then discard the draft. Inspect `/admin/integrations`, `/admin/email-logs` and `/admin/health` for the expected provider settings, mail delivery and successful scheduler runs.
5. Compare database counts and spot-check existing records and staff permissions against the pre-cutover baseline. Use a controlled staging environment for destructive checks and publish/rollback exercises.
6. In staging, open `/admin/content/ai-importer` as an authorized staff member and test the configured Gemini connection. Publish a synthetic job from pasted text and one from a single screenshot after editing and approving each draft. Confirm two complementary screenshots produce one job with citations to both images. Review the positions in a multi-job PDF individually and check structured fields from a scan-only PDF against the original. Import a public job URL you control and verify the retrieval metadata. Import a workbook with unfamiliar headings, fix a validation error and bulk-save the reviewed rows as private drafts. Confirm that a staff member without the importer permission is denied access. In production, use approved sources and keep smoke records in draft. To disable intake during rollback, turn off `AI_UNIVERSAL_IMPORT_ENABLED` on Render and redeploy the API.

## 9. Universal AI Importer rollout

1. Build and deploy to staging with its own Atlas database and credentials. Keep feature flags disabled on production. The staging frontend uses its staging API origin. Allow at least 13 MB at any gateway in front of the API and preserve credentialed CORS for the CMS. Send uploads to the API origin configured by `VITE_API_URL`. Vercel's external rewrites have a 120-second timeout and are unnecessary for this path. [Vercel proxy limits](https://vercel.com/docs/limits#proxied-request-timeout)
2. Verify `/health/ready` and the additive pre-deploy index command. Run the staging API continuously on Render with the built PDF worker present. The API scheduler claims MongoDB work after returning intake responses. Keep enough RAM for multipart uploads and parser work. Local disk should be writable for platform or runtime scratch needs. The importer stages its own uploads in memory and MongoDB. [Render web services](https://render.com/docs/web-services)
3. Set `AI_ENABLED=true`, `AI_UNIVERSAL_IMPORT_ENABLED=true`, `GEMINI_API_KEY`, and the intended `AI_IMPORT_FAST_MODEL` and `AI_IMPORT_SMART_MODEL` on staging. Configure Upstash REST for shared rate limiting across replicas. Verify both model probes and run each workflow in the [operator guide](UNIVERSAL_AI_IMPORTER_GUIDE.md). Include actual large-PDF upload and deletion, URL retrieval, a queue recovery check, and public visibility against staging. Consult the [runtime limits](AI_CONFIGURATION.md) and [audit results](AI_TEST_REPORT.md).
4. After staging passes, deploy the same revision through the existing Render and Vercel projects. Preserve the existing Atlas database name, staff records, JWT secrets and admin credentials. Run the additive pre-deploy command through Render. Keep the feature disabled until API readiness and public read-only smoke checks pass, then enable it for the intended staff roles. Keep synthetic jobs on staging. Use `/admin/content/ai-importer/settings`, `/admin/content/ai-importer/usage` and `/admin/content/ai-importer/history` for post-release checks.
5. To disable intake, turn off `AI_UNIVERSAL_IMPORT_ENABLED` and redeploy with the existing Atlas and credentials. Allow in-flight work to settle or have staff cancel it before a planned rollback. The queued-source expiry protects abandoned payloads. Use the prior deployment for rollback if the existing CMS or public site regresses.

## 10. Troubleshooting

- **Workspace package or `tsc` missing** Verify `package-lock.json` is at the Git root, Render builds from `.`, Vercel builds from `apps/web` with outside source access enabled, and both installs include development dependencies. Use the documented npm commands and Node 22.
- **Index pre-deploy fails** Inspect the failing model and Atlas index definitions. A duplicate key can indicate existing data conflicts with a unique index. Review the specific index or data with a backup and approval before manually changing it. Serve the previous release while investigating.
- **Readiness fails or database is empty** Check the URI database path, credential encoding, database user permissions, Atlas network access and Render outbound addresses. Verify the application points to the same database as the previous service.
- **A public route returns 503 or a sitemap fails** Verify `VITE_API_URL` and any `SEO_API_ORIGIN` override point to a reachable API, the Vercel function includes `dist/index.html`, and the readiness endpoint is healthy. Check `/api/v1/seo/robots.txt` and `/api/v1/seo/sitemap.xml` on Render directly.
- **A deep link returns a host 404** Confirm `apps/web/vercel.json` was loaded and the active project root is `apps/web`. Check the function and SPA rewrite order against the committed file.
- **Login succeeds but reload signs out** Check that both public URLs are HTTPS under the same registrable domain, `Set-Cookie` has the expected `Secure` and `SameSite` attributes, the request includes credentials, and the exact frontend origin appears in `Access-Control-Allow-Origin`. Verify both JWT secrets are consistent across instances and that the Atlas sessions collection is reachable.
- **Email, rate limits or AI are degraded** Check verified Resend sender DNS and `/admin/email-logs`, the Upstash REST credential pair and Render logs, and the AI provider, model, flags, and quota. Verify live provider access from the deployed app using approved low-volume checks.
