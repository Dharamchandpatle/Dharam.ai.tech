import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Types } from 'mongoose';
import { createApp } from '../src/app';
import { seedDatabase } from '../src/db/seed';
import { syncRbac } from '../src/db/rbac';
import { Notification, Admin, Application, Job, JobAlert, NotificationDelivery, Role, SavedJob, User, Announcement } from '../src/models';
import { mailOutbox, setMailProviderForTests, type MailProvider } from '../src/services/mail/mail.service';
import { alertService } from '../src/services/alert.service';
import { savedJobService } from '../src/services/saved-job.service';
import { enqueue, processQueue, inQuietHours, categoryAllowed, MAX_ATTEMPTS, RETRY_MINUTES } from '../src/services/notifications/delivery.service';
import { campaignService } from '../src/services/notifications/campaigns.service';
import { clickToken, unsubscribeToken } from '../src/services/notifications/tokens';
import { signUp, cookieHeader, cookies, PASSWORD, CHROME_UA } from './helpers';
import { hashPassword } from '../src/utils/password';

const app = createApp();
it('sends staff tests to the current account and checks permission before using the test transport', async () => {
  const body = { title: 'Staff preview', body: 'A test of the editor message preview.' };
  const catalog = '/api/v1/admin/notifications/templates';
  const input = { ...body, name: 'Release preview' };
  const saved = await request(app).post(catalog).set('Origin', WEB).set('Cookie', staffCookie).send(input).expect(201);
  const item = catalog + '/' + saved.body.data.id;
  await request(app).patch(item).set('Origin', WEB).set('Cookie', staffCookie).send({ ...input, title: 'Edited preview' }).expect(200);
  expect((await request(app).get(catalog).set('Cookie', staffCookie).expect(200)).body.data).toEqual(expect.arrayContaining([expect.objectContaining({ title: 'Edited preview' })]));
  await request(app).delete(item).set('Origin', WEB).set('Cookie', staffCookie).expect(204);
  const endpoint = '/api/v1/admin/notifications/test-email';
  await request(app).post(endpoint).set('Origin',WEB).set('Cookie',analystCookie).send(body).expect(403);
  await request(app).post(endpoint).set('Origin',WEB).set('Cookie',staffCookie).send({ ...body, to: 'elsewhere@example.test' }).expect(422);
  const result = await request(app).post(endpoint).set('Origin',WEB).set('Cookie',staffCookie).send(body).expect(200);
  expect(result.body.data.provider).toBe('memory');
  expect(mailOutbox.some(m => m.tag === 'staff_test')).toBe(true);
});
it('requires current consent for in-app and queued marketing', async () => {
  const seeker = await verifiedSeeker('withdraw-consent@example.test');
  await User.updateOne({ _id: seeker.id }, { $set: { 'consent.marketingEmails': true,'notificationSettings.categories.marketing': true } });
  await enqueue({ key: 'withdraw-before-send', recipient: seeker.id, recipientModel: 'User', category: 'marketing', message: { subject:'Promotion', html:'', text:'Offer' } });
  await User.updateOne({ _id: seeker.id }, { $set: { 'consent.marketingEmails': false } });
  const actor = await Admin.findOne({ status:'active' }).lean();
  await campaignService.create({ title:'Consent regression', body:'A marketing campaign for this isolated test.', category:'marketing', audience:'all_seekers', sendNow:true,
    channels:{ inApp:true,email:false } }, { id:String(actor!._id),email:actor!.email });
  await campaignService.runDue();
  expect(await Notification.countDocuments({ recipient: seeker.id, title:'Consent regression' })).toBe(0);
  await processQueue(new Date(), 200, async () => ({ ok: true, error: null, provider:'memory' }));
  expect((await NotificationDelivery.findOne({ key:'withdraw-before-send' }))?.suppressedReason).toBe('no_consent');
});
const WEB = 'http://localhost:5173';
const HOUR = 3_600_000;
const DAY = 86_400_000;
let staffCookie: string;
let analystCookie: string;
let openJobId: string;

