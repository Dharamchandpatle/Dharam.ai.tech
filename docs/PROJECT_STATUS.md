# DharamAiTech project status

## Final Admin CMS QA — 28 December 2026

Focused SEO/import regressions passed 108/108 API tests; web unit tests passed 12/12; TypeScript, ESLint, both production builds and route checks passed. API full-suite evidence is mixed: 35 files passed (638 passed, 29 skipped), one MongoDB setup hook timed out, and that jobs file passed separately (26/26). The isolated Playwright suite covered 31 distinct cases: 30 passed initially, then the review assertion was corrected and the review file passed 2/2. See the [audit report](ADMIN_CMS_TEST_REPORT.md) for exact commands and limits.

No production data or provider was used. The API starts the MongoDB-leased scheduler, so keep a connected API worker running. Production sitemap counts, scheduler heartbeat, browser cookies, Resend delivery and Gemini behavior require deployment verification. Staff 2FA is not implemented. See [Admin security](ADMIN_SECURITY_GUIDE.md), [Admin workflow](ADMIN_WORKFLOW_GUIDE.md) and the [E/K tracker](qa/ADMIN_CMS_BUG_TRACKER.md).

Updated 10 December 2026.

## Universal AI Importer

The Universal Importer is implemented at `/admin/content/ai-importer`. It adds asynchronous text, public URL, screenshot, PDF, XLSX and CSV import into the existing job, company and hiring-update workflows. It stores owner-scoped reviews, grounds proposed fields, matches existing taxonomy and checks duplicates before staff approval. See the [operator guide](UNIVERSAL_AI_IMPORTER_GUIDE.md) and [implementation and earlier audit notes](UNIVERSAL_AI_IMPORT_PLAN.md).

The local release verifier passed, both editorial browser policies passed 26 checks each, and the final npm audit reported zero advisories. The production release remains pending hosted staging checks. Local tests use real MongoDB processes with isolated databases. The live Gemini evaluation and open gates are recorded in the [test report](AI_TEST_REPORT.md), [performance report](AI_PERFORMANCE_REPORT.md) and [security guide](AI_SECURITY_GUIDE.md). Follow the [deployment guide](PRODUCTION_DEPLOYMENT_GUIDE.md#9-universal-ai-importer-rollout) after isolated staging passes.

## AI Smart Job and Company Importer

The local importers are implemented at `/admin/jobs/ai-import` and `/admin/companies/ai-import`. Existing job creation and company creation and edit pages offer AI Auto-Fill. The audit corrected the local Gemini model, aligned extraction permissions with the editor, added duplicate-request and matching-create leases, and bounded validation inputs and provider responses.

An earlier local Gemini structured connectivity probe passed using synthetic text and the configured API credential. Browser scenarios run with mocked inference and isolated MongoDB. Configuration, staff instructions and route contracts are available in the [configuration guide](AI_CONFIGURATION.md), [Smart Importer user guide](AI_IMPORTER_USER_GUIDE.md) and [AI API guide](AI_API_GUIDE.md).

## Phase: existing implementation audit

Completed: inspected staff authentication, audit model/service, system status, scheduler, integration configuration, backup inventory, route tree, default roles, current docs and test layout. The existing admin console and CMS are present; previous phase results are in `ADMIN_CMS_IMPLEMENTATION_PLAN.md`. No live MongoDB records or credentials were changed.

## Phase: audit trail and monitoring

Staff audit features include failed login records, actor role snapshots, result and reason fields, date, result and actor filters, permission-gated CSV export, redaction, runtime connection and scheduler status and sanitized integration configuration. Upstash REST can share rate limits across replicas. CMS media uses MongoDB.

## Phase: API and operator documentation

The generated OpenAPI catalog and Postman collection cover 266 route declarations across 219 paths, including 17 Universal Importer routes and six legacy AI routes. The repository also provides the local Postman environment template and the admin, dashboard, CMS, roles and integration guides. Check the route validators for controller-level request constraints before making writes.

## Outstanding

- Confirm Atlas persistence, live email delivery, actual backup recovery and deployed cross-origin cookies in the operator environment.
- Previous admin and CMS verification remains recorded in `ADMIN_CMS_IMPLEMENTATION_PLAN.md`. The AI test report records the current repository verifier and importer browser results.
- Several modules still do not share every requested table, bulk, column visibility, archive and export control. Some concepts do not have matching model actions.
- Confirm the staging Upstash configuration and decide whether Cloudinary and Search Console API integration are needed.
- The production dependency audit reports zero known advisories after upgrading Zod and the MongoDB driver through Mongoose. [Zod advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) · [MongoDB SRV advisory](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c) · [MongoDB timeout advisory](https://github.com/advisories/GHSA-77w5-j825-v4qm)
