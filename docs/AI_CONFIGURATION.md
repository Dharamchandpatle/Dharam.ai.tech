# AI service configuration

The Express API hosts the AI service. Configure it in the private `apps/api/.env` file for local development or in the API deployment's secret store. Keep provider credentials out of Vite's environment. The API declares `@google/genai` at `^2.32.0`, `zod` at `4.6.7` and `mongoose` at `9.13.4`. OpenAI Responses, Claude Messages and Ollama Chat use Node's built-in `fetch` for legacy AI operations. The workspace requires Node 20.19 or later and npm 10 or later. The Render Blueprint uses Node 22.

## Universal Importer settings

- Set `AI_ENABLED=true` and `AI_UNIVERSAL_IMPORT_ENABLED=true` on the API. `GEMINI_API_KEY` must authorize Gemini Developer API inference. The Universal Importer calls Gemini independently of `AI_PROVIDER`. Recognized job spreadsheets and eligible JobPosting data can run locally when optional SEO is off.
- `AI_IMPORT_FAST_MODEL=gemini-3.5-flash-lite` and `AI_IMPORT_SMART_MODEL=gemini-3.6-flash` are the defaults. The capability registry also recognizes `gemini-3.8-flash`. The key must have access to the exact configured model. The model must support structured JSON and the applicable image, native PDF, or Files API input. An explicitly empty Smart setting disables Smart. The measured staging candidate used `gemini-3.5-flash-lite` in both mode slots and `AI_TIMEOUT_MS=60000`. Test both mode probes and representative sources before using that configuration in production. [Gemini model documentation](https://ai.google.dev/gemini-api/docs/models) · [Audit measurements](AI_PERFORMANCE_REPORT.md)
- `AI_IMPORT_MAX_FILE_BYTES=5000000` covers raw uploads and each image. Image submissions accept up to four files and 12,000,000 aggregate bytes. `AI_IMPORT_MAX_PDF_BYTES=12000000`, `AI_IMPORT_MAX_PDF_PAGES=60` and `AI_IMPORT_PDF_INLINE_BYTES=4000000` set PDF intake and inline limits. Larger prepared ranges use the Gemini Files API. [Gemini document processing](https://ai.google.dev/gemini-api/docs/document-processing)
- `AI_IMPORT_CACHE_HOURS=24` holds validated owner-scoped extractions up to session retention. Set it to `0` to turn off reuse. `AI_IMPORT_SESSION_RETENTION_DAYS=7` covers finished sessions. `AI_IMPORT_REQUESTS_PER_MINUTE=6` limits HTTP submission and preview activity. Shared `AI_RATE_LIMIT_PER_MINUTE` and `AI_DAILY_REQUEST_LIMIT` count provider attempts, including retries.
- `AI_IMPORT_URL_BLOCKED_DOMAINS` is a comma-separated list of domains blocked for direct and redirected requests. Leave `AI_IMPORT_URL_CONTEXT_ORIGINS` empty unless an explicitly trusted, publisher-controlled HTTPS origin requires Gemini URL Context. Standard retrieval is done by the API and is subject to address, redirect, content and access-policy checks.
- `AI_SEO_GENERATION_ENABLED=true` enables optional SEO suggestions for authorized staff. `AI_AUTO_PUBLISH` applies to legacy configuration and does not enable publication from Universal Import.

The importer additionally uses `multer`, `sharp`, `pdf-lib`, `parse5`, `robots-parser`, `fflate`, `saxen` and `read-excel-file` on the API. The web app uses `pdfjs-dist` for local preview. Install the locked workspace dependencies with `npm ci`. [API dependencies](../apps/api/package.json) · [Web dependencies](../apps/web/package.json)

## Production runtime

- Route CMS upload traffic directly to the configured HTTPS API origin using `VITE_API_URL`. Allow at least 13 MB of request body through any additional gateway to accommodate the largest accepted files and multipart framing. Preserve the per-route application limits. Keep allowed origins and credentialed requests consistent with the existing Admin deployment.
- Intake waits for local validation, then returns HTTP 202. Configure the gateway to permit file transmission plus validation. The worker enforces a four-minute processing budget, while the provider operation defaults to 30 seconds and URL retrieval to 12 seconds. Confirm the provider deadline with representative PDFs in staging. The 30-second budget expired on both PDF samples during one live run. Poll the session instead of extending the HTTP request over extraction.
- The existing API scheduler drains the MongoDB queue, with one active session per API process. Use an always-running API service. There is no separate importer process to deploy. Ship `apps/api/dist/pdf-import-worker.js` with the API build. Upload staging uses process memory and short-lived MongoDB payloads. Reserve memory for multipart buffering, image decoding and PDF parsing. A persistent local upload volume is unnecessary.
- Configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` together for HTTP limits shared across replicas. Without Upstash, HTTP limit counters are local to each process. `REDIS_URL` is a legacy indicator. MongoDB implements the queue, quota, session and cleanup leases, and durable extraction cache.
- Keep the production Atlas URI, JWT secrets and Resend settings already deployed. Run additive index creation with `node apps/api/dist/db/sync-indexes.js --create-only` after building. Keep the feature flags off until staging verification passes. Follow the rollout steps in the [deployment guide](PRODUCTION_DEPLOYMENT_GUIDE.md).

Start with the server's [example environment](../apps/api/.env.example). For Gemini importers, set `AI_ENABLED=true`, `AI_PROVIDER=gemini`, `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite`, and the job or company feature flags. Restart the API after changing its environment. Diagnostic status reports recognized placeholder values as missing configuration.

## Environment variables

Boolean settings accept `true`, `false`, `1` and `0`. Empty values use the documented default or remain unset.

- `AI_ENABLED` defaults to `false`. Set it to `true` to enable the selected provider.
- `AI_PROVIDER` defaults to `gemini`. Supported values are `gemini`, `openai`, `claude` and `ollama`. Each request uses the selected provider. Switching providers requires changing the API environment and restarting the API.
- `GEMINI_API_KEY` is unset by default. `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`. Use a Gemini Developer API key and a model that supports structured output. [Gemini models](https://ai.google.dev/gemini-api/docs/models) · [Gemini generation options](https://googleapis.github.io/js-genai/release_docs/interfaces/types.GenerateContentConfig.html)
- `OPENAI_API_KEY` and `OPENAI_MODEL` are unset by default. Select a model that supports strict JSON schema with the Responses API. [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)
- `ANTHROPIC_API_KEY` and `CLAUDE_MODEL` are unset by default. Select a model that supports structured outputs with the Messages API. [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)
- `OLLAMA_BASE_URL` defaults to `http://127.0.0.1:11434`. Use a trusted HTTP(S) origin reachable from the API host. `OLLAMA_MODEL` is unset by default. Set it to a model installed on that server. [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs)
- `AI_TIMEOUT_MS` defaults to `30000` and accepts `100–120000`. It sets the client-side request deadline across quota checks, retries and backoff. A provider can bill work it has already accepted when the client aborts. [Gemini abort behaviour](https://googleapis.github.io/js-genai/release_docs/interfaces/types.GenerateContentConfig.html)
- `AI_MAX_INPUT_CHARS` defaults to `30000` and accepts `1–100000`. It caps source text in JavaScript UTF-16 code units before JSON encoding.
- `AI_MAX_OUTPUT_TOKENS` defaults to `4096` and accepts `64–16384`. The service caps returned JSON text at 512,000 UTF-16 code units and checks collection size and nesting before Zod validation. The HTTP adapters also limit their response envelopes to 2 MiB.
- `AI_MAX_RETRIES` defaults to `2` and accepts `0–4`. The budget counts retries after the first attempt. Transient provider errors can retry with backoff and jitter. Credential, quota and invalid-output failures finish immediately.
- `AI_RATE_LIMIT_PER_MINUTE` defaults to `10` and accepts `1–1000`.
- `AI_DAILY_REQUEST_LIMIT` defaults to `200` and accepts `1–100000`.
- `AI_JOB_IMPORT_ENABLED`, `AI_COMPANY_IMPORT_ENABLED`, `AI_SEO_GENERATION_ENABLED` and `AI_BULK_IMPORT_ENABLED` default to `false`. The job and company extractors each require their own flag. Both forms require the SEO flag and grant for optional SEO suggestions. Bulk import has no public AI endpoint.
- `AI_AUTO_PUBLISH` defaults to `false`. The status endpoint reports the setting as `autoPublishRequested`. Importer publication requires explicit staff action through existing lifecycle endpoints.

The API can start with an unconfigured provider. Missing settings are reported by the status endpoint and enforced before any provider call. The example file leaves all keys blank. If a real key was ever placed in an example file or shared in a log, revoke and replace it.

## Admin endpoints

- `GET /api/v1/admin/ai/status` requires `ai:read`. It returns the selected provider, model, enablement, missing setting names, limits and feature flags. It checks local configuration without making an inference request.
- `POST /api/v1/admin/ai/connection-test` requires `ai:test`. Use the standard staff session and allowed origin. Send an empty request or `{}`. It makes a real structured inference using a fixed synthetic input and returns `{ connected: true, provider, model }` in the usual API envelope. The probe can incur provider charges and consumes the same quotas as other calls.
- `GET /api/v1/admin/ai/jobs/options` and `GET /api/v1/admin/ai/companies/options` require the applicable extraction grant and return availability, character limit and SEO availability.
- `POST /api/v1/admin/ai/jobs/extract` and `POST /api/v1/admin/ai/companies/extract` require the applicable extraction and resource grants. See the [AI API guide](AI_API_GUIDE.md) for sample requests and exact permissions.

The configuration fields come from the API environment. The endpoints return no keys or connection addresses. The `ai:manage` resource grant covers all seven AI permissions. Run the normal deployment bootstrap (`npm run db:bootstrap`) to register the new permissions on an existing database, then assign individual grants through the existing role matrix. Newly registered permissions preserve existing role assignments. Super Admin already has the global management grant.

Common response codes include the following.

- `503 AI_DISABLED` means AI or the selected feature is disabled. `503 AI_NOT_CONFIGURED` identifies missing provider settings.
- `429 AI_RATE_LIMITED` and `429 AI_DAILY_LIMIT_EXCEEDED` identify the local minute and day limits. `429 AI_PROVIDER_QUOTA_EXCEEDED` comes from an upstream quota or throttling response.
- `503 AI_PROVIDER_AUTH_FAILED` identifies rejected upstream credentials or model access. `503 AI_PROVIDER_UNAVAILABLE` and `504 AI_TIMEOUT` identify operational failures.
- `502 AI_PROVIDER_REJECTED` identifies a rejected provider request. `502 AI_INVALID_OUTPUT` identifies an incomplete, malformed or out-of-schema response.
- `409 CONFLICT` means a matching request is running or has just completed. Retry after the first request finishes and the short cooldown passes. `413 PAYLOAD_TOO_LARGE` covers the 640 KiB JSON transport limit and the configured decoded source limit within the schema's hard ceiling.

## Usage and optional live verification

MongoDB collection `aiquotas` enforces fixed UTC minute and day budgets across staff, providers and replicas that share the same database. An atomic reservation is required for every outbound attempt, including retries and probes. The day resets at midnight UTC. If MongoDB is unavailable, requests fail before inference.

Collection `aiusages` records provider, model, operation, staff ID if available, attempt number, latency, status and available token counts. The API logs the same metadata as a warning if it cannot persist a usage record. Prompts, pasted content, responses and provider error bodies are excluded. The usage TTL is 30 days. Enable the schema indexes through the normal deployment index workflow when automatic indexing is disabled.

Collections `aijobextractions` and `aicompanyextractions` keep extraction outcome metadata for 30 days. Entries in `auditlogs` link accepted extraction attempts to staff actors. Collection `requestleases` keeps short-lived keyed digests, lease owner tokens and expiry times to prevent duplicate inference and concurrent matching creates across replicas. Run the deployment's normal `db:indexes` step when automatic indexing is off so MongoDB can expire these records.

The test suite mocks providers by default. To opt into one live probe using the configured provider and isolated test MongoDB, set `AI_ENABLED=true` and configure the provider in your private API environment, then run:

```powershell
$env:RUN_AI_LIVE_TEST = '1'
Push-Location apps/api
try {
  node ../../node_modules/vitest/vitest.mjs run tests/ai-service.test.ts --testNamePattern 'configured real provider'
} finally {
  Pop-Location
  Remove-Item Env:RUN_AI_LIVE_TEST
}
```
