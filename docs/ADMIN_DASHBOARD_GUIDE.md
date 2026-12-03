# Admin dashboard guide

Start the API and web app with `npm run dev`, then open `http://localhost:5173/admin/login`. Sign in with the existing staff account. The API runs at `http://localhost:4000/api/v1`. The staff console starts at `/admin`; authorization is checked by the API on every request. A denied module needs a role change by an authorized Super Admin, not a browser-side workaround.

## Daily operations

- `/admin`: live overview, pending work and quick actions. `/admin/analytics` and `/admin/analytics/website`: charts based on stored events.
- `/admin/jobs`: filter jobs, open a record, edit, preview, publish or archive it. `/admin/jobs/new`: create a job; confirm company, category, location, application URL and deadline before publishing. Published jobs appear under the public `/jobs` route. Drafts are private.
- `/admin/companies`, `/admin/companies/new`, `/admin/companies/:id`: create and maintain company records. `/admin/company-verifications`: review evidence before verification.
- `/admin/employers`: review employer accounts and submissions. `/admin/review`: resolve reports and approval queues.
- `/admin/people`, `/admin/people/:id`: inspect users, suspend or restore accounts with a reason. `/admin/staff/new`: Super Admin staff invitation. `/admin/sessions`: review your current staff sessions.
- `/admin/taxonomy/:entity`: categories, skills and locations. `/admin/imports`: source setup, run history and staged review. Confirm imported jobs before publication.
- `/admin/announcements`, `/admin/notifications`, `/admin/newsletter`: communications. `/admin/seo`, `/admin/seo/redirects`: metadata and redirects.
- `/admin/audit`: immutable action history and filters. CSV export requires `audit_log:export`. `/admin/health`: API, database mode and task status. `/admin/integrations`: configuration status. `/admin/backups`: archive inventory and read-only verification for Super Admin.

Mutations show success only after the API confirms them. If a page is empty, first clear filters, then check `/admin/health` and API logs using the response `requestId`. The API uses MongoDB; reload a page after a write to check persistence. For database setup, see `SUPER_ADMIN_SETUP.md` and `DEPLOYMENT_GUIDE.md`. Do not use the in-memory database when verifying persistence across restarts.
