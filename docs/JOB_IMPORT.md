# Job import and automation

This guide explains how an administrator adds, configures, tests and disables a job source, and how imported listings
are reviewed, verified and kept up to date. Everything here runs through the admin API under `/api/v1/admin/import`.
The web console exposes sources, upload, staged review, history and health under `/admin/imports`.

## Principles the engine enforces

- **Only permitted sources.** A source is a feed (CSV or JSON over https) that the platform has permission to use: an
  employer's own feed, an official career API, or an approved data provider. Every source declares the basis of that
  permission, the URL of its terms, and a contact. A source without these is refused.
- **No scraping.** The engine never loads web pages to pick out listings. It reads only declared feeds. It does not send
  credentials, follow logins, or try to get past bot protection. A feed that refuses us is reported as failing; nothing
  tries a second route.
- **Official application links are kept.** Every listing keeps the link to the employer's own application page. Candidates
  apply there.
- **Imports are never verified.** A successfully imported listing is `unverified`. Only a staff member can mark a listing
  `staff_verified`, and the record names who did it and when.
- **An unknown deadline is not an expired deadline.** A listing with no deadline stays open until someone closes it.

## Who can do what

| Permission | Lets the holder |
|---|---|
| `import:read` | see sources, runs, the review queue, the health dashboard and reports |
| `import:update` | add and change sources, run or test them, upload files, run the automation pass |
| `import:approve` | approve, reject or bulk-decide staged listings, and set verification |
| `job:create` | create a job by hand |

The Super Admin role holds every permission. The Admin role holds all import permissions. Analysts and editors hold none.

## Adding a source

`POST /api/v1/admin/import/sources`

```json
{
  "name": "Example Employer Careers Feed",
  "connectorType": "csv_url",
  "url": "https://feeds.employer.example/jobs.csv",
  "termsUrl": "https://employer.example/data-terms",
  "authorizationBasis": "Written data-sharing agreement with the employer, reference DSA-2026-14.",
  "contactEmail": "feeds@jobsetu.example",
  "frequencyMinutes": 1440,
  "windowStartHour": 1,
  "windowEndHour": 5,
  "rateLimitPerMinute": 2,
  "enabled": false,
  "publishPolicy": "on_approval",
  "fieldMap": {
    "sourceIdentifier": "job_id",
    "title": "job_title",
    "companyName": "employer",
    "description": "description",
    "city": "city",
    "jobType": "employment_type",
    "workMode": "work_mode",
    "experienceLevel": "experience",
    "salaryMin": "salary_min",
    "salaryMax": "salary_max",
    "salaryUnit": "salary_unit",
    "applyUrl": "apply_url",
    "deadline": "closing_date"
  },
  "defaults": { "sector": "private" }
}
```

Rules checked at creation:

- `url` and `termsUrl` must be https. Private, loopback and internal host names are refused, and so are addresses with a
  username or password.
- `authorizationBasis` must be at least 20 characters. Write the reference to the agreement.
- `fieldMap` maps platform fields to the column names in the feed. Only the fields listed in `IMPORT_FIELDS` can be mapped.
- A source is created **disabled**. Nothing is fetched until it is enabled.

The field names are listed in `packages/shared/src/constants/import.ts`.

## Testing a source before enabling it

`POST /api/v1/admin/import/sources/:id/test`

This reads the feed and returns a preview: the headers found, the first 20 rows as they would be staged, each row's
status and every problem found. **It writes nothing** to the review queue, and it works on a disabled source. Check the
preview for missing columns, unreadable salary units and wrong deadlines before you enable the source.

## Enabling, running and disabling

- Enable: `PATCH /import/sources/:id` with `{ "enabled": true }`. The next run is scheduled immediately.
- Run now: `POST /import/sources/:id/run`. Requires the source to be enabled. A run respects the rate limit.
- Disable: `PATCH /import/sources/:id` with `{ "enabled": false }`. The source is removed from the schedule at once.
  Records it already staged stay in the review queue.

