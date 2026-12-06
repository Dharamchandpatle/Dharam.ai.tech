import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { syncRbac } from '../src/db/rbac';
import { Admin, AuditLog, Role, Session, User } from '../src/models';
import { mailOutbox } from '../src/services/mail/mail.service';
import { hashPassword } from '../src/utils/password';

const app = createApp();
const WEB = 'http://localhost:5173';
const PASSWORD = 'Sunrise2026';

/** Extracts `name=value` cookie pairs from a response. */
function cookies(res: request.Response): Record<string, string> {
  const raw = (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
  return Object.fromEntries(
    raw.map((c) => {
      const [pair] = c.split(';');
      const i = pair!.indexOf('=');
      return [pair!.slice(0, i), pair!.slice(i + 1)];
    }),
  );
}

const cookieHeader = (c: Record<string, string>) =>
  Object.entries(c)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');

function tokenFromLastMail(tag: string): string {
  const mail = [...mailOutbox].reverse().find((m) => m.tag === tag);
  if (!mail) throw new Error(`No ${tag} email captured`);
  const match = /token=([^&\s]+)/.exec(mail.text);
  return decodeURIComponent(match![1]!);
}

async function registerUser(email: string, name = 'Priya Sharma') {
  const res = await request(app).post('/api/v1/auth/register').send({ name, email, password: PASSWORD });
  return { res, jar: cookies(res) };
}

beforeEach(() => {
  mailOutbox.length = 0;
});

describe('job-seeker registration & session', () => {
  it('registers, sets httpOnly cookies and sends a verification email', async () => {
    const { res } = await registerUser('Priya@Example.com');
    expect(res.status).toBe(201);
    expect(res.body.data.account).toMatchObject({
      kind: 'User',
      email: 'priya@example.com',
      emailVerified: false,
      status: 'active',
    });
    expect(res.body.data.account).not.toHaveProperty('passwordHash');
    const setCookie = (res.headers['set-cookie'] as unknown as string[]).join('\n');
    expect(setCookie).toMatch(/js_at=.+HttpOnly/);
    expect(setCookie).toMatch(/js_rt=.+Path=\/api\/v1\/auth.+HttpOnly/);
    expect(mailOutbox.map((m) => m.tag)).toEqual(['verify_email']);
    expect(mailOutbox[0]!.text).toContain(`${WEB}/verify-email?token=`);
  });

  it('rejects duplicates (case-insensitive) and weak passwords', async () => {
    const dup = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Priya', email: 'PRIYA@example.com', password: PASSWORD })
      .expect(409);
    expect(dup.body.error.code).toBe('CONFLICT');
    const weak = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Rahul', email: 'rahul@example.com', password: 'password' })
      .expect(422);
    expect(weak.body.error.details[0]).toMatchObject({ path: 'password', message: 'Include at least one number' });
  });

  it('GET /session returns the account with cookies and null without', async () => {
    const { jar } = await registerUser('session@example.com');
    const withCookies = await request(app).get('/api/v1/auth/session').set('Cookie', cookieHeader(jar)).expect(200);
    expect(withCookies.body.data.account.email).toBe('session@example.com');
    const anon = await request(app).get('/api/v1/auth/session').expect(200);
    expect(anon.body.data.account).toBeNull();
  });

  it('GET /session silently rotates when only the refresh cookie is present', async () => {
    const { jar } = await registerUser('silent@example.com');
    const res = await request(app).get('/api/v1/auth/session').set('Cookie', `js_rt=${jar.js_rt}`).expect(200);
    expect(res.body.data.account.email).toBe('silent@example.com');
    expect(cookies(res).js_at).toBeTruthy();
    expect(cookies(res).js_rt).not.toBe(jar.js_rt);
  });

  it('GET /me requires authentication', async () => {
    const res = await request(app).get('/api/v1/auth/me').expect(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('accepts a Bearer access token as an alternative to cookies', async () => {
    const { jar } = await registerUser('bearer@example.com');
    const res = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${jar.js_at}`).expect(200);
    expect(res.body.data.account.email).toBe('bearer@example.com');
  });
});

describe('email verification', () => {
  it('verifies once with the emailed token', async () => {
    await registerUser('verify@example.com');
    const token = tokenFromLastMail('verify_email');
    const res = await request(app).post('/api/v1/auth/verify-email').send({ token }).expect(200);
    expect(res.body.data.account.emailVerified).toBe(true);
    await request(app).post('/api/v1/auth/verify-email').send({ token }).expect(400);
  });

  it('rejects expired tokens and supports resending', async () => {
    const { jar } = await registerUser('expired@example.com');
    const token = tokenFromLastMail('verify_email');
    await User.updateOne({ email: 'expired@example.com' }, { 'emailVerification.expiresAt': new Date(Date.now() - 1000) });
    const res = await request(app).post('/api/v1/auth/verify-email').send({ token }).expect(400);
    expect(res.body.error.message).toMatch(/expired/);

    await request(app).post('/api/v1/auth/resend-verification').set('Cookie', cookieHeader(jar)).expect(200);
    const fresh = tokenFromLastMail('verify_email');
    expect(fresh).not.toBe(token);
    await request(app).post('/api/v1/auth/verify-email').send({ token: fresh }).expect(200);
    await request(app).post('/api/v1/auth/resend-verification').set('Cookie', cookieHeader(jar)).expect(400);
  });
});

describe('login & brute-force protection', () => {
  beforeAll(async () => {
    await registerUser('login@example.com', 'Login User');
  });

  it('logs in with correct credentials', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'LOGIN@example.com', password: PASSWORD })
      .expect(200);
    expect(res.body.data.account.email).toBe('login@example.com');
    expect(cookies(res).js_at).toBeTruthy();
  });

  it('returns the same generic error for a wrong password and an unknown email', async () => {
    const wrong = await request(app).post('/api/v1/auth/login').send({ email: 'login@example.com', password: 'Nope12345' }).expect(401);
    const unknown = await request(app).post('/api/v1/auth/login').send({ email: 'ghost@example.com', password: 'Nope12345' }).expect(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('locks the account after repeated failures, even for the right password', async () => {
    await registerUser('lock@example.com');
    for (let i = 0; i < 5; i++) {
      await request(app).post('/api/v1/auth/login').send({ email: 'lock@example.com', password: 'Wrong1234' }).expect(401);
    }
    const locked = await request(app).post('/api/v1/auth/login').send({ email: 'lock@example.com', password: PASSWORD }).expect(429);
    expect(locked.body.error.message).toMatch(/Try again in 15 minutes/);
  });

  it('blocks suspended accounts', async () => {
    await registerUser('suspended@example.com');
    await User.updateOne({ email: 'suspended@example.com' }, { status: 'suspended' });
    await request(app).post('/api/v1/auth/login').send({ email: 'suspended@example.com', password: PASSWORD }).expect(403);
  });
});

describe('refresh rotation & logout', () => {
  it('rotates refresh tokens and detects reuse of a rotated token', async () => {
    const { jar } = await registerUser('rotate@example.com');
    const first = await request(app).post('/api/v1/auth/refresh').set('Cookie', `js_rt=${jar.js_rt}`).expect(200);
    const rotated = cookies(first).js_rt!;
    expect(rotated).not.toBe(jar.js_rt);

    // Within the grace window an old token is simply rejected (multi-tab race), family survives.
    const raced = await request(app).post('/api/v1/auth/refresh').set('Cookie', `js_rt=${jar.js_rt}`).expect(409);
    expect(raced.headers['set-cookie']).toBeUndefined();
    const second = await request(app).post('/api/v1/auth/refresh').set('Cookie', `js_rt=${rotated}`).expect(200);
    const latest = cookies(second).js_rt!;

    // Outside the grace window, replaying a rotated token is treated as theft → whole family revoked.
    await Session.updateMany({ revokedReason: 'rotated' }, { revokedAt: new Date(Date.now() - 60_000) });
    await request(app).post('/api/v1/auth/refresh').set('Cookie', `js_rt=${rotated}`).expect(401);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', `js_rt=${latest}`).expect(401);
    const reuse = await Session.countDocuments({ revokedReason: 'reuse_detected' });
    expect(reuse).toBeGreaterThan(0);
  });

  it('rejects missing and forged refresh tokens', async () => {
    await request(app).post('/api/v1/auth/refresh').expect(401);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', 'js_rt=not.a.jwt').expect(401);
  });

  it('logout revokes the session and clears cookies', async () => {
    const { jar } = await registerUser('logout@example.com');
    const res = await request(app).post('/api/v1/auth/logout').set('Cookie', cookieHeader(jar)).expect(200);
    expect((res.headers['set-cookie'] as unknown as string[]).join('\n')).toMatch(/js_at=;/);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', `js_rt=${jar.js_rt}`).expect(401);
  });

  it('logout-all revokes every device', async () => {
    const { jar: deviceA } = await registerUser('alldevices@example.com');
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'alldevices@example.com', password: PASSWORD });
    const deviceB = cookies(login);
    await request(app).post('/api/v1/auth/logout-all').set('Cookie', cookieHeader(deviceA)).expect(200);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', `js_rt=${deviceB.js_rt}`).expect(401);
  });
});

describe('password reset & change', () => {
  it('responds identically for unknown emails and sends nothing', async () => {
    const res = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'nobody@example.com' }).expect(200);
    expect(res.body.data.message).toMatch(/If an account exists/);
    expect(mailOutbox).toHaveLength(0);
  });

  it('resets via emailed token, revokes sessions, and the token is single-use', async () => {
    const { jar } = await registerUser('reset@example.com');
    await request(app).post('/api/v1/auth/forgot-password').send({ email: 'reset@example.com' }).expect(200);
    const mail = mailOutbox.find((m) => m.tag === 'reset_password')!;
    expect(mail.text).toContain('&type=user');
    const token = tokenFromLastMail('reset_password');

    await request(app).post('/api/v1/auth/reset-password').send({ token, password: 'NewPass2026' }).expect(200);
    expect(mailOutbox.some((m) => m.tag === 'password_changed')).toBe(true);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', `js_rt=${jar.js_rt}`).expect(401);
    await request(app).post('/api/v1/auth/login').send({ email: 'reset@example.com', password: PASSWORD }).expect(401);
    await request(app).post('/api/v1/auth/login').send({ email: 'reset@example.com', password: 'NewPass2026' }).expect(200);
    await request(app).post('/api/v1/auth/reset-password').send({ token, password: 'Another2026' }).expect(400);

    const audit = await AuditLog.findOne({ action: 'auth.password_reset', 'actor.email': 'reset@example.com' });
    expect(audit).not.toBeNull();
  });

  it('changes password: verifies the current one, signs out other devices, keeps this one', async () => {
    const { jar: thisDevice } = await registerUser('change@example.com');
    const other = cookies(await request(app).post('/api/v1/auth/login').send({ email: 'change@example.com', password: PASSWORD }));

    const bad = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Cookie', cookieHeader(thisDevice))
      .send({ currentPassword: 'Wrong1234', newPassword: 'Changed2026' })
      .expect(422);
    expect(bad.body.error.details[0].path).toBe('currentPassword');

    const ok = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Cookie', cookieHeader(thisDevice))
      .send({ currentPassword: PASSWORD, newPassword: 'Changed2026' })
      .expect(200);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', `js_rt=${other.js_rt}`).expect(401);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', `js_rt=${cookies(ok).js_rt}`).expect(200);
  });
});

describe('profile', () => {
  it('updates name and normalises Indian mobile numbers', async () => {
    const { jar } = await registerUser('profile@example.com');
    const res = await request(app)
      .patch('/api/v1/auth/me')
      .set('Cookie', cookieHeader(jar))
      .send({ name: 'Priya S.', phone: '+91 98765 43210' })
      .expect(200);
    expect(res.body.data.account).toMatchObject({ name: 'Priya S.', phone: '9876543210' });
    await request(app).patch('/api/v1/auth/me').set('Cookie', cookieHeader(jar)).send({ phone: '12345' }).expect(422);
  });
});

describe('employer & admin accounts', () => {
  it('registers employers as pending and keeps account types separate', async () => {
    const res = await request(app)
      .post('/api/v1/auth/employer/register')
      .send({ name: 'Anil Rao', email: 'hr@acme.example', password: PASSWORD, companyName: 'Acme Pvt Ltd', phone: '9876543210' })
      .expect(201);
    expect(res.body.data.account).toMatchObject({ kind: 'Employer', status: 'pending', companyName: 'Acme Pvt Ltd' });
    expect(mailOutbox.map((m) => m.tag).sort()).toEqual(['employer_received', 'verify_email']);

    await request(app).post('/api/v1/auth/login').send({ email: 'hr@acme.example', password: PASSWORD }).expect(401);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'hr@acme.example', password: PASSWORD, accountType: 'employer' })
      .expect(200);
    expect(login.body.data.account.kind).toBe('Employer');
  });

  it('admin login embeds role permissions and is audited', async () => {
    await syncRbac();
    const role = await Role.findOne({ slug: 'super_admin' });
    await Admin.create({ name: 'Root Admin', email: 'root@jobsetu.example', role: role!._id, passwordHash: await hashPassword(PASSWORD) });

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'root@jobsetu.example', password: PASSWORD, accountType: 'admin' })
      .expect(200);
    expect(res.body.data.account).toMatchObject({ kind: 'Admin', role: { slug: 'super_admin' } });
    expect(res.body.data.account.permissions).toContain('*:manage');
    expect(await AuditLog.countDocuments({ action: 'auth.login', 'actor.email': 'root@jobsetu.example' })).toBe(1);

    // Staff cannot edit their own profile through the self-service endpoint.
    await request(app).patch('/api/v1/auth/me').set('Cookie', cookieHeader(cookies(res))).send({ name: 'X Y' }).expect(403);
  });
});

describe('CSRF origin check', () => {
  it('blocks state-changing requests from foreign origins', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: 'login@example.com', password: PASSWORD })
      .expect(403);
    expect(res.body.error.message).toBe('Cross-site request blocked');
  });

  it('allows the configured web origin and safe methods from anywhere', async () => {
    await request(app).post('/api/v1/auth/login').set('Origin', WEB).send({ email: 'login@example.com', password: PASSWORD }).expect(200);
    await request(app).get('/api/v1/auth/session').set('Origin', 'https://evil.example').expect(200);
  });
});