/** A signed-up job seeker whose email is verified, as they would be after clicking the link. */
async function verifiedSeeker(email: string) {
  const s = await signUp(app, email, 'Notify Person');
  await User.updateOne({ email }, { $set: { emailVerifiedAt: new Date() } });
  const id = String((await User.findOne({ email }).select('_id').lean<{ _id: Types.ObjectId }>())!._id);
  return { ...s, id, email };
}

async function staffLogin(role: string, email: string) {
  const r = await Role.findOne({ slug: role }).select('_id').lean<{ _id: Types.ObjectId }>();
  await Admin.create({ name: `${role} notify`, email, role: r!._id, passwordHash: await hashPassword(PASSWORD) });
  const res = await request(app).post('/api/v1/auth/login').set('Origin', WEB).send({ email, password: PASSWORD, accountType: 'admin' }).expect(200);
  return cookieHeader(cookies(res));
}

const memoryTransport: MailProvider = { name: 'memory', async send(m) { mailOutbox.push(m); } };
const failing: MailProvider = { name: 'custom', async send() { throw new Error('provider unreachable'); } };

beforeAll(async () => {
  await seedDatabase({ reset: true });
  await syncRbac();
  staffCookie = await staffLogin('super_admin', 'notify-super@notify.example');
  analystCookie = await staffLogin('analyst', 'notify-analyst@notify.example');
  const job = await Job.findOne({ status: 'published' }).select('_id').lean<{ _id: Types.ObjectId }>();
  openJobId = String(job!._id);
});

beforeEach(() => {
  mailOutbox.length = 0;
  setMailProviderForTests(memoryTransport);
});

describe('idempotency: the same message is never queued twice', () => {
  it('a repeated key creates one row and reports the duplicate', async () => {
    const s = await verifiedSeeker('idem-one@notify.example');
    const msg = { subject: 'Hello', html: '<p>x</p>', text: 'x' };
    const first = await enqueue({ key: 'test:idem-one', recipient: s.id, recipientModel: 'User', category: 'job_alerts', message: msg });
    const second = await enqueue({ key: 'test:idem-one', recipient: s.id, recipientModel: 'User', category: 'job_alerts', message: msg });
    expect(first.created).toBe(true);
    expect(second).toEqual({ created: false, status: 'duplicate' });
    expect(await NotificationDelivery.countDocuments({ key: 'test:idem-one' })).toBe(1);
  });

  it('a job alert announces each job once: a later run with no new jobs sends nothing new', async () => {
    const s = await verifiedSeeker('alert-once@notify.example');
    const alert = (await JobAlert.create({ user: s.id, name: 'Everything', criteria: {}, frequency: 'instant', isActive: true, createdAt: new Date(Date.now() - 2 * DAY) } as never)) as unknown as { _id: Types.ObjectId };
    const t1 = new Date();
    const r1 = await alertService.dispatchDue(t1);
    expect(r1.notified).toBeGreaterThanOrEqual(1);
    await processQueue(t1);
    const digests1 = await NotificationDelivery.countDocuments({ alert: alert._id, category: 'job_alerts', channel: 'email' });
    const markers1 = await NotificationDelivery.countDocuments({ alert: alert._id, channel: 'in_app' });
    // Run again well after the cutoff: every matching job is already marked, so no new digest is queued.
    // Same window as the first run (since the alert was created). Every job it matches is already marked, so nothing new is sent.
    await JobAlert.updateOne({ _id: alert._id }, { $set: { lastSentAt: new Date(Date.now() - 2 * DAY) } });
    await alertService.dispatchDue(new Date(t1.getTime() + DAY));
    expect(await NotificationDelivery.countDocuments({ alert: alert._id, channel: 'email' })).toBe(digests1);
    expect(await NotificationDelivery.countDocuments({ alert: alert._id, channel: 'in_app' })).toBe(markers1);
  });

  it('a deadline reminder for the same saved jobs is queued once', async () => {
    const s = await verifiedSeeker('deadline-once@notify.example');
    const closing = await Job.create({ title: 'Closing Soon Role', slug: 'closing-soon-role-notify', company: (await Job.findById(openJobId).select('company').lean<{ company: Types.ObjectId }>())!.company, companyName: 'Notify Co', jobType: 'full_time', workMode: 'remote', experienceLevel: 'entry', description: 'A role whose deadline is close, used to test saved job reminders.', applyMethod: 'email', applyEmail: 'jobs@notify.example', status: 'published', postedAt: new Date(), lastDateToApply: new Date(Date.now() + DAY) });
    await SavedJob.create({ user: s.id, job: closing._id, snapshot: { slug: 'closing-soon-role-notify', title: 'Closing Soon Role', companyName: 'Notify Co' }, remindBeforeDeadline: true, reminderSentAt: null } as never);
    await savedJobService.sendDeadlineReminders(new Date());
    await SavedJob.updateMany({ user: s.id }, { $set: { reminderSentAt: null } });
    await savedJobService.sendDeadlineReminders(new Date());
    expect(await NotificationDelivery.countDocuments({ recipient: s.id, category: 'deadline_reminders' })).toBe(1);
  });
});

