import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import request from 'supertest';
import { beforeAll, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app';
import { Admin, Article, AuditLog, Job, Role } from '../src/models';
import { mailOutbox } from '../src/services/mail/mail.service';
import { verifyPassword } from '../src/utils/password';
import { cookieHeader, cookies, signUp } from './helpers';

/**
 * The CLI and API use separate processes connected to the same named database on the test MongoDB server.
 */

const app = createApp();
const WEB = 'http://localhost:5173';
const EMAIL = 'owner.test@example.org';
const PASSWORD = 'Owner-Test-Pass-2026';
const NEW_PASSWORD = 'Reset-Pass-Test-2032';

/** Staff modules the Super Admin must reach. Each path is a GET under /api/v1/admin. */
const SUPER_ADMIN_MODULES = [
  '/me',
  '/jobs',
  '/companies',
  '/company-verifications',
  '/submissions',
  '/users',
  '/staff',
  '/roles',
  '/reports',
  '/audit',
  '/settings',
  '/email-logs',
  '/categories',
  '/skills',
  '/locations',
  '/articles',
  '/seo/overview',
  '/import/sources',
  '/analytics/overview?from=2026-01-01&to=2026-01-31',
  '/notifications/analytics',
];

let sessionCookie = '';

const exec = promisify(execFile);

async function runSeed(args: string[] = [], overrides: NodeJS.ProcessEnv = {}) {
  const uri = new URL(inject('mongoUri'));
  uri.pathname = `/${mongoose.connection.name}`;
  const npmCli = process.env.npm_execpath;
  const command = npmCli
    ? [npmCli, 'run', 'db:seed', '--', ...args]
    : ['--import', 'tsx', 'apps/api/src/db/seed-cli.ts', ...args];
  return exec(process.execPath, command, {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      MONGODB_IN_MEMORY: 'false',
      MONGODB_URI: uri.toString(),
      ADMIN_EMAIL: '',
      ADMIN_PASSWORD: '',
      ADMIN_NAME: '',
      SEED_ADMIN_NAME: 'Test Super Admin',
      SEED_ADMIN_EMAIL: `  ${EMAIL.toUpperCase()}  `,
      SEED_ADMIN_PASSWORD: PASSWORD,
      ...overrides,
    },
    timeout: 30_000,
  });
}

beforeAll(async () => {
  const { stdout, stderr } = await runSeed();
  expect(stdout).toContain(`Verified MongoDB connection to database ${mongoose.connection.name}.`);
  expect(stdout).toContain('[created]');
  expect(`${stdout}${stderr}`.includes(PASSWORD)).toBe(false);
});

function staffSignIn(password: string, email = EMAIL) {
  return request(app).post('/api/v1/auth/login').set('Origin', WEB).send({ email, password, accountType: 'admin' });
}

