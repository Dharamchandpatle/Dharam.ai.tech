# Admin API guide

This inventory is generated from `apps/api/src/routes` by `npm run api:docs`. It lists declared methods, paths, route-level permissions, and Zod schemas attached directly to routes. Controllers may apply additional validation and permission checks, so inspect the linked source before constructing a write request.

The local base URL is `http://localhost:4000`. Staff routes require a valid Admin session cookie or access bearer token and an active staff account. The server checks permissions on every request. JSON success has `{ "success": true, "data": ..., "requestId": "..." }`; paginated endpoints add `meta.pagination`. Validation failures return HTTP 422 with `error.details`. Authentication failures return 401 and permission failures return 403.

Import `docs/postman/JobSetu.postman_collection.json` and `docs/postman/JobSetu.local.postman_environment.json`. Set `adminEmail` and secret `adminPassword` locally, run `POST /api/v1/auth/login`, then run read requests. Postman captures the last returned `id` as `lastId`. Fill request bodies using the referenced Zod schema and execute write requests only against an isolated test database. Never commit populated environment files.

Example staff sign-in body: `{ "email": "{{adminEmail}}", "password": "{{adminPassword}}", "accountType": "admin" }`. A successful response sets HttpOnly cookies; Postman stores and reuses them. Example audit request: `GET /api/v1/admin/audit?page=1&limit=25&result=failure`. Example audit export: `GET /api/v1/admin/audit/export.csv` with `audit_log:export` permission.

## Declared admin endpoints