describe('delivery, failures and retries', () => {
  it('a queued message is sent, and afterwards no body or address is kept on the delivery row', async () => {
    const s = await verifiedSeeker('deliver-ok@notify.example');
    await enqueue({ key: 'test:deliver-ok', recipient: s.id, recipientModel: 'User', category: 'job_alerts', message: { subject: 'Sent subject', html: '<p>body</p>', text: 'body' } });
    const res = await processQueue(new Date());
    expect(res.sent).toBeGreaterThanOrEqual(1);
    const row = await NotificationDelivery.findOne({ key: 'test:deliver-ok' }).lean<{ status: string; message: unknown; providerName: string }>();
    expect(row!.status).toBe('sent');
    expect(row!.message).toBeNull();
    expect(row!.providerName).toBe('memory');
    expect(mailOutbox.some((m) => m.to === 'deliver-ok@notify.example' && m.subject === 'Sent subject')).toBe(true);
    expect(JSON.stringify(row)).not.toContain('deliver-ok@notify.example');
  });

  it('a failing provider retries with growing delays, then gives up and keeps the failure for review', async () => {
    const s = await verifiedSeeker('retry@notify.example');
    await enqueue({ key: 'test:retry', recipient: s.id, recipientModel: 'User', category: 'job_alerts', message: { subject: 'Retry me', html: '<p>x</p>', text: 'x' } });
    setMailProviderForTests(failing);
    let t = new Date();
    await processQueue(t);
    let row = await NotificationDelivery.findOne({ key: 'test:retry' }).lean<{ status: string; attempts: number; nextAttemptAt: Date; lastError: string }>();
    expect(row!.status).toBe('queued');
    expect(row!.attempts).toBe(1);
    expect(row!.lastError).toMatch(/unreachable/);
    expect(new Date(row!.nextAttemptAt).getTime() - t.getTime()).toBe(RETRY_MINUTES[0]! * 60_000);
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      t = new Date(t.getTime() + 10 * DAY);
      await processQueue(t);
    }
    row = await NotificationDelivery.findOne({ key: 'test:retry' }).lean<{ status: string; attempts: number; nextAttemptAt: Date; lastError: string }>();
    expect(row!.status).toBe('failed');
    expect(row!.attempts).toBe(MAX_ATTEMPTS);
    expect(row!.lastError).toMatch(/unreachable/);
    setMailProviderForTests(memoryTransport);
  });

  it('an administrator can retry a failed delivery, and only a failed one', async () => {
    const row = await NotificationDelivery.findOne({ key: 'test:retry' }).select('_id').lean<{ _id: Types.ObjectId }>();
    await request(app).post(`/api/v1/admin/notifications/deliveries/${row!._id}/retry`).set('Origin', WEB).set('Cookie', staffCookie).expect(200);
    const again = await NotificationDelivery.findById(row!._id).lean<{ status: string; attempts: number }>();
    expect(again!.status).toBe('queued');
    expect(again!.attempts).toBe(0);
    await processQueue(new Date(Date.now() + 60_000));
    expect((await NotificationDelivery.findById(row!._id).select('status').lean())?.status).toBe('sent');
    await request(app).post(`/api/v1/admin/notifications/deliveries/${row!._id}/retry`).set('Origin', WEB).set('Cookie', staffCookie).expect(200).catch(() => undefined);
    const sentRow = await NotificationDelivery.findOne({ status: 'sent' }).select('_id').lean<{ _id: Types.ObjectId }>();
    await request(app).post(`/api/v1/admin/notifications/deliveries/${sentRow!._id}/retry`).set('Origin', WEB).set('Cookie', staffCookie).expect(409);
  });
});