async function waitForResetToken(fromIndex: number): Promise<string> {
  for (let i = 0; i < 60; i++) {
    for (const msg of mailOutbox.slice(fromIndex)) {
      const match = JSON.stringify(msg).match(/reset-password\?token=([^&"\\\s]+)/);
      if (match) return decodeURIComponent(match[1]!);
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('The reset email was not delivered in time');
}

describe('initial Super Admin', () => {
  it('the account exists once, is active and verified, and its password is a bcrypt hash', async () => {
    const accounts = await Admin.find({ email: EMAIL }).select('+passwordHash status emailVerifiedAt role').lean();
    expect(accounts).toHaveLength(1);
    expect(accounts[0]!.status).toBe('active');
    expect(accounts[0]!.emailVerifiedAt).toBeTruthy();
    expect(await verifyPassword(PASSWORD, accounts[0]!.passwordHash)).toBe(true);
    expect((await Role.findById(accounts[0]!.role).lean())?.slug).toBe('super_admin');
    expect(await Job.countDocuments()).toBe(0);
    expect(await Article.countDocuments()).toBe(0);
  });

  it('refuses to seed an in-memory database', async () => {
    await expect(runSeed([], { MONGODB_IN_MEMORY: 'true' })).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('requires persistent MongoDB') });
  });

  it('rejects in-memory MongoDB in production before attempting to seed', async () => {
    await expect(runSeed([], {
      NODE_ENV: 'production',
      MONGODB_IN_MEMORY: 'true',
      COOKIE_SECURE: 'true',
      JWT_ACCESS_SECRET: 'test-production-access-placeholder-000001',
      JWT_REFRESH_SECRET: 'test-production-refresh-placeholder-000002',
      RESEND_API_KEY: 'test-placeholder',
    })).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('MONGODB_IN_MEMORY: Not allowed in production') });
  });

  it('can be rerun without a password after setup, preserving the bcrypt hash and account count', async () => {
    const before = await Admin.findOne({ email: EMAIL }).select('+passwordHash').lean();
    const { stdout, stderr } = await runSeed([], { SEED_ADMIN_PASSWORD: '' });
    expect(stdout).toContain('[unchanged]');
    expect(`${stdout}${stderr}`.includes(before!.passwordHash)).toBe(false);
    expect(await Admin.countDocuments({ email: EMAIL })).toBe(1);
    const after = await Admin.findOne({ email: EMAIL }).select('+passwordHash').lean();
    expect(after!.passwordHash === before!.passwordHash).toBe(true);
  });

  it('rejects a wrong password with a clear message and sets no session cookie', async () => {
    const res = await staffSignIn('Not-The-Password-2026').expect(401);
    expect(res.text).toContain('Incorrect email or password');
    expect(Object.keys(cookies(res))).toHaveLength(0);
  });

  it('signs in with the configured account and issues session cookies', async () => {
    const res = await staffSignIn(PASSWORD, ` ${EMAIL.toUpperCase()} `).expect(200);
    expect(res.headers['access-control-allow-origin']).toBe(WEB);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    const issued = cookies(res);
    expect(Object.keys(issued)).toEqual(expect.arrayContaining(['js_at', 'js_rt']));
    sessionCookie = cookieHeader(issued);
    const session = await request(app).get('/api/v1/auth/session').set('Cookie', sessionCookie).expect(200);
    expect(session.body.data.account).toMatchObject({ kind: 'Admin', role: { slug: 'super_admin' }, permissions: ['*:manage'] });
  });

  it('can reach every listed admin module', async () => {
    for (const path of SUPER_ADMIN_MODULES) {
      const res = await request(app).get(`/api/v1/admin${path}`).set('Cookie', sessionCookie);
      expect(res.status, `GET /api/v1/admin${path}`).toBe(200);
    }
  });

  it('is refused by the staff gate when the account is suspended', async () => {
    await Admin.updateOne({ email: EMAIL }, { $set: { status: 'suspended' } });
    try {
      const res = await request(app).get('/api/v1/admin/jobs').set('Cookie', sessionCookie);
      expect([401, 403]).toContain(res.status);
    } finally {
      await Admin.updateOne({ email: EMAIL }, { $set: { status: 'active' } });
    }
  });

  it('a normal job seeker cannot reach any admin route', async () => {
    const seeker = await signUp(app, 'seeker.not.staff@example.org');
    for (const path of SUPER_ADMIN_MODULES) {
      const res = await request(app).get(`/api/v1/admin${path}`).set('Cookie', seeker.cookie);
      expect(res.status, `GET /api/v1/admin${path}`).toBe(403);
    }
  });

  it('forgot-password gives the same response whether or not the email has an account', async () => {
    const known = await request(app).post('/api/v1/auth/forgot-password').set('Origin', WEB).send({ email: EMAIL, accountType: 'admin' });
    const unknown = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('Origin', WEB)
      .send({ email: 'nobody.here@example.org', accountType: 'admin' });
    // Compare the business payload only: each response carries its own requestId.
    expect(known.status).toBe(unknown.status);
    expect(known.body.data).toEqual(unknown.body.data);
  });

  it('a reset link sets a new password once; the old password stops working', async () => {
    const start = mailOutbox.length;
    await request(app).post('/api/v1/auth/forgot-password').set('Origin', WEB).send({ email: EMAIL, accountType: 'admin' }).expect(200);
    const token = await waitForResetToken(start);

    await request(app)
      .post('/api/v1/auth/reset-password')
      .set('Origin', WEB)
      .send({ token, password: NEW_PASSWORD, accountType: 'admin' })
      .expect(200);

    await staffSignIn(NEW_PASSWORD).expect(200);
    await staffSignIn(PASSWORD).expect(401);

    // Single use: the same link cannot be used again.
    const reused = await request(app)
      .post('/api/v1/auth/reset-password')
      .set('Origin', WEB)
      .send({ token, password: 'Another-Pass-Test-2033', accountType: 'admin' });
    expect(reused.status).toBe(400);
  });

  it('records sign-in and password reset in the audit log', async () => {
    expect(await AuditLog.countDocuments({ action: 'auth.login' })).toBeGreaterThan(0);
    expect(await AuditLog.countDocuments({ action: 'auth.password_reset' })).toBeGreaterThan(0);
  });

  it('rotates the password through the CLI and immediately rejects the old access and refresh cookies', async () => {
    const previous = cookieHeader(cookies(await staffSignIn(NEW_PASSWORD).expect(200)));
    const { stdout } = await runSeed(['--rotate-password']);
    expect(stdout).toContain('[password_rotated]');
    await request(app).get('/api/v1/admin/jobs').set('Cookie', previous).expect(401);
    await request(app).get('/api/v1/auth/sessions').set('Cookie', previous).expect(401);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', previous).expect(401);
    const session = await request(app).get('/api/v1/auth/session').set('Cookie', previous).expect(200);
    expect(session.body.data.account).toBeNull();
    await staffSignIn(NEW_PASSWORD).expect(401);
    await staffSignIn(PASSWORD).expect(200);
    expect(await Admin.countDocuments({ email: EMAIL })).toBe(1);
  });
});