| Method | Path | Required route permission | Body schema | Query schema |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/admin/activity` | `audit_log:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/companies/extract` | `ai:extract_company` | `companyExtractionRequestSchema` | Controller or none |
| GET | `/api/v1/admin/ai/companies/options` | `ai:extract_company` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/connection-test` | `ai:test` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/imports/connection-test` | `ai:universal_import`, `ai:test` | Controller or none | Controller or none |
| GET | `/api/v1/admin/ai/imports/options` | `ai:universal_import` | Controller or none | Controller or none |
| GET | `/api/v1/admin/ai/imports/sessions` | `ai:universal_import` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/imports/sessions` | `ai:universal_import` | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/ai/imports/sessions/:id` | `ai:universal_import`, `ai:manage` | Controller or none | Controller or none |
| GET | `/api/v1/admin/ai/imports/sessions/:id` | `ai:universal_import` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/imports/sessions/:id/cancel` | `ai:universal_import` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/imports/sessions/:id/complete` | `ai:universal_import` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/ai/imports/sessions/:id/items/:index/company-draft` | `ai:universal_import`, `company:manage` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/ai/imports/sessions/:id/items/:index/review` | `ai:universal_import` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/imports/sessions/:id/items/:index/save` | `ai:universal_import` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/imports/sessions/images` | `ai:universal_import` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/imports/sessions/pdf` | `ai:universal_import` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/imports/sessions/upload` | `ai:universal_import` | Controller or none | Controller or none |
| GET | `/api/v1/admin/ai/imports/settings` | `ai:universal_import`, `ai:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/imports/spreadsheets/preview` | `ai:universal_import` | Controller or none | Controller or none |
| GET | `/api/v1/admin/ai/imports/usage` | `ai:universal_import`, `ai:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/jobs/extract` | `ai:extract_job` | `jobExtractionRequestSchema` | Controller or none |
| GET | `/api/v1/admin/ai/jobs/options` | `ai:extract_job` | Controller or none | Controller or none |
| POST | `/api/v1/admin/ai/jobs/seo` | `ai:generate_seo` | `seoDraft` | Controller or none |
| GET | `/api/v1/admin/ai/jobs/seo/options` | `ai:generate_seo` | Controller or none | Controller or none |
| GET | `/api/v1/admin/ai/status` | `ai:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/analytics/export.csv` | `analytics:export` | Controller or none | `adminAnalyticsQuerySchema` |
| GET | `/api/v1/admin/analytics/overview` | `analytics:read` | Controller or none | `adminAnalyticsQuerySchema` |
| GET | `/api/v1/admin/analytics/website` | `analytics:read` | Controller or none | `adminAnalyticsQuerySchema` |
| GET | `/api/v1/admin/announcements` | `notification:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/announcements` | `notification:create` | Controller or none | Controller or none |
| POST | `/api/v1/admin/announcements/:id/cancel` | `notification:update` | Controller or none | Controller or none |
| POST | `/api/v1/admin/announcements/:id/schedule` | `notification:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/articles` | `article:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/articles` | `article:create` | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/articles/:id` | `article:delete` | Controller or none | Controller or none |
| GET | `/api/v1/admin/articles/:id` | `article:read` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/articles/:id` | `article:update` | Controller or none | Controller or none |
| POST | `/api/v1/admin/articles/:id/revisions/:revision/restore` | `article:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/audit` | `audit_log:read` | Controller or none | `adminAuditQuerySchema` |
| GET | `/api/v1/admin/audit/export.csv` | `audit_log:export` | Controller or none | `adminAuditQuerySchema` |
| GET | `/api/v1/admin/categories` | `category:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/categories` | `category:create` | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/categories/:id` | `category:delete` | Controller or none | Controller or none |
| GET | `/api/v1/admin/categories/:id` | `category:read` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/categories/:id` | `category:update` | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/categories/:id/purge` | `*:manage` | Controller or none | Controller or none |
| POST | `/api/v1/admin/categories/:id/restore` | `category:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/categories/export.csv` | `category:export` | Controller or none | Controller or none |
| POST | `/api/v1/admin/categories/import` | `category:create` | Controller or none | Controller or none |
| GET | `/api/v1/admin/cms/:key` | `setting:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/cms/:key/actions` | `setting:configure` | Controller or none | Controller or none |
| PUT | `/api/v1/admin/cms/:key/draft` | `setting:configure` | Controller or none | Controller or none |
| GET | `/api/v1/admin/cms/overview` | `article:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/companies` | `company:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/companies` | `company:manage` | `companyCreateSchema` | Controller or none |
| DELETE | `/api/v1/admin/companies/:id` | `company:manage` | Controller or none | Controller or none |
| GET | `/api/v1/admin/companies/:id` | `company:read` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/companies/:id` | `company:update` | Controller or none | Controller or none |
| POST | `/api/v1/admin/companies/:id/restore` | `company:manage` | Controller or none | Controller or none |
| GET | `/api/v1/admin/companies/duplicates` | `company:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/company-verifications` | `company:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/company-verifications/:id/decision` | `company:manage` | Controller or none | Controller or none |
| GET | `/api/v1/admin/email-logs` | `audit_log:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/employers` | `employer:read` | Controller or none | `adminEmployerListQuerySchema` |
| PATCH | `/api/v1/admin/employers/:id/status` | `employer:manage` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/automation/run` | `import:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/import/health` | `import:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/jobs/:id/verification` | `import:approve` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/links/check` | `import:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/import/runs` | `import:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/import/runs/:id/errors.csv` | `import:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/runs/:id/retry` | `import:import` | Controller or none | Controller or none |
| GET | `/api/v1/admin/import/sources` | `import:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/sources` | `import:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/import/sources/:id` | `import:read` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/import/sources/:id` | `import:update` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/sources/:id/run` | `import:import` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/sources/:id/test` | `import:import` | Controller or none | Controller or none |
| GET | `/api/v1/admin/import/staged` | `import:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/staged/:id/approve` | `import:approve` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/staged/:id/reject` | `import:reject` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/staged/:id/retry` | `import:import` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/staged/bulk` | Staff session; see source | Controller or none | Controller or none |
| GET | `/api/v1/admin/import/template.csv` | `import:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/upload/commit` | `import:import` | Controller or none | Controller or none |
| POST | `/api/v1/admin/import/upload/preview` | `import:import` | Controller or none | Controller or none |
| GET | `/api/v1/admin/jobs` | `job:read` | Controller or none | `adminJobListQuerySchema` |
| POST | `/api/v1/admin/jobs` | `job:create` | Controller or none | Controller or none |
| GET | `/api/v1/admin/jobs/:id` | `job:read` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/jobs/:id` | `job:update` | Controller or none | Controller or none |
| POST | `/api/v1/admin/jobs/:id/duplicate` | `job:create` | Controller or none | Controller or none |
| POST | `/api/v1/admin/jobs/:id/feature` | `job:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/jobs/:id/history` | `job:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/jobs/:id/status` | Staff session; see source | Controller or none | Controller or none |
| POST | `/api/v1/admin/jobs/:id/verification` | `job:publish` | Controller or none | Controller or none |
| POST | `/api/v1/admin/jobs/bulk` | Staff session; see source | Controller or none | Controller or none |
| GET | `/api/v1/admin/jobs/export.csv` | `job:read` | Controller or none | `adminJobListQuerySchema` |
| GET | `/api/v1/admin/locations` | `location:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/locations` | `location:create` | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/locations/:id` | `location:delete` | Controller or none | Controller or none |
| GET | `/api/v1/admin/locations/:id` | `location:read` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/locations/:id` | `location:update` | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/locations/:id/purge` | `*:manage` | Controller or none | Controller or none |
| POST | `/api/v1/admin/locations/:id/restore` | `location:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/locations/export.csv` | `location:export` | Controller or none | Controller or none |
| POST | `/api/v1/admin/locations/import` | `location:create` | Controller or none | Controller or none |
| GET | `/api/v1/admin/me` | Staff session; see source | Controller or none | Controller or none |
| GET | `/api/v1/admin/media` | Staff session; see source | Controller or none | Controller or none |
| POST | `/api/v1/admin/media` | Staff session; see source | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/media/:id` | `setting:configure` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/media/:id` | `setting:configure` | Controller or none | Controller or none |
| PUT | `/api/v1/admin/media/:id` | `setting:configure` | Controller or none | Controller or none |
| GET | `/api/v1/admin/media/:id/references` | `setting:configure` | Controller or none | Controller or none |
| GET | `/api/v1/admin/newsletter` | `notification:read` | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/newsletter/:id` | `notification:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/notifications/analytics` | `notification:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/notifications/deliveries/:id/retry` | `notification:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/notifications/failures` | `notification:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/notifications/templates` | `notification:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/notifications/templates` | `notification:update` | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/notifications/templates/:id` | `notification:update` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/notifications/templates/:id` | `notification:update` | Controller or none | Controller or none |
| POST | `/api/v1/admin/notifications/test-email` | `notification:create` | Controller or none | Controller or none |
| GET | `/api/v1/admin/reports` | `report:read` | Controller or none | `adminReportListQuerySchema` |
| PATCH | `/api/v1/admin/reports/:id` | `report:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/reports/moderators` | `report:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/reports/summary` | `report:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/roles` | `role:read` | Controller or none | Controller or none |
| PUT | `/api/v1/admin/roles/:slug/permissions` | `role:manage` | Controller or none | Controller or none |
| GET | `/api/v1/admin/seo/overview` | `setting:read` | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/seo/pages` | `setting:configure` | Controller or none | Controller or none |
| GET | `/api/v1/admin/seo/pages` | `setting:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/seo/pages` | `setting:configure` | Controller or none | Controller or none |
| GET | `/api/v1/admin/seo/redirects` | `setting:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/seo/redirects` | `setting:configure` | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/seo/redirects/:id` | `setting:configure` | Controller or none | Controller or none |
| POST | `/api/v1/admin/seo/sitemaps/refresh` | `setting:configure` | Controller or none | Controller or none |
| GET | `/api/v1/admin/settings` | `setting:read` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/settings/:key` | `setting:configure` | Controller or none | Controller or none |
| GET | `/api/v1/admin/skills` | `skill:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/skills` | `skill:create` | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/skills/:id` | `skill:delete` | Controller or none | Controller or none |
| GET | `/api/v1/admin/skills/:id` | `skill:read` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/skills/:id` | `skill:update` | Controller or none | Controller or none |
| DELETE | `/api/v1/admin/skills/:id/purge` | `*:manage` | Controller or none | Controller or none |
| POST | `/api/v1/admin/skills/:id/restore` | `skill:update` | Controller or none | Controller or none |
| GET | `/api/v1/admin/skills/export.csv` | `skill:export` | Controller or none | Controller or none |
| POST | `/api/v1/admin/skills/import` | `skill:create` | Controller or none | Controller or none |
| GET | `/api/v1/admin/staff` | `admin:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/staff` | `*:manage` | Controller or none | Controller or none |
| POST | `/api/v1/admin/staff/:id/revoke-sessions` | `admin:manage` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/staff/:id/role` | `admin:manage` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/staff/:id/status` | `admin:manage` | Controller or none | Controller or none |
| GET | `/api/v1/admin/submissions` | `submission:read` | Controller or none | `adminSubmissionListQuerySchema` |
| GET | `/api/v1/admin/submissions/:id` | `submission:read` | Controller or none | Controller or none |
| POST | `/api/v1/admin/submissions/:id/decision` | `submission:read`, `submission:approve` | Controller or none | Controller or none |
| POST | `/api/v1/admin/submissions/:id/publish` | `submission:read`, `job:publish` | Controller or none | Controller or none |
| GET | `/api/v1/admin/system/backups` | `*:manage` | Controller or none | Controller or none |
| POST | `/api/v1/admin/system/backups/:name/verify` | `*:manage` | Controller or none | Controller or none |
| GET | `/api/v1/admin/system/health` | `setting:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/system/integrations` | `setting:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/system/storage` | `setting:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/taxonomy/industries` | `company:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/taxonomy/jobs/:field` | `job:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/users` | `user:read` | Controller or none | `adminUserListQuerySchema` |
| GET | `/api/v1/admin/users/:id` | `user:read` | Controller or none | Controller or none |
| GET | `/api/v1/admin/users/:id/export` | `user:export` | Controller or none | Controller or none |
| PATCH | `/api/v1/admin/users/:id/status` | `user:update` | Controller or none | Controller or none |
| POST | `/api/v1/admin/users/:id/support` | `user:manage` | Controller or none | Controller or none |

## Sources and limits

The machine-readable catalog is `docs/openapi.json`. It is a route inventory with generic response envelopes; request body field constraints are maintained in `packages/shared/src/schemas` and controller-local validators. The generated collection does not populate or test every destructive CRUD workflow automatically. Consult `docs/API_DOCUMENTATION.md` for API conventions and `docs/SECURITY_GUIDE.md` for CSRF and session behavior.

## Example write bodies for an isolated database

### POST /api/v1/admin/companies

```json
{
  "name": "Example Test Company",
  "type": "private"
}
```

### POST /api/v1/admin/jobs

```json
{
  "title": "Example test listing",
  "description": "A test listing for an isolated JobSetu database only.",
  "companyId": "{{lastId}}",
  "jobType": "full_time",
  "workMode": "remote",
  "experienceLevel": "entry",
  "publishNow": false
}
```

### POST /api/v1/admin/articles

```json
{
  "title": "Example hiring update",
  "content": "An example hiring update for an isolated test database only.",
  "category": "hiring_news",
  "status": "draft"
}
```

### POST /api/v1/admin/cms/:key/actions

```json
{
  "version": 0,
  "action": "review"
}
```

### POST /api/v1/admin/ai/connection-test

```json
{}
```

### POST /api/v1/admin/ai/jobs/extract

```json
{
  "text": "Synthetic Example Company is hiring a remote, full-time Support Analyst. Experience: 2 years. Apply: https://careers.example.org/support-analyst",
  "includeSeo": false
}
```

### POST /api/v1/admin/ai/companies/extract

```json
{
  "text": "Synthetic Example Company\nIndustry: Software\nFounded: 2020\nWebsite: https://example.org",
  "includeSeo": false
}
```

### POST /api/v1/admin/ai/imports/connection-test

```json
{
  "mode": "fast"
}
```

### POST /api/v1/admin/ai/imports/sessions

```json
{
  "value": "Synthetic Example Company is hiring a remote Support Analyst."
}
```

### PATCH /api/v1/admin/ai/imports/sessions/:id/items/:index/review

```json
{
  "edits": {
    "title": "Support Analyst"
  },
  "reviewed": true
}
```

### PATCH /api/v1/admin/ai/imports/sessions/:id/items/:index/company-draft

```json
{
  "name": "Example Company",
  "slug": "",
  "type": "",
  "website": "",
  "careersUrl": "",
  "industry": "",
  "headquarters": "",
  "size": "",
  "foundedYear": "",
  "logoUrl": "",
  "coverUrl": "",
  "linkedin": "",
  "twitter": "",
  "officialProfile": "",
  "metaTitle": "",
  "metaDescription": "",
  "officeLocations": "",
  "description": ""
}
```

### POST /api/v1/admin/ai/imports/sessions/:id/items/:index/save

```json
{
  "title": "Example test listing",
  "description": "A reviewed listing for the isolated test database.",
  "companyId": "{{lastId}}",
  "jobType": "full_time",
  "workMode": "remote",
  "experienceLevel": "entry",
  "publishNow": false
}
```
