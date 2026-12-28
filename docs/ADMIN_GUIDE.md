# Admin guide

For the people who run JobSetu day to day: content, job listings, employers, submissions, reports, imports and staff. This guide covers each console module, the staff roles and permissions, the approval flows, and the rules that the server enforces whatever the screen shows.

The console is at `/admin`. Staff sign in at `/admin/login`, which is separate from the job-seeker and employer sign-in.

---

## 1. Principles

- **The server decides.** Every action is checked on the API against the signed-in staff member's role, and the role is reloaded from the database on each request. Hiding a button is only a convenience. A suspended account or a changed role takes effect on its next request.
- **Every change is recorded.** Create, update, status change, publish, approve, reject, role change, suspension and deletion each write an audit entry with the actor, the time, and before and after values. Audit entries cannot be edited or deleted from the console.
- **Deletion is soft.** Deleting a job, company, article or account hides it from the site and keeps the record. Restoring is possible from the database by a developer; the console does not provide it yet.
- **Nothing is invented.** The console shows what is stored. Demo data exists only in development (`docs/DEPLOYMENT_GUIDE.md` §7).

---

## 2. Staff roles

The six roles are defined in `apps/api/src/db/rbac.ts`. The role table is the authority. The permissions are `resource:action` keys, for example `job:publish`.

| Role | Intended for | What it can do | What it cannot do |
|---|---|---|---|
| **Super Admin** | One or two people who own the platform | Everything, including staff, roles and system settings | Nothing is restricted by role. The super admin role itself cannot be edited in the role matrix, and the last active super admin cannot be demoted or suspended |
| **Admin** | Operations lead | Runs day-to-day operations across jobs, companies, content, users and moderation | Manage staff, roles or system settings |
| **Job Manager** | Team that lists and verifies jobs | Creates, edits, approves submissions, publishes and expires jobs | Delete records; change settings |
| **Editor** | Content writers | Writes content and edits jobs | Publish articles or jobs; approve submissions; delete anything |
| **Moderator** | Trust and safety | Reviews reported listings, companies and job submissions; edits company details; approves or rejects submissions | Edit live jobs; verify companies |
| **Analyst** | Reporting | Reads jobs, companies and analytics, and exports them | Change any record |

Assign the narrowest role that does the job. Only a super admin can create or change staff accounts and roles.

**Creating staff.** Super admins add staff in *People & access*. The account owner sets their password through the invitation or reset link; the console does not show passwords.

**Suspending staff.** Suspending an account ends its sessions immediately. An admin cannot suspend a super admin. The last active super admin cannot be demoted or suspended. Analysts cannot suspend users.

---

## 3. Modules

The navigation shows only the modules your role can use. The API enforces the same permissions.

### 3.1 Dashboard
Counts from the database for jobs, submissions, reports and recent activity. Requires `analytics:read`, which every staff role has. There are no external analytics figures here.

### 3.2 Jobs
- **List and search** (`job:read`): filter by status, source and company. Expired and closed jobs are labelled as such.
- **Create** (`job:create`): add a listing directly. Required fields are validated on the server, and a deadline in the past is refused.
- **Edit** (`job:update`): change the structured fields. A published listing cannot be edited in place; duplicate it instead (`job:create`), which creates an unpublished copy with its own slug and cleared counters.
- **Feature** (`job:update`): mark a listing as featured.
- **Status** (`job:publish`, `job:delete`): publish, unpublish, close, expire or archive. Each transition is checked: for example, a job whose last date has passed cannot be published. Archiving needs `job:delete`, which Job Manager and Editor lack.
- **History**: every change, with the actor.
- **Bulk actions**: each job is processed on its own, so one failure does not stop the others. The result lists each job.

Verification: a job page shows the company's verified mark only when that company has been verified by staff (see §3.5). Jobs have no separate verified flag.

### 3.3 Submissions (review queue)
Employers submit listings for review (`docs/EMPLOYER_GUIDE.md`). Each submission goes through:

1. **Submitted**: waiting for review. Requires `submission:read`.
2. **Changes requested**: the reviewer writes a reason; the employer receives it by email and can resubmit. A reason is required.
3. **Approved**: the submission is ready for publication and stays private. Requires `submission:approve`.
4. **Published**: a publisher with `job:publish` creates and links the public job through a separate action. The employer is notified.
5. **Rejected**: a written reason is required and emailed to the employer. The employer can create a linked corrected draft.

