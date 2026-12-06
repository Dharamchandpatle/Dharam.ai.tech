#!/usr/bin/env node
/**
 * Smoke-checks a running stack.
 *   npm run health                      → http://localhost:4000 (API) + http://localhost:5173 (web)
 *   API_URL=https://api.example.in WEB_URL=https://example.in npm run health
 * Exits non-zero if any check fails, so it can gate deploys in CI.
 */
const API_URL = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
const WEB_URL = (process.env.WEB_URL ?? 'http://localhost:5173').replace(/\/$/, '');
const webOrigin = new URL(WEB_URL).origin;
const localWeb = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(WEB_URL).hostname);

const checks = [
  { name: 'API liveness', url: `${API_URL}/health`, expect: (b) => b?.data?.status === 'ok' },
  {
    name: 'API readiness (MongoDB)',
    url: `${API_URL}/health/ready`,
    expect: (b) => b?.data?.checks?.database?.status === 'up',
    detail: (b) => `db ${b?.data?.checks?.database?.latencyMs ?? '?'}ms`,
  },
  {
    name: 'Jobs endpoint',
    url: `${API_URL}/api/v1/jobs?limit=1`,
    expect: (b) => b?.success === true && Array.isArray(b.data),
    detail: (b) => `${b?.meta?.pagination?.total ?? 0} open jobs`,
  },
  { name: 'Web app', url: WEB_URL, html: true },
  ...(localWeb ? [{
    name: 'Web → API proxy',
    url: `${WEB_URL}/api/v1/meta/stats`,
    expect: (b) => b?.success === true,
  }] : [{
    name: 'Credentialed frontend CORS',
    url: `${API_URL}/api/v1/auth/providers`,
    headers: { Origin: webOrigin },
    expect: (body, response) => body?.success === true &&
      response.headers.get('access-control-allow-origin') === webOrigin &&
      response.headers.get('access-control-allow-credentials') === 'true',
  }]),
];

let failed = 0;
for (const c of checks) {
  const started = Date.now();
  try {
    const res = await fetch(c.url, { headers: c.headers, signal: AbortSignal.timeout(10_000) });
    const ms = Date.now() - started;
    if (c.html) {
      const text = await res.text();
      if (!res.ok || !text.includes('<div id="root">')) throw new Error(`HTTP ${res.status}`);
      console.log(`✓ ${c.name} (${ms}ms)`);
      continue;
    }
    const body = await res.json().catch(() => null);
    if (!res.ok || !c.expect(body, res)) throw new Error(`HTTP ${res.status} ${JSON.stringify(body?.error ?? '')}`);
    console.log(`✓ ${c.name} (${ms}ms)${c.detail ? ` — ${c.detail(body)}` : ''}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    failed++;
    console.log(`✗ ${c.name}: ${msg}`);
  }
}

if (failed) {
  console.log(`\n${failed} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll checks passed.');
