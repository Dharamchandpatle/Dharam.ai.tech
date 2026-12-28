# Admin workflow guide

## Accounts and access

| Account | Where it works | What it can do |
| --- | --- | --- |
| Job seeker | Public site and job-seeker workspace | Save jobs, receive alerts and track applications. The public directory can be browsed without an account. |
| Employer | Employer portal | Work inside companies where the account has membership. The company role governs submissions, profile edits, team management and company activity. |
| Staff member | Admin console | Work in the modules allowed by the account’s assigned role. |
| Administrator | Admin console | A staff role with broader access. Actions still require the corresponding permission. |
| Super Admin | Admin console and operator recovery workflows | Full access through the locked Super Admin role. The system protects the last active Super Admin. |

People & Access lists job seekers and staff separately. Job-seeker records have **Active**, **Pending verification**, and **Suspended** states. Pending accounts are inactive while they wait for verification. There is no separate database status called Inactive. Email verification and account status have separate filters. Registration filters use Asia/Kolkata dates.

The job-seeker list shows account status, registration date and latest sign-in. The detail panel shows the recorded account activity, saved-job and alert counts, and preferences. User support actions require `user:manage`, exports require `user:export`, and status changes require `user:update`. Network and security events are available only with `audit_log:read` and display masked network information. Passwords, tokens and raw network addresses are excluded.

### Staff & Roles

A Super Admin invites a staff member and assigns a starting role. The staff account starts pending. The invitation email uses a single-use password setup link, and completing it activates the account. Role changes and suspension revoke access, and staff cannot change their own role or suspend themselves. A Super Admin is required to grant or remove the Super Admin role. The role is locked in the permissions matrix. Staff managers can only manage accounts within their own authority, and role managers cannot grant permissions they do not hold. The last-active-Super-Admin check also applies to concurrent changes.

## Review queues

| Queue | Record and entry point | Why it needs review |
| --- | --- | --- |
| Job submissions | `JobSubmission` in Review Queue → Job submissions | An employer, guest or job-seeker submission needs staff to check its job details and application destination before publication. |
| Universal AI drafts | `AiImportSession` in Universal AI Importer, then the saved `Job` in Job Management | Imported fields may be missing, uncertain, duplicated or invalid. The saved job requires approval before publication. |
| Company reports | `Report` in Review Queue → Company reports | A reader reported an issue with the public company profile. |
| Content reports | `Report` in Review Queue → Content reports | A reader reported a job or article. |
| Company verification | Verification fields on `Company` in Company Verification | An employer requested an identity check with official contact and website evidence. |
| Site content | `CmsEntry` in CMS Overview and its document editors | An edited navigation item, site page or other site section has a draft waiting for editorial review. Articles use their own draft and publishing workflow. |

### Job submissions

1. An employer opens a company workspace, saves a draft, and submits it when the validation checks pass. The form checks the listing details, taxonomy, application method, deadline and stated pay. Employer access is scoped to company membership.
2. A staff member with `submission:read` opens the submission, checks the submitted fields and follows the application source link when there is one. An application link is the available source on existing submissions. The model has no separate uploaded source attachment.
3. Staff with `submission:approve` can start the review, approve, request changes, or reject. Approval links the submission to a company and keeps it private. Rejection requires a reason. Requests for changes return the submission to its employer with instructions.
4. The employer opens the returned submission with the saved values, makes corrections and resubmits. Staff can compare the changed fields with the earlier reviewed version. For a rejection, the employer creates a corrected draft linked to the rejected submission. The original reason, reviewer, date and history remain available. Guest and job-seeker submissions have no authenticated correction flow.
5. A staff member with `job:publish` and submission read access publishes an approved submission. Publication creates and links its public job in one transaction. Repeated publication attempts are rejected. The employer receives the configured publication email after the decision is saved.

The submission detail shows the latest reviewer and decision plus the available audit history. Draft, Pending Review, Under Review, Changes Requested, Approved, Rejected and Published describe the submission. Once a job is published, the linked job separately tracks whether it is live, paused, closed or expired.

### Universal AI Importer