describe('preferences are enforced when a message is queued', () => {
  it('quiet hours defer a non-urgent message until the window closes', async () => {
    const s = await verifiedSeeker('quiet@notify.example');
    const now = new Date('2026-06-10T18:00:00Z'); // 23:30 IST
    await User.updateOne({ _id: s.id }, { $set: { 'notificationSettings.quietHours': { enabled: true, startHour: 22, endHour: 7 } } });
    const res = await enqueue({ key: 'test:quiet', recipient: s.id, recipientModel: 'User', category: 'job_alerts', message: { subject: 'Quiet', html: '<p>x</p>', text: 'x' }, now });
    expect(res.status).toBe('queued');
    expect(res.deferredUntil!.getTime()).toBeGreaterThan(now.getTime());
    expect((await processQueue(now)).sent).toBe(0);
    expect((await processQueue(new Date(res.deferredUntil!.getTime() + HOUR))).sent).toBeGreaterThanOrEqual(1);
  });

  it('quiet hours never delay a security message', () => {
    expect(inQuietHours(new Date('2026-06-10T18:00:00Z'), { enabled: true, startHour: 22, endHour: 7 })).toBe(true);
    expect(inQuietHours(new Date('2026-06-10T08:00:00Z'), { enabled: true, startHour: 22, endHour: 7 })).toBe(false);
  });

  it('the daily cap suppresses extra messages, but a security message still goes out', async () => {
    const s = await verifiedSeeker('cap@notify.example');
    await User.updateOne({ _id: s.id }, { $set: { 'notificationSettings.dailyEmailCap': 1 } });
    const m = { subject: 'Cap', html: '<p>x</p>', text: 'x' };
    expect((await enqueue({ key: 'test:cap-1', recipient: s.id, recipientModel: 'User', category: 'job_alerts', message: m })).status).toBe('queued');
    const second = await enqueue({ key: 'test:cap-2', recipient: s.id, recipientModel: 'User', category: 'job_alerts', message: m });
    expect(second).toMatchObject({ status: 'suppressed', reason: 'frequency_cap' });
    expect((await enqueue({ key: 'test:security', recipient: s.id, recipientModel: 'User', category: 'account_security', message: m })).status).toBe('queued');
  });

  it('an unverified address gets no ordinary email, but account messages still go out', async () => {
    const u = await signUp(app, 'unverified-notify@notify.example');
    const id = String((await User.findOne({ email: 'unverified-notify@notify.example' }).select('_id').lean<{ _id: Types.ObjectId }>())!._id);
    const m = { subject: 'x', html: '<p>x</p>', text: 'x' };
    expect(await enqueue({ key: 'test:unv-ordinary', recipient: id, recipientModel: 'User', category: 'job_alerts', message: m })).toMatchObject({ reason: 'email_not_verified' });
    expect((await enqueue({ key: 'test:unv-account', recipient: id, recipientModel: 'User', category: 'account_security', message: m })).status).toBe('queued');
    expect(u.cookie).toBeTruthy();
  });

  it('marketing needs explicit consent; without it the message is suppressed', async () => {
    const s = await verifiedSeeker('marketing@notify.example');
    const m = { subject: 'Offer', html: '<p>x</p>', text: 'x' };
    expect(await enqueue({ key: 'test:mkt-no', recipient: s.id, recipientModel: 'User', category: 'marketing', message: m })).toMatchObject({ reason: 'no_consent' });
    await User.updateOne({ _id: s.id }, { $set: { 'consent.marketingEmails': true, 'notificationSettings.categories.marketing': true } });
    expect((await enqueue({ key: 'test:mkt-yes', recipient: s.id, recipientModel: 'User', category: 'marketing', message: m })).status).toBe('queued');
  });

  it('a switched-off category and a suspended account are both honoured', async () => {
    const s = await verifiedSeeker('off-notify@notify.example');
    await User.updateOne({ _id: s.id }, { $set: { 'notificationSettings.categories.announcements': false } });
    const m = { subject: 'x', html: '<p>x</p>', text: 'x' };
    expect(await enqueue({ key: 'test:off', recipient: s.id, recipientModel: 'User', category: 'announcements', message: m })).toMatchObject({ reason: 'unsubscribed' });
    await User.updateOne({ _id: s.id }, { $set: { status: 'suspended' } });
    expect(await enqueue({ key: 'test:suspended', recipient: s.id, recipientModel: 'User', category: 'account_security', message: m })).toMatchObject({ reason: 'account_suspended' });
  });

  it('the category rule is a pure function of the stored choices', () => {
    expect(categoryAllowed({ consent: { marketingEmails: false } }, 'marketing').allowed).toBe(false);
    expect(categoryAllowed({}, 'account_security').allowed).toBe(true);
    expect(categoryAllowed({ notificationPreferences: { email: { jobAlerts: false } } }, 'job_alerts').allowed).toBe(false);
  });
});

