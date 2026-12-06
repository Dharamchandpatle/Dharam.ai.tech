# AI service configuration

The Express API hosts the AI service. Configure it in the private `apps/api/.env` file for local development or in the API deployment's secret store. Keep provider credentials out of Vite's environment. The API declares `@google/genai` at `^2.32.0` for Gemini, `zod` at `^3.25.76` for validation and `mongoose` at `^8.16.0` for MongoDB. OpenAI Responses, Claude Messages and Ollama Chat use Node's built-in `fetch`. Node 20.19 or later satisfies the repository's runtime requirement.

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