Import history shows intake type and processing status. Review shows extracted evidence, missing fields, duplicate warnings and validation errors. Open an existing session from Import History, or follow **Open import session** from an AI-imported job. Source access follows the import permissions and session ownership rules. The original upload or intake record can expire according to the configured retention period.

Saving an imported job creates a staff draft. Staff can edit it, submit it for review, approve it with `job:approve`, and publish with `job:publish`. If staff edit an approved job subject to review before publication, it returns to draft and any scheduled publication is cleared. Manual job entry and legacy spreadsheet staging retain their own source labels and entry points.

### Company reports and verification

Company reports show the affected page, report reason, submitted evidence, assigned moderator and investigation history. Staff with `report:update` can assign, add an internal note, request a correction, resolve or dismiss. Resolution and dismissal require notes. The report action itself does not suspend, archive or verify a company.

An authorized company owner submits verification with an official email and its website. The request is private while it waits for review. Staff with `company:read` can view the queue, and staff with `company:manage` can see full official contact details and approve or reject. Approval publishes the company’s verified badge and confirmed website. Rejection requires a written reason, and the owner can submit new evidence. Review decisions keep the reviewer and timestamp.

### Site content

Navigation ordering, desktop and mobile draft preview, version snapshots, editor attribution, and durable CMS scheduling are documented in the [CMS routes and publishing guide](CMS_PUBLISHING_GUIDE.md).

CMS document editors use Draft → Review → Approved → Published. With `setting:configure`, staff can request changes and return the document to draft with an audit note. The current live version stays public while a draft is being reviewed. Publishing is a separate action and requires an approved version. The editor lists published revisions, and CMS audit history is available with `audit_log:read`.

Articles use the Articles workspace and its article-specific permissions. An authorized publisher can publish a draft, schedule publication, unpublish or archive it. The generic CMS document states do not apply to articles.

## Employer Management pages

| Page | Purpose and data | Access and actions | Public website relationship |
| --- | --- | --- | --- |
| All employers | Employer accounts and active `CompanyMember` links. Shows designation, registration, review date and sign-in history where recorded. | `employer:read` to view. `employer:manage` to approve, reject pending applications, suspend active accounts or reactivate eligible accounts. Filter by status, verified email, name or company entered at sign-up. | Account status governs portal access. The signup company name is separate from a membership or a public company record. |
| Employer applications | The same list filtered to pending employer accounts. | Eligible approvals require verified email. Rejections require a reason and stay in the rejected filter. | An approved account is distinct from a verified company or published job. |
| Company verification | Current verification requests and previous decisions on company profiles. | `company:read` to view, `company:manage` to decide. Links to the public profile and to company reports. | Approval sets the verified badge. Rejection leaves the profile unverified. |
| Employer job submissions | The shared job-submission queue filtered to `submittedBy.kind = Employer`. | `submission:read` to view, `submission:approve` to review, and `job:publish` to publish an approval. | Only the separate publishing action creates the public job. |
| Employer activity | Security events recorded in `AccountActivity` for Employer accounts. A row in Employers can open the history for that account. | `audit_log:read` to view. Filter by account and event type. | Activity is internal. It is separate from public job engagement and company workspace activity. |

Employer accounts may have several company memberships or none. The public company directory shows company profiles and their published opportunities. The employer workspace also provides company profile edits, role-scoped listings, team membership and invitations, and company activity. Company members can pause, resume or close linked jobs only with the relevant company permissions. Suspending an employer account does not automatically close jobs or alter company verification.

## Data and rollout

Security grants, staff session revocation, audit limitations and deployment responsibilities are summarized in the [Admin security guide](ADMIN_SECURITY_GUIDE.md).

The workflow uses the existing submission, job, report, company, account, role and audit models. New optional fields preserve the actual submission time, the previous submission or reviewed field snapshot, and company verification evidence and decision notes. Existing records use their original dates and notes where newer fields are absent. No backfill or index migration is required.

API clients that formerly published by sending `decision: approve` now send an explicit `POST /api/v1/admin/submissions/:id/publish` after approval. The review and publishing permissions are checked separately. Older records already marked published remain linked to their jobs.