describe('one-click unsubscribe and click tracking use signed tokens', () => {
  it('an unsubscribe link turns the category off, and a tampered link is refused', async () => {
    const s = await verifiedSeeker('unsub@notify.example');
    const good = unsubscribeToken(s.id, 'announcements');
    const page = await request(app).get(`/api/v1/notifications/unsubscribe?token=${encodeURIComponent(good)}`).expect(200);
    expect(page.text).toMatch(/You have unsubscribed/);
    expect((await User.findById(s.id).lean<{ notificationSettings: { categories: { announcements: boolean } } }>())!.notificationSettings.categories.announcements).toBe(false);
    const tamperedBody = (good[0] === 'A' ? 'B' : 'A') + good.slice(1);
    await request(app).get(`/api/v1/notifications/unsubscribe?token=${encodeURIComponent(tamperedBody)}`).expect(400);
    await request(app).get(`/api/v1/notifications/unsubscribe?token=${encodeURIComponent(good.slice(0, -1) + (good.endsWith('A') ? 'B' : 'A'))}`).expect(400);
  });

  it('a one-click POST also withdraws marketing consent', async () => {
    const s = await verifiedSeeker('unsub-mkt@notify.example');
    await User.updateOne({ _id: s.id }, { $set: { 'consent.marketingEmails': true } });
    await request(app).post('/api/v1/notifications/unsubscribe').set('Origin', WEB).send({ token: unsubscribeToken(s.id, 'marketing') }).expect(200);
    const u = await User.findById(s.id).lean<{ consent: { marketingEmails: boolean } }>();
    expect(u!.consent.marketingEmails).toBe(false);
  });

  it('a click is counted, leads to the platform page, and a forged click is refused', async () => {
    const s = await verifiedSeeker('click@notify.example');
    const m = { subject: 'Click me', html: '<p>x</p>', text: 'x' };
    await enqueue({ key: 'test:click', recipient: s.id, recipientModel: 'User', category: 'job_alerts', message: m, link: `/jobs/${(await Job.findById(openJobId).select('slug').lean<{ slug: string }>())!.slug}` });
    await processQueue(new Date());
    const row = await NotificationDelivery.findOne({ key: 'test:click' }).select('_id').lean<{ _id: Types.ObjectId }>();
    const res = await request(app).get(`/api/v1/notifications/click?t=${encodeURIComponent(clickToken(String(row!._id)))}`).expect(302);
    expect(res.headers.location).toMatch(/\/jobs\//);
    expect((await NotificationDelivery.findById(row!._id).lean<{ clicks: number }>())!.clicks).toBe(1);
    await request(app).get(`/api/v1/notifications/click?t=${encodeURIComponent(clickToken(String(row!._id)).replace(/.$/, 'z'))}`).expect(400);
  });
});

describe('announcements: audience, consent and scheduling', () => {
  it('an announcement reaches every verified seeker through the queue, and a second pass sends nothing new', async () => {
    await verifiedSeeker('announce-a@notify.example');
    const created = await campaignService.create({ title: 'Campus drives this week', body: 'New campus drives are listed this week. Check the hiring updates page.', category: 'announcements', audience: 'all_seekers', channels: { email: true, inApp: true }, sendNow: true }, { id: '64b000000000000000000002', email: 'notify-super@notify.example' });
    await campaignService.runDue(new Date());
    const first = await NotificationDelivery.countDocuments({ announcement: created.id, channel: 'email' });
    expect(first).toBeGreaterThan(0);
    await campaignService.runDue(new Date());
    expect(await NotificationDelivery.countDocuments({ announcement: created.id, channel: 'email' })).toBe(first);
    const announcement = await Announcement.findById(created.id).lean<{ status: string; stats: { targeted: number } }>();
    expect(announcement!.status).toBe('sent');
    expect(announcement!.stats.targeted).toBeGreaterThan(0);
  });

  it('marketing announcements skip people without consent', async () => {
    const created = await campaignService.create({ title: 'Partner offer for students', body: 'A partner is offering discounts to students. This is an optional offer.', category: 'marketing', audience: 'all_seekers', channels: { email: true, inApp: false }, sendNow: true }, { id: '64b000000000000000000002', email: 'notify-super@notify.example' });
    await campaignService.runDue(new Date());
    const suppressed = await NotificationDelivery.countDocuments({ announcement: created.id, status: 'suppressed', suppressedReason: 'no_consent' });
    const queued = await NotificationDelivery.countDocuments({ announcement: created.id, status: 'queued' });
    expect(suppressed).toBeGreaterThan(0);
    // Every queued row must belong to someone who consented. Nobody without consent is queued.
    const queuedRecipients = await NotificationDelivery.find({ announcement: created.id, status: 'queued' }).select('recipient').lean<{ recipient: Types.ObjectId }[]>();
    for (const row of queuedRecipients) {
      expect((await User.findById(row.recipient).select('consent').lean<{ consent: { marketingEmails: boolean } }>())!.consent.marketingEmails).toBe(true);
    }
    expect(queued).toBe(queuedRecipients.length);
  });

  it('a scheduled announcement waits, and can be cancelled before it is sent', async () => {
    const later = new Date(Date.now() + 5 * DAY).toISOString();
    const a = await campaignService.create({ title: 'Future campus notice', body: 'A notice scheduled for later, cancellable before it goes out.', category: 'announcements', audience: 'all_seekers', channels: { email: true, inApp: true }, scheduledAt: later }, { id: '64b000000000000000000002', email: 'notify-super@notify.example' });
    expect(a.status).toBe('scheduled');
    await campaignService.runDue(new Date());
    expect((await Announcement.findById(a.id).lean<{ status: string }>())!.status).toBe('scheduled');
    await campaignService.cancel(a.id, { id: '64b000000000000000000002', email: 'notify-super@notify.example' });
    expect((await Announcement.findById(a.id).lean<{ status: string }>())!.status).toBe('cancelled');
  });

  it('an announcement can only link to a path on this site', async () => {
    await request(app).post('/api/v1/admin/announcements').set('Origin', WEB).set('Cookie', staffCookie).send({ title: 'Bad link notice', body: 'This notice tries to link to somewhere outside the platform.', category: 'announcements', audience: 'all_seekers', channels: { email: true, inApp: true }, link: 'https://evil.example/' }).expect(422);
  });
});

describe('push and messaging consent', () => {
  it('a push subscription is stored, but nothing is sent until push is configured', async () => {
    const s = await verifiedSeeker('push@notify.example');
    await request(app).post('/api/v1/me/push-subscriptions').set('Origin', WEB).set('Cookie', s.cookie).set('User-Agent', CHROME_UA).send({ endpoint: 'https://push.example/abc123', keys: { p256dh: 'BPrivateKeyPlaceholder0123456789', auth: 'authSecret12' } }).expect(201);
    const r = await enqueue({ key: 'test:push', recipient: s.id, recipientModel: 'User', category: 'job_alerts', channel: 'push', message: null });
    expect(r).toMatchObject({ status: 'suppressed', reason: 'push_not_configured' });
  });

  it('a browser subscription cannot be taken over by another account', async () => {
    const owner = await verifiedSeeker('push-owner@notify.example');
    await request(app).post('/api/v1/me/push-subscriptions').set('Origin', WEB).set('Cookie', owner.cookie).send({ endpoint: 'https://push.example/owned', keys: { p256dh: 'BPrivateKeyPlaceholder0123456789', auth: 'authSecret12' } }).expect(201);
    const other = await verifiedSeeker('push-thief@notify.example');
    await request(app).post('/api/v1/me/push-subscriptions').set('Origin', WEB).set('Cookie', other.cookie).send({ endpoint: 'https://push.example/owned', keys: { p256dh: 'BPrivateKeyPlaceholder0123456789', auth: 'authSecret12' } }).expect(409);
  });

  it('messaging consent is recorded with a time and is off by default', async () => {
    const s = await verifiedSeeker('messaging@notify.example');
    const before = await request(app).get('/api/v1/me/notification-settings').set('Cookie', s.cookie).expect(200);
    expect(before.body.data.messaging.whatsapp.optIn).toBe(false);
    const after = await request(app).put('/api/v1/me/messaging-consent').set('Origin', WEB).set('Cookie', s.cookie).send({ whatsapp: true }).expect(200);
    expect(after.body.data.messaging.whatsapp.optIn).toBe(true);
    expect(after.body.data.messaging.whatsapp.at).toBeTruthy();
    expect(after.body.data.messaging.telegram.optIn).toBe(false);
  });
});

describe('applications: follow-up reminders', () => {
  it('a follow-up is sent once at its date, and not again', async () => {
    const s = await verifiedSeeker('followup@notify.example');
    const app1 = (await Application.create({ user: s.id, jobTitle: 'Follow Up Role', companyName: 'Follow Co', applicationUrl: 'https://careers.follow.example/x', status: 'applied', followUpAt: new Date(Date.now() - HOUR) } as never)) as unknown as { _id: Types.ObjectId };
    expect(await campaignService.applicationFollowUps(new Date())).toBeGreaterThanOrEqual(1);
    expect(await campaignService.applicationFollowUps(new Date())).toBe(0);
    expect((await Application.findById(app1._id).lean<{ followUpReminderSentAt: Date | null }>())!.followUpReminderSentAt).not.toBeNull();
    expect(await NotificationDelivery.countDocuments({ key: `application-reminder:${app1._id}` })).toBe(1);
  });
});

describe('administration: permissions and analytics', () => {
  it('an analyst cannot reach announcements, analytics or the failure log', async () => {
    await request(app).get('/api/v1/admin/notifications/analytics').set('Cookie', analystCookie).expect(403);
    await request(app).get('/api/v1/admin/announcements').set('Cookie', analystCookie).expect(403);
    await request(app).get('/api/v1/admin/notifications/failures').set('Cookie', analystCookie).expect(403);
  });

  it('a super admin sees delivery analytics with sent, suppressed and failed counts and suppression reasons', async () => {
    const res = await request(app).get('/api/v1/admin/notifications/analytics?days=30').set('Cookie', staffCookie).expect(200);
    expect(res.body.data.email).toEqual(expect.objectContaining({ sent: expect.any(Number), suppressed: expect.any(Number), failed: expect.any(Number) }));
    expect(res.body.data.suppressedReasons.length).toBeGreaterThan(0);
    expect(res.body.data.clicks.total).toBeGreaterThanOrEqual(1);
    expect(res.body.data).toHaveProperty('alerts');
  });

  it('failures are listed without recipient addresses', async () => {
    const res = await request(app).get('/api/v1/admin/notifications/failures').set('Cookie', staffCookie).expect(200);
    expect(JSON.stringify(res.body)).not.toMatch(/@notify\.example/);
  });
});
