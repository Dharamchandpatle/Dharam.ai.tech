import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { seedDatabase } from '../src/db/seed';
import { syncRbac } from '../src/db/rbac';
import { User } from '../src/models';
import { CHROME_UA, PASSWORD, signUp } from './helpers';

const app = createApp();
const WEB = 'http://localhost:5173';

beforeAll(async () => {
  await seedDatabase({ reset: true });
  await syncRbac();
});

describe('HTTP hardening headers', () => {
  it('does not advertise the framework and sends a locked-down content policy', async () => {
    const res = await request(app).get('/health').expect(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-frame-options'] ?? res.headers['content-security-policy']).toBeTruthy();
  });

  it('answers CORS only for the configured web origin', async () => {
    const allowed = await request(app).get('/api/v1/jobs').set('Origin', WEB).expect(200);
    expect(allowed.headers['access-control-allow-origin']).toBe(WEB);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const foreign = await request(app).get('/api/v1/jobs').set('Origin', 'https://evil.example').expect(200);
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('refuses unsafe requests from a foreign origin before any handler runs', async () => {
    const res = await request(app).post('/api/v1/auth/login').set('Origin', 'https://evil.example').send({ email: 'a@b.example', password: 'x' }).expect(403);
    expect(res.body.success).toBe(false);
  });
});

describe('injection and malformed input', () => {
  it('rejects oversized arrays before schema validation', async () => {
    const res = await request(app).post('/api/v1/auth/login').set('Origin', WEB)
      .send({ email: Array.from({ length: 1_001 }, () => 0), password: PASSWORD, accountType: 'admin' })
      .expect(413);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('refuses an operator object in place of an email (NoSQL injection through the login body)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', WEB)
      .set('User-Agent', CHROME_UA)
      .send({ email: { $ne: null }, password: PASSWORD, accountType: 'user' });
    expect([400, 422]).toContain(res.status);
    expect(res.body.success).toBe(false);
  });

  it('refuses an operator object in a query string (NoSQL injection through list filters)', async () => {
    const res = await request(app).get('/api/v1/jobs').query({ q: { $ne: '' } });
    expect([400, 422]).toContain(res.status);
    expect(res.body.success).toBe(false);
  });

  it('refuses a request body larger than the 100 KB limit', async () => {
    const big = 'x'.repeat(150_000);
    const res = await request(app).post('/api/v1/auth/login').set('Origin', WEB).set('Content-Type', 'application/json').send(`{"email":"${big}"}`);
    expect(res.status).toBe(413);
  });
});

describe('mass assignment', () => {
  it('ignores privilege and verification fields sent at sign-up', async () => {
    const email = 'mass.assign@security.example';
    await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', WEB)
      .set('User-Agent', CHROME_UA)
      .send({ name: 'Mass Assign', email, password: PASSWORD, role: 'super_admin', roleSlug: 'super_admin', status: 'active', emailVerifiedAt: new Date(), isAdmin: true, _id: '000000000000000000000001' })
      .expect(201);
    const doc = await User.findOne({ email }).lean<Record<string, unknown>>();
    expect(doc).toBeTruthy();
    expect(doc!.emailVerifiedAt ?? null).toBeNull();
    expect(doc!.isAdmin).toBeUndefined();
    expect(doc!.roleSlug).toBeUndefined();
    expect(String(doc!._id)).not.toBe('000000000000000000000001');
  });

  it('cannot change its own status or verification through the profile endpoint', async () => {
    const { cookie } = await signUp(app, 'profile.mass@security.example');
    await request(app).patch('/api/v1/auth/me').set('Origin', WEB).set('Cookie', cookie).send({ name: 'Renamed', status: 'active', emailVerifiedAt: new Date() }).expect(200);
    const doc = await User.findOne({ email: 'profile.mass@security.example' }).lean<Record<string, unknown>>();
    expect(doc!.emailVerifiedAt ?? null).toBeNull();
  });
});

describe('a suspended account loses access at once', () => {
  it('an access token issued before suspension stops working on the next request', async () => {
    const email = 'suspend.token@security.example';
    const { cookie } = await signUp(app, email);
    await request(app).get('/api/v1/auth/me').set('Cookie', cookie).expect(200);

    await User.updateOne({ email }, { $set: { status: 'suspended' } });

    const after = await request(app).get('/api/v1/auth/me').set('Cookie', cookie).expect(401);
    expect(after.body.success).toBe(false);
  });

  it('an unsuspended account keeps access', async () => {
    const email = 'keep.access@security.example';
    const { cookie } = await signUp(app, email);
    await request(app).get('/api/v1/auth/me').set('Cookie', cookie).expect(200);
  });
});
