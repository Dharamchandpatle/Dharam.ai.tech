import request from 'supertest';
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { Types } from 'mongoose';
import { createApp } from '../src/app';
import { syncRbac } from '../src/db/rbac';
import { seedDatabase } from '../src/db/seed';
import { Admin, EmailLog, Role } from '../src/models';
import { maskRecipient, setMailProviderForTests, type MailProvider } from '../src/services/mail/mail.service';
import { hashPassword } from '../src/utils/password';
import { cookieHeader, cookies, PASSWORD, signUp } from './helpers';

const app = createApp();
const WEB = 'http://localhost:5173';

async function staffCookie(role: string, email: string): Promise<string> {
  const r = await Role.findOne({ slug: role }).select('_id').lean<{ _id: Types.ObjectId }>();
  await Admin.create({ name: `${role} viewer`, email, role: r!._id, passwordHash: await hashPassword(PASSWORD) });
  const res = await request(app).post('/api/v1/auth/login').set('Origin', WEB).send({ email, password: PASSWORD, accountType: 'admin' }).expect(200);
  return cookieHeader(cookies(res));
}

let superCookie: string;
let analystCookie: string;

beforeAll(async () => {
  await seedDatabase({ reset: true });
  await syncRbac();
  superCookie = await staffCookie('super_admin', 'mail-super@logs.example');
  analystCookie = await staffCookie('analyst', 'mail-analyst@logs.example');
});

afterEach(() => {
  setMailProviderForTests(null);
});

describe('email delivery log', () => {
  it('records a successful delivery with a masked recipient and no message body', async () => {
    await signUp(app, 'email-log-user@logs.example', 'Log User');
    const entry = await EmailLog.findOne({ to: 'e***@logs.example' }).sort({ createdAt: -1 }).lean();
    expect(entry).not.toBeNull();
    expect(entry!.status).toBe('sent');
    expect(entry!.provider).toBe('memory');
    expect(entry!.tag).toBeTruthy();
    // The body contains the verification link. None of it may be stored.
    expect(JSON.stringify(entry)).not.toMatch(/token=|http|PASSWORD|<html/i);
  });

  it('a failing provider is logged as failed, and the user-facing response does not change', async () => {
    const broken: MailProvider = {
      name: 'custom',
      async send() {
        throw new Error('provider unreachable');
      },
    };
    setMailProviderForTests(broken);
    // Asking for a reset must give the same answer whether or not delivery works, so no account is revealed.
    const res = await request(app).post('/api/v1/auth/forgot-password').set('Origin', WEB).send({ email: 'email-log-user@logs.example', accountType: 'user' }).expect(200);
    expect(res.body.data).toBeDefined();
    await vi.waitFor(async () => {
      const failed = await EmailLog.findOne({ status: 'failed', provider: 'custom' }).lean();
      expect(failed?.error).toBe('provider unreachable');
    }, { timeout: 5000 });
  });

  it('staff with audit_log:read can list the log, filter it, and see only masked addresses', async () => {
    const res = await request(app).get('/api/v1/admin/email-logs?status=failed').set('Cookie', superCookie).expect(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    expect(res.body.data.every((e: { status: string }) => e.status === 'failed')).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('email-log-user@logs.example');
  });

  it('an analyst cannot read delivery logs', async () => {
    await request(app).get('/api/v1/admin/email-logs').set('Cookie', analystCookie).expect(403);
  });

  it('masks recipients consistently', () => {
    expect(maskRecipient('worried.candidate@example.com')).toBe('w***@example.com');
    expect(maskRecipient('not-an-address')).toBe('***');
  });
});
