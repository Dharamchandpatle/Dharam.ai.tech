# AI importer plan

## Foundation

The API uses a provider contract for one cancellable structured generation attempt. Gemini is the default, with selectable OpenAI, Claude and Ollama adapters. The service checks the actor's operation-specific RBAC grant and feature flag, reserves shared MongoDB usage capacity, and sends the pasted text as a serialized data field separate from server-owned instructions. The model returns a candidate JSON result. The service parses it and validates it with the caller's Zod schema.

Providers receive a schema and text. They have no command execution, tool configuration, catalog credentials or database handle. The API itself writes quota reservations and usage metadata. The current public and admin import routes continue running through their existing application logic.

The foundation can be verified with the authenticated status and connection-test endpoints described in [AI Configuration](AI_CONFIGURATION.md).

## Implemented job extraction

`POST /api/v1/admin/ai/jobs/extract` takes a single pasted hiring post and returns a review packet. An authenticated staff member needs `ai:extract_job` and `job:create` for a new job, or `ai:extract_job`, `job:read` and `job:update` for an existing job. The API environment needs both `AI_ENABLED=true` and `AI_JOB_IMPORT_ENABLED=true`. Requesting SEO suggestions requires `ai:generate_seo` and `AI_SEO_GENERATION_ENABLED=true`.

Use the normal admin session, JSON content type and allowed origin. Only `text` is required. The following request shows the optional fields.

```json
{
  "text": "Reporting Analyst at Acme Data\nFull-time, hybrid, 2 to 4 years\nLocation: Bangalore, Karnataka, India\nApply: https://careers.example.org/jobs/reporting-analyst",
  "sourceUrl": "https://news.example.org/hiring/reporting-analyst",
  "companyId": "665055c595daf97e7ef13907",
  "existingJobId": "665055c595daf97e7ef13908",
  "includeSeo": true
}
```

`companyId` is the staff member's selected company. `existingJobId` returns the edit target and excludes it from duplicate results. Both IDs must identify existing non-deleted records. A conflicting company or source URL is flagged. The source URL is optional provenance and is never fetched.

The API returns HTTP 200 using the standard `{ success, data, requestId }` envelope. The review packet contains these fields.

- `importId`, `provider` and `model` identify the extraction attempt. `importId` is null if the metadata history write fails.
- `form` is a partial draft for the existing admin create form. Unavailable or invalid required fields are omitted. Application URL, application email, source URL, deadline and openings can be null. `completeness` returns `requiredFields`, `complete`, `total`, `percent` and `missingRequired` from the actual draft-create schema. An application link or email is required for publishing and is reported separately. The percentage describes draft fields, not publication readiness.
- `fields` includes company name, title, job and employment type, category, industry, sector, places, work mode, experience, graduation batches, education, qualifications, branches, required and preferred skills, salary, stipend, internship duration, openings, description, about company, responsibilities, eligibility, benefits, selection process, application instructions, application URL and email, official source URL, deadline and posting date. Each field contains `value`, `status`, `evidence` and `needsReview`. Missing scalars are null and missing lists are empty. Status is `extracted`, `inferred`, `missing` or `manually_edited`. Staff-selected company IDs and source URLs have manual provenance. Derived experience tiers have inferred provenance.
- `matches` includes company, category, locations, required skills and preferred skills. Each match has `input`, `status`, `selected` and `candidates`. Status is `matched`, `ambiguous`, `possible` or `unmatched`. A location candidate can include its stored country, state and type. Ambiguous taxonomy matches remain unselected.
- `duplicates` lists possible existing jobs by `jobId`, title, company, slug, status and `reasons`. Signals include a shared normalized application URL, company/title/location overlap, and company/title matches with a missing location. The application URL normalization follows the existing importer and ignores query and fragment values, so a shared application portal can also trigger review.
- `warnings` lists `{ field, code, message }` for ambiguous or unsupported values, invalid form fields, missing application contacts, expired deadlines, context conflicts and duplicate hints.
- `reviewOnly` includes preferred skill IDs, the source posting date and possible government notification fields. Employment wording, internship duration, branches, preferred qualifications, application instructions and other source details stay in `fields` for review where the current admin form has no equivalent field. The listing's own `postedAt` still comes from the publication workflow. An explicit internship stipend can supply the existing salary field when the post gives no salary.
- `seo` is null unless requested and a valid title is available. Suggestions include `metaTitle`, `metaDescription` and a slug candidate that is checked for current conflicts. They come from the verified title and company context without an additional model request.
- `existingJob` identifies the selected edit target and summarizes its saved title, company, type, work mode, level, slug and status. Extracted fields are presented separately for review.

The model returns evidence quotes. The API verifies them against the redacted post, normalizes the facts, and resolves existing catalog records. Ambiguous amounts and dates are left for review. A stated pay range can be returned with a null currency or period, but the form salary needs both. Date-only deadlines use end of day in India time, while date-only source posting dates use the start of that day. Instruction-like lines are excluded. Email addresses and likely phone numbers are redacted before inference. A clearly labeled application email can be returned without sending it to the provider.

The `aijobextractions` history collection retains attempt metadata for 30 days, including IDs, counts and warning codes. The staff audit trail records an `ai.job_extract` entry. Raw posts, URLs, evidence, generated copy and contact details are excluded from both. Catalog creation, draft saving and publishing use separate staff actions. Matching extraction requests share a MongoDB lease so only one can invoke the provider at a time.

A title-only post produces a response like this excerpt. Other keys in the review packet are present in the full response.

