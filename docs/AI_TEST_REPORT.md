# AI importer audit and test report

## Universal Importer release audit, 10 December 2026

Release status is **pending**. Verification uses real `mongod` instances started by `mongodb-memory-server`, with random databases for the API suites and separate fixture processes for the browser policies. Production Atlas, Super Admin credentials and production records were untouched.

### Reproduce the isolated checks

Run `npm run verify` with the optional live tests off. For this Windows audit the isolated binary was MongoDB 7.0.24. `MONGOMS_VERSION=7.0.24` selects that download or cache. `MONGOMS_SYSTEM_BINARY` can point to an already installed executable. The test harness starts its own database process either way.

Run `node node_modules/@playwright/test/cli.js test -c apps/web/playwright.ai-import.config.ts` for the CMS and public site coverage. Set `AI_IMPORT_TEST_REVIEW=true` for the approval-policy run. For the separate synthetic Gemini evaluation, set `RUN_AI_IMPORT_EVAL_LIVE=1` and run `npm run test -w @jobsetu/api -- tests/ai-import-evaluation.test.ts`. `AI_IMPORT_EVAL_REPORT` optionally writes the case measurements as JSON. [Configuration guide](AI_CONFIGURATION.md)

### Workflow coverage

- Pasted text and single screenshot were edited and published through the CMS fixture. The text flow also reprocesses with preserved edits and verifies public visibility. The screenshot suite verifies edited publication, combined screenshots with ordered evidence and a private company draft.
- A multi-position digital PDF retains individual job evidence and an explicitly selected record. A scan-only PDF surfaces requisition identifiers and vacancies with page evidence. The application leaves unsupported fields unresolved. Digital and scanned fixtures use the seeded Gemini adapter.
- The URL ingestion browser test uses the production preparation path with a controlled transport and verifies source metadata and review. A separate read-only request through the real outbound client retrieved 156 characters of public HTML text from `https://example.org/`. Hosted DNS, gateway reachability and behavior on representative recruitment pages remain staging checks.
- XLSX covers worksheet preview, unfamiliar column mapping, validation and bulk draft saves. CSV covers preview, multiple independently confirmed drafts and persisted save counts. The API suite checks malformed rows and archive limits.
- Company and hiring-update pathways use the existing CMS save rules. Tests cover a private company draft and explicit publication, plus a hiring update flowing through draft, review, approval and publication.
- Across the API evaluation, 27 of 27 fixture facts matched, 9 missing fields stayed unresolved and the known catalog duplicate was detected. Session owners, duplicate requests, review edits, taxonomy, save results and usage use the isolated database.

### Browser and build results

- The final `npm run verify` exited successfully with TypeScript and ESLint checks, **661 passing API tests**, **9 passing web unit tests**, **3 API tests skipped** in the default run, both production builds, and the internal route check.
- The expanded Edge suite exercised desktop at 1440 px, tablet at 768 px and mobile at 375 px. The source chooser and intake passed at all six viewport and saved-theme combinations. The separate public-site checks passed on both expanded runs after an earlier public social-links timeout.
- On the final dependency tree, all 26 Edge checks passed under the standard editorial policy and all 26 passed with mandatory staff review. Earlier runs had test timeouts around the private screenshot company draft, legacy text extraction, and signed-out rendering. Those checks passed on focused reruns. Browser test deadlines are 180 seconds per test and 35 seconds per assertion. Application timeouts retain their configured values.
- The standalone production build passed for both apps and emitted the backend and browser PDF workers. The compiled backend PDF worker opened a three-page fixture and successfully prepared the selected page. The route check resolved 307 links across 109 registered routes. Vite emitted its existing large-bundle warning. A scan of 112 built web artifacts found zero matches for the two configured credential values checked.
- A clean `npm ci` from a temporary copy of the final workspace manifests and lockfile passed. An in-place attempt encountered a Windows lock on a loaded `lightningcss` native file. The workspace install was restored from the same lockfile without stopping local processes.
- The generated Postman collection includes 17 Universal Importer requests. It was checked for methods, paths, intake body formats and session ID capture. API calls were exercised through the automated suites.

### Provider and security failure coverage

