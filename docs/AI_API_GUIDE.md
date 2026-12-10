# AI importer API guide

The default local API origin is `http://localhost:4000`. Use an active Admin session cookie or Admin access bearer token. Same-site and allowed-origin policies apply before extraction. JSON responses use the normal `{ success, data, requestId }` or `{ success, error, requestId }` envelope. AI responses carry `Cache-Control: no-store`.

## Universal Importer

Prefix each path below with `/api/v1/admin/ai/imports`. Every route requires `ai:universal_import`. Intake also requires the target grant `job:create`, `company:update` or `article:create`. Optional SEO requires `ai:generate_seo`. Session reads and writes are restricted to the staff account that created the session.

- `GET /options` reports feature state, permitted targets and upload limits.
- `GET /settings` with `ai:read` reports available modes, configured model names, limits and retention. `GET /usage?days=7` with `ai:read` reports provider and processing measurements for 7 or 30 days.
- `POST /connection-test` with `ai:test` accepts `{"mode":"fast"}` or `{"mode":"smart"}` and consumes provider quota.
- `GET /sessions?source=text&page=1` lists owned sessions. `source` is optional. `GET /sessions/:id` includes status, extracted fields, review, evidence, matches, duplicates and save results.
- `POST /sessions?source=text&target=job` accepts `{"value":"Synthetic Example Company is hiring a remote Support Analyst."}`. For `source=url`, `value` is the public URL. Optional `sourceUrl` supplies attribution for a pasted or uploaded source. `retryOf` points to an earlier owned session to restore matching corrections.
- `POST /spreadsheets/preview?source=xlsx&target=job&filename=jobs.xlsx` accepts `application/octet-stream` and returns worksheet names, heading locations and sample rows. Set `source=csv` and a `.csv` filename for CSV.
- `POST /sessions/upload?source=xlsx&target=job&multiple=true&worksheet=2&filename=jobs.xlsx` takes raw bytes. The worksheet is one-based and optional. Supported raw sources are `xlsx`, `csv`, `image` and `pdf`. Prefer the dedicated multipart routes for images and PDFs.
- `POST /sessions/images?target=job` accepts `multipart/form-data` with one to four ordered `images` file parts. Send PNG, JPEG or WebP files. `POST /sessions/pdf?target=job&multiple=true` accepts one `pdf` file part with `application/pdf` and optional one-based inclusive `startPage` and `endPage` query parameters.
- `POST /sessions/:id/cancel` cancels an active session. `POST /sessions/:id/complete` acknowledges a reviewable session. `DELETE /sessions/:id` with `ai:manage` deletes an owned, finished session and returns HTTP 204.
- `PATCH /sessions/:id/items/:index/review` accepts `{"edits":{"title":"Reviewed Support Analyst"},"reviewed":true}`. Item indices are zero-based. Edits use flat, target-specific editor keys. They are subject to review validation.
- `PATCH /sessions/:id/items/:index/company-draft` with `company:manage` checkpoints a private form draft. It accepts the complete string-valued `aiImportCompanyDraftSchema` shape in `packages/shared/src/schemas/universal-import.ts`. It is separate from catalog publication.
- `POST /sessions/:id/items/:index/save` saves a confirmed record. For jobs, send an `adminJobCreateSchema` draft body. For hiring updates, send an `articleCreateSchema` body with `status: "draft"` and no publication date. For companies, send a `companyCreateSchema` body with `confirmPublication: true` and the `company:manage` grant. Job and article publication uses the existing CMS editorial routes. A repeated save of a successfully created item returns that record.

Every session submission requires an `Idempotency-Key` of 8–128 letters, digits, periods, underscores or hyphens. Reuse the key only for an exact retry. Intake returns HTTP 202 and a `Location` header for a new session, 200 for a replay, and 409 for different content under the same key. For a deliberate reprocess, use a new key. Preview has no session or idempotency key. Shared intake query options are `mode=fast|smart|automatic`, `multiple=true|false` and `seo=true|false`. The target is `job`, `company` or `hiring_update`.

Poll the session after intake. `review_required` and `partially_failed` give reviewable results. `failed` includes a sanitized failure code and message. Terminal states clear the queued source. Text-based evidence can be checked against source quotes. For image and PDF fields, `model_transcription` marks evidence that requires verification against the original. The `unresolved` map records missing or unsupported facts separately from the fields that can prefill editors.