```json
{
  "success": true,
  "data": {
    "form": { "title": "Reporting Analyst", "applyUrl": null, "applyEmail": null },
    "fields": {
      "title": {
        "value": "Reporting Analyst",
        "status": "extracted",
        "evidence": ["Reporting Analyst"],
        "needsReview": false
      },
      "jobType": { "value": null, "status": "missing", "evidence": [], "needsReview": false }
    },
    "warnings": [
      {
        "field": "applyUrl",
        "code": "application_contact_missing",
        "message": "Add an application URL or email before publishing."
      }
    ],
    "completeness": {
      "requiredFields": ["title", "description", "companyId", "jobType", "workMode", "experienceLevel"],
      "complete": 1,
      "total": 6,
      "percent": 17,
      "missingRequired": ["description", "companyId", "jobType", "workMode", "experienceLevel"]
    }
  }
}
```

Invalid request fields return 422, text over the configured limit returns 413, missing edit targets return 404, and permission failures return 401 or 403. Provider, timeout, quota and malformed-model-output errors use the shared [AI service error codes](AI_CONFIGURATION.md#admin-endpoints).

## Admin job importer

Open **Jobs → AI Smart Import** at `/admin/jobs/ai-import`, or select **AI Auto-Fill** on `/admin/jobs/new`. Both entry points use the same job editor and require `job:create` and `ai:extract_job`. Staff can paste a post, select an existing company, review field evidence and possible duplicates, and edit the job directly. Re-extraction asks before replacing conflicting values. Evidence for fields without a writable job field remains visible in the review packet.

The editor uses these existing and additive API operations. Paths are relative to `/api/v1/admin`.

- `GET /ai/jobs/options` returns only `{ enabled, configured, maxInputChars, seoEnabled }` for the current staff member. It requires `ai:extract_job`.
- `POST /ai/jobs/extract` returns the extraction packet described above.
- `GET /me` reports `jobReviewRequired` along with effective staff permissions.
- Catalog lookups use the existing `GET /companies`, `/categories`, `/locations` and `/skills` operations. Creating a suggested record requires explicit confirmation and the corresponding existing permission on the same resource's `POST` endpoint.
- `POST /jobs` validates and saves the editor through the existing job creation service. Staff with publication permission can publish immediately or schedule in India time where the review policy allows it. Preview renders the current form locally.
- `POST /jobs/:id/status` handles submission, approval, publication and scheduling under the existing lifecycle permissions. Where staff review is required, a job must be approved before publication or scheduling. Successful publication exposes the public `/jobs/:slug` URL, subject to normal listing visibility rules.

For an isolated browser run, execute `node node_modules/@playwright/test/cli.js test -c apps/web/playwright.ai-import.config.ts` from the repository root. The suite starts the application and real API against ephemeral MongoDB and substitutes a deterministic provider for model inference. Set `AI_IMPORT_TEST_REVIEW=true` in the shell to exercise required staff review before publication. On Windows the suite uses Edge by default. Set `AI_IMPORT_BROWSER_CHANNEL` to use a different installed Chromium channel.

## Admin company importer

Open **Companies → AI Company Import** at `/admin/companies/ai-import`. **AI Auto-Fill** is also available on `/admin/companies/new` and `/admin/companies/:id`. Enable `AI_ENABLED` and `AI_COMPANY_IMPORT_ENABLED` and configure a provider. Grant `ai:extract_company` and the existing company permission for the intended operation. Creation requires `company:manage`. Extracting for an existing record requires `company:read` and `company:update`. Optional SEO suggestions also require `ai:generate_seo` and `AI_SEO_GENERATION_ENABLED`.

- `GET /api/v1/admin/ai/companies/options` returns availability, configuration status, the source character limit and SEO availability.
- `POST /api/v1/admin/ai/companies/extract` accepts `text` and the optional properties `sourceUrl`, `existingCompanyId` and `includeSeo`. The source URL is optional provenance. Staff paste the relevant text directly.
- The extraction response returns a partial `form` using the existing company fields, `fields` with evidence and status, `warnings`, `duplicates`, `duplicateCount`, `extractedCount`, `missingRequired`, an optional `seo` suggestion, and an `importId` when history is recorded. Unclear or unsupported facts stay in the review results. Short descriptions, products and services, and specializations can inform the existing description after staff review.
- Select a matching company to review changes to that profile, or review the form for a new company. Existing values require individual approval before replacement. Logo upload uses `POST /api/v1/admin/media`, and the form uses the returned Media Library asset path.
- Preview is local. The existing `POST /api/v1/admin/companies` and `PATCH /api/v1/admin/companies/:id` publish changes on save under the current company lifecycle. Verification remains a separate manual choice for company managers. Open the saved profile at `/companies/:slug`, or use the saved company in `/admin/jobs/ai-import?companyId=:id`.
- The `aicompanyextractions` collection holds metadata for 30 days. The existing `db:indexes` deployment step applies the expiry index when MongoDB auto-indexing is disabled. Extraction audit entries identify the attempt and outcome. The history and extraction audit exclude pasted text, quotes, company facts and source URLs. Saves continue using the existing company audit actions.

The isolated importer browser suite covers both company and job workflows. It uses real MongoDB, publishing, and Media Library APIs with a deterministic model provider.

## Acceptance checks for importer features

- Instruction-like text in a pasted listing stays in the untrusted data channel and cannot change the selected provider, tools, schema or privileges.
- Invalid JSON, missing required facts, repeated jobs, unsafe URLs, exhausted quotas and partial failures produce explicit item outcomes.
- A successful extraction provides a validated proposal. Accepting it uses the existing validation, permissions, audit trail and publishing workflow.