Repeated or incompatible decisions return a conflict. A submission with no company needs a company selected during approval. See [Admin workflow guide](ADMIN_WORKFLOW_GUIDE.md#job-submissions).

### 3.4 Reports
Public reports of listings (`report:read`). Each report is triaged:

- **Resolve** or **dismiss** requires a note.
- **Close the listing** from a report needs `job:update`, which Moderator lacks. A super admin can resolve and close together; both actions are audited.

Reports are linked to the listing. Reporters who are not signed in appear with a masked email only.

### 3.5 Companies
- **List and edit** (`company:read`, `company:update`): details, logo, socials and visibility. A company's slug is unique; changing it leaves a redirect so old links keep working.
- **Create and delete** (`company:manage`): only roles with the manage permission. Deleting a company is a soft delete.
- **Verification** (`company:manage`, and the decision endpoints): a company is verified by staff after checking its website domain or documents. A free webmail address cannot verify a company. Rejections need a written reason.

### 3.6 Verification of companies
Verification is a staff decision. A company is verified only when a reviewer records a decision with a reason. The public site shows the verified mark only for those companies, and never for a company whose verification is still pending or was rejected.

### 3.7 Categories, skills and locations
Reference lists used by filters and job forms (`category`, `skill`, `location` resources). Deleting an item is refused while jobs still use it (draft, pending review, published or expired jobs), and the message names the number of jobs to move first.

### 3.8 Website content and navigation
Homepage, primary navigation, footer, branding, social settings, banners and static pages use versioned `CmsEntry` documents under **Content management**. Drafts stay private; publication updates the live snapshot after review and validation. Navigation preview, ordering, media references, previous versions and scheduling are documented in [`CMS_PUBLISHING_GUIDE.md`](CMS_PUBLISHING_GUIDE.md). The media library is at `/admin/content/media`.

### 3.9 Articles (CMS)
Hiring news, recruitment drives, government notices and career guidance (`article:*`).

- **Create and edit** (`article:create`, `article:update`): title, summary, category, tags, body text, a featured image address, and SEO fields. The body is plain text: paragraphs separated by a blank line. HTML is not rendered.
- **Publish** (`article:publish`): Editor can save drafts but cannot publish. Publishing a future date schedules the article; it becomes visible at that time.
- **Unpublish** returns an article to draft. **Archive** removes it from the site but keeps it in the list. **Delete** is a soft delete.
- **SEO**: an SEO title and meta description, a *keep out of search* switch, and an optional preferred address for copies published elsewhere.

Published revisions can be viewed and restored as a new draft. The audit log records content edits and decisions.

### 3.10 SEO
Read-only overview (`setting:read`): indexing state, sitemap counts, expired listings kept out of search, noindex articles, slug redirects, articles missing a description, duplicate article titles, and broken application links. The indexing switch and the landing-page threshold are system settings (`seo.indexing_enabled`, `seo.landing_min_jobs`) and are changed through the settings API by a super admin. See `docs/SEO.md`.

### 3.11 Imports
Feeds from partner sources and CSV or Excel uploads (`import:*`). The pipeline is:

1. **Fetch** the feed (https only; private and internal addresses refused).
2. **Validate** each row. Invalid rows are reported with reasons.
3. **Detect duplicates** against existing listings by application link, and by company, title and city. Possible duplicates are queued for a person to decide.
4. **Stage** the rows for review. Staged rows wait for approval (`import:approve`) before they become jobs.
5. **Schedule**: a source can run on a frequency; failures retry with back-off and stop after repeated failures, and the source is shown as unhealthy.

Import runs and their errors are downloadable as CSV. The CSV export neutralises spreadsheet formulas.

### 3.12 Notifications and campaigns
Delivery logs record queued and sent messages and failures. Alerts and deadline reminders are sent by the in-process scheduler (`ALERT_DISPATCH_INTERVAL_MINUTES`). Check the delivery log when a job seeker reports a missing alert.

### 3.13 Users and employers (People)
- **Job seekers and employers** (`user:*`, `employer:*`): view accounts, suspend and reactivate them. Suspension ends their sessions. Suspended accounts cannot sign in, and their existing access tokens stop working at the next request.
- **Staff** (super admin only): create, change roles, suspend.
- **Role matrix** (super admin only): the permissions of each role. The super admin role and the wildcard permission cannot be edited here. A manager cannot grant a permission it does not hold.

### 3.14 Audit log
Read-only (`audit_log:read`). Filter by resource and actor. Each entry shows the action, the record, the actor, the time, and the changed fields. Sensitive values such as passwords and tokens are redacted before storage.

### 3.15 Settings
Site-wide switches (`setting:read` to view, `setting:configure` to change): the announcement banner, community links, public submissions on or off, and the SEO switches. Only a super admin can change settings.

---

## 4. Approval and publication, end to end

| Item | Who creates it | Who approves | Result when approved |
|---|---|---|---|
| Employer listing | Employer (submission) | Reviewer (`submission:approve`), then publisher (`job:publish`) | Private approval, then live job linked to the submission |
| Imported listing | Import pipeline (staged) | Job Manager or Admin (`import:approve`) | Live job, with source attribution |
| Admin-created listing | Job Manager or Admin (`job:create`) | Publish is a separate step (`job:publish`) | Live job |
| Article | Editor (`article:create`) | Admin or Super Admin (`article:publish`) | Visible on the site at the publish time |
| Company verification | Employer request | Admin (`company:manage`) | Verified mark on company page and its jobs |

A live job is never edited in place from a submission. Changes go through a new submission or a duplicate.

---

## 5. Checks an admin should make regularly

- **Expired listings**: confirm none appear in search results as open. The job pages show "expired" and omit the apply action, but the listing should be closed if the employer has stopped recruiting.
- **Broken application links**: review the SEO overview's broken-links list and contact the employer.
- **Import health**: look for sources marked unhealthy and for duplicate-review queues that keep growing.
- **Audit log**: review staff role changes and suspensions weekly.
- **Staff accounts**: remove accounts of people who have left. Suspend first; deletion is for the database team.

---

## 6. Things the console does not do yet

- Two-factor authentication for staff.
- Revision history and a preview link for unpublished articles.
- Restoring a soft-deleted record from the console.
- Editing the SEO switches from the console (use the settings API).

See `docs/QA_REPORT.md` for the full list of known limitations.