### MongoDB collections

- `aiimportsessions` stores owned queue and review state, source fingerprints, citations and per-record save results. `aiextractioncaches` stores validated owner-scoped extraction results. `aipdfremotefiles` tracks remote file deletion.
- `aiquotas`, `aiusages` and `aiprovidercooldowns` store shared per-provider budgets and sanitized usage telemetry. `requestleases` coordinates CMS writes and connection probes.
- `jobs`, `companies` and `articles` store saved catalog records. Matching reads the existing company, skill, category and location collections. Drafts and publications use the existing editorial and audit collections.

## Actual routes and grants

- `GET /api/v1/admin/ai/status` uses `ai:read`. It reports provider, model, feature flags, limits and missing setting names.
- `POST /api/v1/admin/ai/connection-test` uses `ai:test`. Send `{}` or an empty body. It makes a synthetic structured request through the configured provider.
- `GET /api/v1/admin/ai/jobs/options` uses `ai:extract_job`. It returns `enabled`, `configured`, `maxInputChars` and `seoEnabled`.
- `POST /api/v1/admin/ai/jobs/extract` uses `ai:extract_job` and `job:create`. Supplying `existingJobId` requires `job:read` and `job:update` in place of `job:create`.
- `GET /api/v1/admin/ai/companies/options` uses `ai:extract_company`. Its response has the same shape as job options.
- `POST /api/v1/admin/ai/companies/extract` uses `ai:extract_company` and `company:manage`. Supplying `existingCompanyId` requires `company:read` and `company:update` in place of `company:manage`.

Both extractors require the corresponding environment flag. `includeSeo: true` also requires `ai:generate_seo` and `AI_SEO_GENERATION_ENABLED=true`. See the [configuration guide](AI_CONFIGURATION.md).

## Extraction requests

Job example

```json
{
  "text": "Synthetic Example Company is hiring a full-time Support Analyst. Work mode: Remote. Experience: 2 years. Apply: https://careers.example.org/support-analyst",
  "includeSeo": false
}
```

Company example

```json
{
  "text": "Synthetic Example Company\nIndustry: Software\nFounded: 2020\nWebsite: https://example.org",
  "includeSeo": false
}
```

Both accept an optional public HTTPS `sourceUrl`. Jobs also accept `companyId` and `existingJobId`. Companies accept `existingCompanyId`. IDs are MongoDB ObjectIds for existing records. The source URL provides attribution and the API processes the pasted text directly.

Each result contains a validated partial `form`, source-backed `fields`, duplicate candidates, warnings, optional `seo` and an `importId` when the metadata record is written. Job results also contain catalog `matches`, required-field `completeness`, contextual `existingJob` and `reviewOnly` data. Company results include `extractedCount`, `duplicateCount` and `missingRequired`. The job plan documents evidence statuses and response examples in more detail. [AI importer plan](AI_IMPORTER_PLAN.md)

The raw transport limit is 640 KiB. Each extraction schema caps decoded text at 100,000 UTF-16 code units. The configured source limit can be lower. Only one matching inference can run at a time across replicas. A successful response leaves a two-second duplicate window. Rejected duplicate requests return `409 CONFLICT` before inference. Claims and outcomes are validated separately from the job or company write endpoints.

## Writing reviewed records

- `POST /api/v1/admin/jobs` creates the reviewed job draft. Immediate publication or scheduling also requires `job:publish` and is subject to the staff review policy.
- `POST /api/v1/admin/jobs/:id/status` handles lifecycle actions with their own permissions.
- `POST /api/v1/admin/companies` creates a reviewed company with `company:manage`.
- `PATCH /api/v1/admin/companies/:id` updates an existing profile with `company:update`. Verification or featured placement changes separately require `company:manage`.
- `POST /api/v1/admin/media` uploads a logo through the existing Media Library with an allowed write grant.
- `GET /api/v1/jobs/:slug` and `GET /api/v1/companies/:slug` return public records according to the normal visibility rules.

Use the [generated Postman collection](postman/JobSetu.postman_collection.json) with the [local environment template](postman/JobSetu.local.postman_environment.json). Supply staff credentials locally, sign in first, and run AI POST examples against the isolated mocked API for repeatable testing. The connectivity endpoint uses provider quota when the configured provider is live.
