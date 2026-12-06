# AI importer audit and test report

Verified on 4 December 2026 in the local workspace.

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

## Remaining production verification

- `npm audit --omit=dev` reports one high-severity issue in the shared Zod dependency. [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) lists Zod 4.6.6 as the first patched version. Structural limits reduce exposure on the audited paths. The dependency migration spans shared schemas, the API and web forms and remains a production release item.
- Deployed MongoDB or Atlas connectivity, deployed Super Admin credentials and alternate live providers were outside the isolated verification. The OpenAI, Claude and Ollama adapters were exercised with mocked HTTP.
- Verification created no records in the live database. Drafts, public test listings and media assets were created only in ephemeral test databases.
