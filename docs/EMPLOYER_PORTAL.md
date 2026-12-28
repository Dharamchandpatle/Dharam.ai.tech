# Employer portal

The employer portal lets a company post roles to JobSetu. It is optional: job seekers and the public site never need it.
Employer accounts are separate from job-seeker accounts. They register at `/employer/register`, sign in with
`/login?type=employer`, and work inside `/employer`.

## Rules that the code enforces

1. **Staff publication.** Every employer listing goes through review. Staff approve the submission, and then a staff member with publishing access can make it a live `Job`.
2. **Verified email first.** An employer must verify their email before creating a company, inviting a teammate, or
   sending a listing for review. Signing in is allowed while unverified.
3. **Tenant isolation.** Every route under `/api/v1/employer/companies/:companyId` checks membership of that company
   first. A company the caller does not belong to returns the same 404 as a company that does not exist. Submissions,
   dashboards, activity and team lists are always filtered by company.
4. **Company roles.** Permissions apply only inside the company the person belongs to (see the matrix below).
5. **Changes to live listings.** Employers duplicate the listing, edit the copy and send it for review. Pausing or closing the original uses the separate listing action.
6. **Every change is audited.** Company activity and submission activity come from the audit log, filtered by company.

## Company roles

Defined in `packages/shared/src/constants/employer.ts`. The API and the portal read the same table.

| Permission | Owner | Recruiter | Hiring manager |
|---|---|---|---|
| Edit company profile | yes | no | no |
| Request verification | yes | no | no |
| Invite, change roles, remove members | yes | no | no |
| Create, edit and submit listings | yes | yes | yes (own drafts only) |
| Pause, resume and close live listings | yes | yes | no |
| View dashboard and engagement | yes | yes | yes |
| View company activity log | yes | yes | no |

Owners cannot change their own role or remove themselves, and a company must keep at least one owner.

## Submission lifecycle

Statuses (`SUBMISSION_STATUSES`):

- `draft`: being written. Editable.
- `submitted`: sent to review. Locked for the employer.
- `under_review`: a reviewer has started. Locked.
- `changes_requested`: the reviewer asked for changes. Editable again. The note is shown to the employer.
- `approved`: waiting for a staff member with publishing access. The listing remains private.
- `published`: a live `Job` exists and is linked to this submission.
- `rejected`: refused with a recorded reason. The original is kept. A corrected copy can be submitted as a new draft.
- `expired`: reserved in the schema. It is **not yet set automatically** when a linked job expires; the dashboard
  reports expired listings from the job record instead.

Transitions:

```
draft ──submit──▶ submitted ──(review)──▶ approved ──(publish)──▶ published
  ▲                  │  │
  │                  │  └──(admin reject)──▶ rejected
  │                  └──(admin request changes)──▶ changes_requested ──submit──▶ submitted
  └────────────────────────── duplicate creates a new draft from any submission
```

Submitting checks every required field at once and returns the full list of problems: description (50+ characters),
employment type, work mode, experience level, category, at least one location, at least one skill, an official
application URL or email, a deadline of today or later, minimum salary if the salary is published, and minimum
experience.

Listing actions on a published listing (permission in brackets): pause (`jobs:pause`), resume (`jobs:pause`, deadline
must still be in the future), close (`jobs:close`). Closed listings cannot be resumed.

## Company verification

1. The owner enters an official email address and the company website.
2. The email must be on the website's domain (subdomains allowed). Free-mail providers are refused.
3. The request is queued. Staff approve or reject it (`company:manage`). A rejection needs a written reason.
4. Only an approved request sets `isVerified`. Employers cannot set it through the profile.

## Notifications

Email only, through the mail provider and recorded in the delivery log:

- `submission_decision`: sent to the submitter when a listing is published, rejected or sent back for changes.
- `company_invite`: sent to an invitee with a single-use link that expires after 7 days.

Not yet implemented: in-app notifications for employers, and "expiring soon" reminders (this needs a scheduled job).

## Analytics

The dashboard counts come from aggregations scoped to one company. Engagement is the number of view and apply-click
events recorded for that company's jobs in the chosen period. Views are **not** de-duplicated per visitor; the platform
does not store visitor identities, and the figure is labelled as event counts. Apply clicks show that someone left for
the employer's link. They never show that an application was submitted.

## Paid and sponsored listings

Not implemented. The basic platform does not depend on payments, and no billing integration or package model exists yet.

## API

All routes are under `/api/v1/employer` and require an Employer session. Route permissions are declared in
`apps/api/src/routes/employer.routes.ts`.

| Method | Path | Permission |
|---|---|---|
| GET | `/companies` | any member |
| POST | `/companies` | verified email |
| POST | `/invites/accept` | verified email; invited address only |
| GET | `/companies/:companyId` | member |
| PATCH | `/companies/:companyId` | `profile:manage` |
| POST | `/companies/:companyId/verification` | `verification:request` |
| GET | `/companies/:companyId/members` | member |
| GET / POST | `/companies/:companyId/invites` | `members:manage` (POST also needs verified email) |
| DELETE | `/companies/:companyId/invites/:inviteId` | `members:manage` |
| PATCH / DELETE | `/companies/:companyId/members/:memberId` | `members:manage` |
| GET | `/companies/:companyId/activity` | `activity:read` |
| GET | `/companies/:companyId/dashboard` | `analytics:read` |
| GET / POST | `/companies/:companyId/submissions` | member / `jobs:create` |
| GET / PATCH | `/companies/:companyId/submissions/:id` | member / `jobs:edit` |
| POST | `/companies/:companyId/submissions/:id/submit` | `jobs:create` |
| POST | `/companies/:companyId/submissions/:id/duplicate` | `jobs:create` |
| GET | `/companies/:companyId/submissions/:id/activity` | member |
| POST | `/companies/:companyId/submissions/:id/listing` | `jobs:pause` or `jobs:close` (checked per action) |

Staff endpoints added for this portal:

- `GET /admin/company-verifications?status=requested`
- `POST /admin/company-verifications/:companyId/decision` with `{ decision: 'approve' | 'reject', note }`

## Migration

`npm run db:migrate` renames submissions stored as `pending` to `submitted`. Each step runs once and is recorded in the
`migrations` collection. A dry run is available with `-- --dry-run`.

## Known limits

- Logos and cover images are external https links. Uploads through Cloudinary are not implemented.
- Dashboard view counts are not de-duplicated.
- Expired submissions are not marked automatically.
- Employer reminders for expiring listings are not sent.
- The portal UI has been type-checked and built, but it has not been exercised in a browser in this environment. The API
  behaviour it relies on is covered by `apps/api/tests/employer-portal.test.ts`.