Scheduled runs happen every five minutes for any source that is due. A scheduled run only starts inside the source's
window (India time). A run outside the window is deferred to the next window opening.

## What happens in a run

1. The feed is downloaded, with a timeout and a size limit, following at most two redirects. Each redirect target passes
   the same checks as the original address.
2. Each row is mapped to platform fields and normalised: company names, titles, cities, employment types, work modes,
   experience levels, skills, salaries and deadlines.
3. Each row is validated. Errors block the row; warnings are shown but do not.
4. Each usable row is checked for duplicates:
   - **already_imported**: the same source record was imported before.
   - **same_application_url**: another live listing uses the same official application link.
   - **same_company_title_location**: another live listing has the same company, title and city. This is uncertain and is
     never merged automatically.
5. The row is stored in the review queue as `needs_review`, `duplicate_review` or `invalid`. A repeated run updates the
   same record. It never creates a second copy.
6. The run is logged with its counts and the first row errors. A downloadable CSV of every error is available.

### Salaries

A salary is converted to rupees a year only when its unit is known: year, month, week, day, hour or LPA. Days are
annualised as 260 working days, and hours as 2,080. An amount with no readable unit is an **error**, not a guess.

### Deadlines

- A readable date (`YYYY-MM-DD`, `DD/MM/YYYY`, or `15 Jun 2030`) means the listing is open until the end of that day in
  India time.
- An empty deadline is a warning. The listing is kept and is not treated as expired.
- A deadline already in the past is an error, so the listing cannot be published as open.

## Reviewing and approving

`GET /api/v1/admin/import/staged` lists the queue, filterable by status and source.

- `needs_review`: valid, no duplicate found. Approve or reject.
- `duplicate_review`: may already exist. Approving needs an explicit decision: `create` publishes a new listing, `skip`
  rejects it as the same job. An "already imported" record can only be skipped.
- `invalid`: cannot be approved. Fix the source row and run again.

`POST /staged/:id/approve` with an optional `companyId`. The company must already exist on the platform. If the company
name does not match exactly (ignoring case), the approval asks you to choose the company. Imports never create companies.
`POST /staged/bulk` approves or rejects up to 200 records, and each one is reported separately.

When a source's publish policy is `scheduled`, approval needs a `publishAt` date. The job is held as a draft until that
time, and the automation pass publishes it then, provided its deadline is still open.

Every approval, rejection and skip is recorded in the audit log with the approver's identity.

## What an imported listing records

Each job keeps:

