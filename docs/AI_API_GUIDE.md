# AI importer API guide

The default local API origin is `http://localhost:4000`. Use an active Admin session cookie or Admin access bearer token. Same-site and allowed-origin policies apply before extraction. JSON responses use the normal `{ success, data, requestId }` or `{ success, error, requestId }` envelope. AI responses carry `Cache-Control: no-store`.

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
