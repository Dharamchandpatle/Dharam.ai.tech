# Admin security guide

This guide describes the current Admin Dashboard security boundaries. It is based on repository routes, models and automated tests; it is not a penetration test or a claim about the deployed environment.

## Sign-in and sessions

- Staff use the separate `Admin` account model. Passwords are hashed; sessions use short-lived access tokens and rotating refresh tokens in HTTP-only cookies.
- Staff two-factor enrollment, challenge and recovery are **not implemented**. Until that ships, require MFA on staff email accounts and use named staff accounts.
- Failed sign-ins and successful staff sign-ins are recorded in the audit trail. Login alert email depends on configured mail delivery and is not proven by local tests.
- Logging out revokes the refresh session; an already-issued access token may remain usable until its short expiry. Administrative staff session revocation increments the account credential version and ends staff access on the next request.
- Role/status changes and suspension revoke staff credentials. Administrators cannot remove the last active Super Admin; this check is covered by isolated concurrency tests.

## Permissions

Frontend route and action visibility is a convenience only. The API reloads current staff role grants and enforces the required permission on each request. Assign only grants the acting administrator is allowed to manage. Publication, content restoration, import approval, job publication, account suspension, audit export and system operations have distinct permission checks.

## Sensitive actions and audit

The audit log records staff decisions and changes with actor, resource, timestamps and request context where supplied. Sensitive values are redacted before storage. Audit persistence is currently best effort: if MongoDB rejects an audit insert, the business operation is not rolled back. Operators should monitor server logs and investigate missing events. Audit records are append-only through the normal console, without automatic TTL expiry.

## Deployment requirements

- Keep MongoDB, JWT, Resend, Google and Gemini credentials in the host secret store. Never put secrets in `VITE_` variables, Postman examples or committed files.
- Set distinct production JWT secrets, a least-privileged MongoDB user, production HTTPS/cookie settings, the exact allowed web origin, and a verified mail sender. See [API environment example](../apps/api/.env.example) and [Security Guide](SECURITY_GUIDE.md).
- Production uses MongoDB-backed task leases. The API server starts the scheduler; keep at least one healthy API worker connected to the configured database. Multiple replicas share MongoDB leases. Monitor the Admin Health task timestamps. A test database or in-memory MongoDB must never point to production records.
- `npm run verify` includes typecheck, ESLint, tests, builds and route checks. On Windows sandboxed workspaces the Vitest packages use `--configLoader runner`; use the repository scripts after this adjustment.

## Known gaps

- No staff 2FA workflow.
- Email login alerts and all production campaign delivery require a working provider; local fixture tests do not prove delivery.
- Per-device user logout revokes refresh access, but an already-issued access token can remain valid until expiry.
- Audit writes are best effort, so high-assurance deployments may require transactional/outbox-backed audit persistence.
- This audit did not exercise production Atlas data, hosted cookies, external mail, backups or live Gemini calls.