- `source`: `import`, or `admin` for a listing created by hand.
- `attribution.sourceName`, `attribution.sourceIdentifier` (the source's own id), `attribution.sourceUrl` (the feed).
- `attribution.importedAt`, and `attribution.lastSeenInSourceAt` (the last time the source listed it).
- `attribution.editedBy` (whoever last approved or edited it).
- `attribution.verification` (`unverified` or `staff_verified`), with `verifiedBy` and `verifiedAt` once verified.
- `applyUrl` or `applyEmail`: the official place to apply.
- `attribution.applicationUrlStatus` and when it was last checked.

To verify a listing: `POST /api/v1/admin/import/jobs/:id/verification` with `{ "verified": true }`. This needs
`import:approve`. Set `false` to remove verification.

## Duplicate detection for manual listings

`POST /api/v1/admin/jobs` (needs `job:create`) runs the same checks. A listing that matches an existing one by application
link, or by company, title and city, is refused with the matches listed. Edits to a job update its duplicate keys, so the
keys never describe an older version.

## Automatic status changes

A background pass runs every ten minutes:

- **Expiry**: a published listing whose deadline has passed becomes `expired`. Listings without a deadline never expire
  this way.
- **Scheduled publishing**: a draft whose `publishAt` has arrived becomes `published`, unless its deadline has passed.
- **Archival**: an expired listing whose deadline passed more than 30 days ago becomes `archived`. Listings that expired
  without a deadline are not archived automatically.
- **Closing soon**: a count of live listings whose deadline falls within seven days, shown on the health dashboard.

The pass can also be run now: `POST /api/v1/admin/import/automation/run`.

## Application link health

Each live listing's official application link is checked about once a week with a HEAD request. Requests are spaced at
least one second apart per host. A link is marked **broken** only after two failed checks, so one slow response does not
raise an alarm. A server that refuses HEAD requests is recorded as inconclusive, not broken.

Broken links appear on the health dashboard: `GET /api/v1/admin/import/health`.

## Source health and reliability

Each source has a health state (`unknown`, `healthy`, `degraded`, `failing`) and a reliability score from 0 to 100, the
share of its last ten runs that succeeded without row errors.

## Failures and retries

A failed run is retried after 5, 15, 60 and then 240 minutes. After five failures in a row the source stops being
scheduled and waits for an administrator. Its health shows `failing`, and the error text is kept. Fix the feed, then run
the source manually. A successful run returns it to `healthy`.

## Uploading a CSV file

Use the template as a starting point: `GET /api/v1/admin/import/template.csv`.

1. `POST /import/upload/preview` with the CSV text and a field map. Returns what would be staged. Writes nothing.
2. `POST /import/upload/commit` with the same body. Stages the rows under an upload run, which keeps identifiers from
   different uploads apart.

Uploads are limited to 100 KB. A mapped column the file does not have is refused before any row is read. A row with the
wrong number of columns is reported with its line number.

## Limits

- The staff upload screen reads CSV and the first worksheet of an .xlsx file (100 KB file limit). Use the first row for column names. Preview the field mapping, correct errors and stage the batch for review. Older binary .xls files require conversion.
- **Only generic feed connectors exist** (`csv_url`, `json_url`, plus CSV upload). Partner-specific career APIs need their
  own connector, written against that partner's agreed contract.
- **Admin screens** for sources, upload, review, history and health are under `/admin/imports`.
- **Background work runs inside the API process.** A MongoDB task lease coordinates scheduled work across API workers.
- **Company matching is by exact name** (ignoring case). Near matches are never guessed.
- **Staged records are kept** until they are approved or rejected. Nothing purges them yet.
- **Notifications** about failing sources or broken links appear on the dashboard only. No email is sent.

## Endpoint summary

| Method | Path | Permission |
|---|---|---|
| GET / POST | `/import/sources` | `import:read` / `import:update` |
| GET / PATCH | `/import/sources/:id` | `import:read` / `import:update` |
| POST | `/import/sources/:id/test` | `import:import` |
| POST | `/import/sources/:id/run` | `import:import` |
| GET | `/import/runs`, `/import/runs/:id/errors.csv` | `import:read` |
| GET | `/import/staged` | `import:read` |
| POST | `/import/staged/:id/approve` | `import:approve` and `job:publish` |
| POST | `/import/staged/:id/reject` | `import:reject` |
| POST | `/import/staged/bulk` | `import:approve` and `job:publish` for approval, `import:reject` for rejection |
| POST | `/import/upload/preview`, `/import/upload/commit`, `/import/staged/:id/retry` | `import:import` |
| GET | `/import/template.csv` | `import:read` |
| GET | `/import/health` | `import:read` |
| POST | `/import/automation/run`, `/import/links/check` | `import:update` |
| POST | `/import/jobs/:id/verification` | `import:approve` |
| POST | `/jobs` (manual creation) | `job:create` |

All paths are under `/api/v1/admin`.

## Verification

The rules above are covered by tests:

- `tests/import-normalize.test.ts`: normalisation, validation, CSV parsing, feed safety.
- `tests/import-pipeline.test.ts`: runs, duplicate handling, approval, expiry, scheduled publishing, retries, windows,
  rate limits and link health.
- `tests/import-admin.test.ts`: permissions per role, source configuration checks, manual creation, uploads, verification
  and reports.

Each scheduled task acquires a MongoDB lease. Manual maintenance and link checks share the publishing task’s lease. Publishing an approved row also requires `job:publish`. Correct invalid mapped fields from the review queue and retry before approval. Staging and publication are separate operations.
