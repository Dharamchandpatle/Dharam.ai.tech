import { describe, expect, it, vi } from 'vitest';

const atlas = 'mongodb+srv://fixture-user:fixture-password@cluster.example.mongodb.net';
const database = '/DharamAiTech';

async function validateProductionEnv(uri?: string, inMemory = 'false') {
  const env = {
    NODE_ENV: 'production',
    MONGODB_URI: uri,
    MONGODB_IN_MEMORY: inMemory,
    WEB_APP_URL: 'https://web.example.com',
    PUBLIC_API_ORIGIN: 'https://api.example.com',
    COOKIE_SECURE: 'true',
    JWT_ACCESS_SECRET: 'fixture-access-secret-for-env-validation',
    JWT_REFRESH_SECRET: 'fixture-refresh-secret-for-env-validation',
    RESEND_API_KEY: 'fixture-resend-key',
    MAIL_FROM: 'Fixture <no-reply@example.com>',
  };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);

  const rejected = new Error('Environment validation exited');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
    throw rejected;
  });
  vi.resetModules();
  try {
    await import('../src/config/env');
    return { status: 0, stderr: '' };
  } catch (error) {
    if (error !== rejected) throw error;
    expect(exit).toHaveBeenCalledWith(1);
    return { status: 1, stderr: log.mock.calls.map(([message]) => String(message)).join('\n') };
  } finally {
    exit.mockRestore();
    log.mockRestore();
    vi.unstubAllEnvs();
  }
}

describe('production MongoDB environment validation', () => {
  it.each([
    ['the exact database name', `${atlas}${database}`],
    ['Atlas connection options', `${atlas}${database}?retryWrites=true&w=majority&appName=Cluster0&authSource=admin`],
    ['percent-encoded credentials', `mongodb+srv://fixture%40user:p%40ss%3Aword%2F%23@cluster.example.mongodb.net${database}`],
    ['a percent-encoded database name', `${atlas}/%44haramAiTech`],
    ['an uppercase DNS hostname', `mongodb+srv://fixture-user:fixture-password@CLUSTER.EXAMPLE.MONGODB.NET${database}`],
    ['a fully qualified DNS hostname', `${atlas}.${database}`],
    ['explicit TLS verification', `${atlas}${database}?tls=true&tlsAllowInvalidCertificates=false&tlsAllowInvalidHostnames=false`],
  ])('accepts a URI with %s', async (_name, uri) => {
    const result = await validateProductionEnv(uri);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it.each([
    ['missing URI', undefined],
    ['malformed URI', 'not-a-mongodb-uri'],
    ['Atlas template without a database', `${atlas}/?retryWrites=true&w=majority`],
    ['database name only in the query', `${atlas}/?dbName=DharamAiTech`],
    ['legacy example database', `${atlas}/jobsetu`],
    ['driver default database', `${atlas}/test`],
    ['wrong database casing', `${atlas}/dharamaitech`],
    ['extra database path segment', `${atlas}${database}/extra`],
    ['standard MongoDB protocol', `${atlas.replace('mongodb+srv:', 'mongodb:')}${database}`],
    ['non-Atlas hostname', `${atlas}.example.com${database}`],
    ['SRV URI with a port', `${atlas}:27017${database}`],
    ['malformed credential encoding', `mongodb+srv://fixture-user:fixture-password%ZZ@cluster.example.mongodb.net${database}`],
    ['unescaped credential separator', `mongodb+srv://fixture-user:fixture-password@word@cluster.example.mongodb.net${database}`],
    ['URI fragment', `${atlas}${database}#fragment`],
    ['TLS disabled', `${atlas}${database}?ssl=false`],
    ['TLS certificate verification disabled', `${atlas}${database}?tlsAllowInvalidCertificates=true`],
    ['TLS hostname verification disabled', `${atlas}${database}?tlsAllowInvalidHostnames=true`],
    ['TLS verification disabled', `${atlas}${database}?tlsInsecure=true`],
  ])('rejects %s', async (_name, uri) => {
    const result = await validateProductionEnv(uri);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('MONGODB_URI:');
    expect(result.stderr).not.toContain('fixture-password');
  });

  it('forbids in-memory MongoDB in production', async () => {
    const result = await validateProductionEnv(`${atlas}${database}`, 'true');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('MONGODB_IN_MEMORY: Not allowed in production');
  });
});