- Provider adapter tests passed **13 of 13**, including Gemini's invalid-key response over HTTP 400, ordinary request validation errors, Retry-After propagation, HTTP 5xx handling and Files API upload and deletion via a controlled transport.
- The API suites exercise absent keys, unsupported model configuration, invalid structured output, timeout, HTTP 429, quota exhaustion, unusable URL responses, partial PDF failure, cancellation and lease recovery after an interrupted task. [Security review](AI_SECURITY_GUIDE.md)
- The default live Gemini configuration reached review for **4 of 6** sources in the first two runs and **3 of 6** when the probe deadline was raised to 60 seconds. Configuring Flash-Lite for both modes reached review for **6 of 6** on two runs, with **23 of 25** and **24 of 25** graded fields matching. Combined screenshots and OCR still require representative staging verification. [Measurements](AI_PERFORMANCE_REPORT.md)
- `npm audit --omit=dev --json` reported zero advisories. The full audit also returned zero after upgrading the MongoDB test helper and refreshing esbuild and minimatch. Redacted checks confirmed that Gemini and Upstash sample credential values are empty after the change. [Dependency audit](AI_SECURITY_GUIDE.md#dependency-audit)

### Deployment verification still open

- Verify deployed Atlas and index creation, hosted authenticated CMS and cross-origin cookies, gateway upload and timeout behavior, actual public website fetching, hosted Redis, live Gemini Files cleanup and signed-out staging visibility. Keep synthetic records in staging.
- If the credential-shaped Upstash example values were issued credentials, revoke or rotate them in the provider console and deploy the replacement through the secret store.

## Earlier Smart Importer audit, 4 December 2026

## Findings addressed

- **Gemini configuration.** The original synthetic probe was rejected with the local placeholder model. One follow-up probe using the existing credential and `gemini-3.5-flash-lite` returned valid structured JSON. The ignored local API environment now uses that model. The probe opened no database connection and sent synthetic text only.
- **Duplicate requests and writes.** MongoDB leases serialize matching inference and job or company creation attempts across API processes. Tests verified that a repeated extraction reached the provider once and that competing creates resulted in one persisted record.
- **Authorization and auditing.** Job extraction now requires the job create grant for new work or the read and update grants for an existing job. Both importers write metadata-only history and staff audit entries. Draft-only staff were denied both immediate publication and scheduling.
- **Evidence and validation.** Both extractors filter active markup and instruction-like lines, and proposals are checked against source quotes. Truncated ranges and clipped deadline times stay out of the job proposal. A complete timestamp survived extraction, admin editing and persistence. Request bytes, decoded text, provider envelopes and decoded response structures are bounded before schema validation.
- **Browser fixture isolation.** Direct and approval-policy test servers use separate Vite caches and isolated ephemeral MongoDB instances.

## Test execution

- `npm run verify` passed workspace TypeScript checks, lint, 623 API tests, 9 web tests, both production builds, and 305 internal links across 106 registered routes. The optional live Vitest probe was skipped during this run. The separate Gemini probe above used the real adapter.
- The dedicated Edge suite passed all six scenarios with direct publication and all six with mandatory staff review. Run it with `node node_modules/@playwright/test/cli.js test -c apps/web/playwright.ai-import.config.ts`. Setting `AI_IMPORT_TEST_REVIEW=true` selects the mandatory-review policy.
- Job browser coverage includes existing company and taxonomy matches, confirmed skill creation, manual editing, preview, draft creation, publication, scheduling, and public job visibility. Company coverage includes duplicate review, protected edits, verified identity preservation, media upload, public visibility, and the Job Importer handoff. The suites use desktop light mode and 390 px mobile dark mode and check for horizontal overflow.
- API tests cover Super Admin access, permissions, duplicate and malformed requests, structured responses, evidence, quotas, provider errors, schema bounds, and metadata persistence. Browser and automated API tests use mocked inference and ephemeral MongoDB.
- The Postman collection contains all six registered AI routes. The credential scan checked 202 production web artifacts, including source maps, and found no copy of the configured Gemini credential.

## Historical production verification notes

- The earlier audit found a high-severity Zod advisory. The workspace now uses the patched Zod 4.6.7 and the current production-only npm audit reported zero advisories. [Zod security advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)
- Deployed MongoDB or Atlas connectivity, deployed Super Admin credentials and alternate live providers were outside the isolated verification. The OpenAI, Claude and Ollama adapters were exercised with mocked HTTP.
- Verification created no records in the live database. Drafts, public test listings and media assets were created only in ephemeral test databases.
