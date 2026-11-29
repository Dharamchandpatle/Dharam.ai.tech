import jwt from 'jsonwebtoken';
import { processQueue } from '../src/services/notifications/delivery.service';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { seedDatabase } from '../src/db/seed';
import { Application, Job, JobAlert, JobView, Notification, SavedJob, User } from '../src/models';
import { alertService } from '../src/services/alert.service';
import { mailOutbox } from '../src/services/mail/mail.service';
import { savedJobService } from '../src/services/saved-job.service';
import { CHROME_UA, PASSWORD, cookieHeader, cookies, lastMailToken, signUp } from './helpers';

const app = createApp();
let slugs: Record<string, string> = {};

beforeAll(async () => {
  await seedDatabase({ reset: true });
  const jobs = await Job.find({ status: 'published' }).select('title slug').lean();
  slugs = Object.fromEntries(jobs.map((j) => [j.title, j.slug]));
});

beforeEach(() => {
  mailOutbox.length = 0;
});

describe('authentication & authorisation for private APIs', () => {
  it('requires a session and rejects non-job-seeker accounts', async () => {
    await request(app).get('/api/v1/me/dashboard').expect(401);
    const employer = await request(app)
      .post('/api/v1/auth/employer/register')
      .send({ name: 'Hiring Manager', email: 'hm@corp.example', password: PASSWORD, companyName: 'Corp' })
      .expect(201);
    await request(app).get('/api/v1/me/dashboard').set('Cookie', cookieHeader(cookies(employer))).expect(403);
  });

  it('rejects expired access tokens; a valid refresh token restores the session', async () => {
    const { jar, id } = await signUp(app, 'expiry@example.com');
    const expired = jwt.sign({ sub: id, kind: 'User', exp: Math.floor(Date.now() / 1000) - 60 }, env.JWT_ACCESS_SECRET, {
      issuer: 'jobsetu',
      algorithm: 'HS256',
    });
    const res = await request(app).get('/api/v1/me/profile').set('Cookie', `js_at=${expired}`).expect(401);
    expect(res.body.error.message).toMatch(/expired or invalid/);

    const refreshed = await request(app).post('/api/v1/auth/refresh').set('Cookie', `js_rt=${jar.js_rt}`).expect(200);
    await request(app).get('/api/v1/me/profile').set('Cookie', cookieHeader(cookies(refreshed))).expect(200);
  });

  it('rejects expired refresh tokens', async () => {
    const { id } = await signUp(app, 'expiredrefresh@example.com');
    const stale = jwt.sign({ sub: id, kind: 'User', jti: 'x'.repeat(32), exp: Math.floor(Date.now() / 1000) - 1 }, env.JWT_REFRESH_SECRET, {
      issuer: 'jobsetu',
      algorithm: 'HS256',
    });
    await request(app).post('/api/v1/auth/refresh').set('Cookie', `js_rt=${stale}`).expect(401);
  });

  it("never exposes or modifies another user's records", async () => {
    const alice = await signUp(app, 'alice@example.com', 'Alice A');
    const bob = await signUp(app, 'bob@example.com', 'Bob B');

    const app1 = await request(app).post('/api/v1/me/applications').set('Cookie', alice.cookie)
      .send({ jobTitle: 'Analyst', companyName: 'Acme', status: 'applied' }).expect(201);
    const alert = await request(app).post('/api/v1/me/alerts').set('Cookie', alice.cookie)
      .send({ name: 'Remote', workModes: ['remote'] }).expect(201);
    await request(app).put(`/api/v1/me/saved-jobs/${slugs['Product Designer']}`).set('Cookie', alice.cookie).expect(201);
    await Notification.create({ recipient: alice.id, recipientModel: 'User', type: 'system', title: 'Hi Alice' });
    const aliceNote = await Notification.findOne({ recipient: alice.id, title: 'Hi Alice' }).lean();

    const appId = app1.body.data.id;
    await request(app).get(`/api/v1/me/applications/${appId}`).set('Cookie', bob.cookie).expect(404);
    await request(app).patch(`/api/v1/me/applications/${appId}`).set('Cookie', bob.cookie).send({ status: 'offer' }).expect(404);
    await request(app).delete(`/api/v1/me/applications/${appId}`).set('Cookie', bob.cookie).expect(404);
    await request(app).put(`/api/v1/me/alerts/${alert.body.data.id}`).set('Cookie', bob.cookie).send({ name: 'Mine', workModes: ['onsite'] }).expect(404);
    await request(app).delete(`/api/v1/me/alerts/${alert.body.data.id}`).set('Cookie', bob.cookie).expect(404);
    await request(app).patch(`/api/v1/me/notifications/${aliceNote!._id}/read`).set('Cookie', bob.cookie).expect(404);
    await request(app).delete(`/api/v1/me/saved-jobs/${slugs['Product Designer']}`).set('Cookie', bob.cookie).expect(404);

    const bobApps = await request(app).get('/api/v1/me/applications').set('Cookie', bob.cookie).expect(200);
    expect(bobApps.body.data).toEqual([]);
    const bobSaved = await request(app).get('/api/v1/me/saved-jobs').set('Cookie', bob.cookie).expect(200);
    expect(bobSaved.body.data).toEqual([]);

    // Alice's data is untouched.
    expect((await Application.findById(appId).lean())!.status).toBe('applied');
    expect(await JobAlert.exists({ _id: alert.body.data.id })).toBeTruthy();
  });

  it('keeps public job discovery open without login', async () => {
    await request(app).get('/api/v1/jobs').expect(200);
    await request(app).get(`/api/v1/jobs/${slugs['Junior Clerk']}`).expect(200);
  });
});

describe('profile, preferences & consent', () => {
  it('updates the extended profile; unknown taxonomy slugs are dropped', async () => {
    const { cookie } = await signUp(app, 'profile2@example.com');
    const res = await request(app).patch('/api/v1/me/profile').set('Cookie', cookie).send({
      phone: '+91 91234 56789',
      city: 'Pune',
      state: 'Maharashtra',
      skills: ['react', 'typescript', 'not-a-skill'],
      preferredLocations: ['pune', 'remote'],
      preferredCategories: ['software-development'],
      jobTypes: ['full_time'],
      experienceLevel: 'entry',
      graduationYear: 2024,
    }).expect(200);
    expect(res.body.data).toMatchObject({
      phone: '9123456789',
      city: 'Pune',
      experienceLevel: 'entry',
      graduationYear: 2024,
      hasPassword: true,
      googleLinked: false,
    });
    expect(res.body.data.skills.map((s: { slug: string }) => s.slug).sort()).toEqual(['react', 'typescript']);
    expect(res.body.data.preferredLocations).toHaveLength(2);
    await request(app).patch('/api/v1/me/profile').set('Cookie', cookie).send({ graduationYear: 1900 }).expect(422);
  });

  it('saves notification preferences and consent, and logs the activity', async () => {
    const { cookie } = await signUp(app, 'prefs@example.com');
    await request(app).put('/api/v1/me/notification-preferences').set('Cookie', cookie).send({
      email: { jobAlerts: false, deadlineReminders: true, securityAlerts: true, productUpdates: false },
      inApp: { jobAlerts: true, deadlineReminders: false },
    }).expect(200);
    const consent = await request(app).put('/api/v1/me/consent').set('Cookie', cookie)
      .send({ marketingEmails: true, personalization: false, analytics: false }).expect(200);
    expect(consent.body.data.consent).toMatchObject({ marketingEmails: true, personalization: false });
    expect(consent.body.data.consent.updatedAt).toBeTruthy();
    expect(consent.body.data.notificationPreferences.email.jobAlerts).toBe(false);

    const activity = await request(app).get('/api/v1/me/activity').set('Cookie', cookie).expect(200);
    const types = activity.body.data.map((a: { type: string }) => a.type);
    expect(types).toEqual(expect.arrayContaining(['register', 'preferences_update', 'consent_update']));
  });

  it('records recently viewed jobs only with personalisation consent', async () => {
    const { cookie } = await signUp(app, 'viewer@example.com');
    await request(app).get(`/api/v1/jobs/${slugs['Junior Clerk']}`).set('Cookie', cookie).expect(200);
    await new Promise((r) => setTimeout(r, 100));
    const recent = await request(app).get('/api/v1/me/recently-viewed').set('Cookie', cookie).expect(200);
    expect(recent.body.data[0].snapshot.title).toBe('Junior Clerk');
    expect(recent.body.data[0].job.slug).toBe(slugs['Junior Clerk']);

    await request(app).delete('/api/v1/me/recently-viewed').set('Cookie', cookie).expect(200);
    await request(app).put('/api/v1/me/consent').set('Cookie', cookie).send({ marketingEmails: false, personalization: false, analytics: false });
    await request(app).get(`/api/v1/jobs/${slugs['Product Designer']}`).set('Cookie', cookie).expect(200);
    await new Promise((r) => setTimeout(r, 100));
    expect((await request(app).get('/api/v1/me/recently-viewed').set('Cookie', cookie)).body.data).toEqual([]);
  });
});

describe('saved jobs', () => {
  let cookie: string;
  beforeAll(async () => {
    ({ cookie } = await signUp(app, 'saver@example.com'));
  });

  it('saves idempotently and tracks save counts', async () => {
    const slug = slugs['Frontend Developer (React)']!;
    const before = (await Job.findOne({ slug }).lean())!.stats.saves;
    const first = await request(app).put(`/api/v1/me/saved-jobs/${slug}`).set('Cookie', cookie).expect(201);
    expect(first.body.data).toMatchObject({ status: null, snapshot: { slug }, job: { slug } });
    await request(app).put(`/api/v1/me/saved-jobs/${slug}`).set('Cookie', cookie).expect(200);
    expect((await Job.findOne({ slug }).lean())!.stats.saves).toBe(before + 1);
    await request(app).put('/api/v1/me/saved-jobs/no-such-job').set('Cookie', cookie).expect(404);
  });

  it('lists, searches and filters by tracker status', async () => {
    await request(app).put(`/api/v1/me/saved-jobs/${slugs['Junior Clerk']}`).set('Cookie', cookie).expect(201);
    await request(app).put(`/api/v1/me/saved-jobs/${slugs['Data Analyst Intern']}`).set('Cookie', cookie).expect(201);

    const all = await request(app).get('/api/v1/me/saved-jobs').set('Cookie', cookie).expect(200);
    expect(all.body.meta.pagination.total).toBe(3);
    const slugList = await request(app).get('/api/v1/me/saved-jobs/slugs').set('Cookie', cookie).expect(200);
    expect(slugList.body.data).toHaveLength(3);

    const search = await request(app).get('/api/v1/me/saved-jobs?q=clerk').set('Cookie', cookie).expect(200);
    expect(search.body.data.map((s: { snapshot: { title: string } }) => s.snapshot.title)).toEqual(['Junior Clerk']);

    // Status update flows into the application tracker (single source of truth).
    const updated = await request(app).patch(`/api/v1/me/saved-jobs/${slugs['Junior Clerk']}`).set('Cookie', cookie)
      .send({ status: 'applied', note: 'Exam in March', remindBeforeDeadline: false }).expect(200);
    expect(updated.body.data).toMatchObject({ status: 'applied', note: 'Exam in March', remindBeforeDeadline: false });
    expect(updated.body.data.applicationId).toBeTruthy();
    const app1 = await Application.findById(updated.body.data.applicationId).lean();
    expect(app1).toMatchObject({ jobTitle: 'Junior Clerk', status: 'applied' });
    expect(app1!.appliedAt).toBeInstanceOf(Date);

    const applied = await request(app).get('/api/v1/me/saved-jobs?status=applied').set('Cookie', cookie).expect(200);
    expect(applied.body.data).toHaveLength(1);
    const untracked = await request(app).get('/api/v1/me/saved-jobs?status=untracked').set('Cookie', cookie).expect(200);
    expect(untracked.body.data).toHaveLength(2);
  });

  it('keeps saved jobs after the listing closes and filters by availability', async () => {
    await Job.updateOne({ slug: slugs['Data Analyst Intern'] }, { status: 'closed' });
    const closed = await request(app).get('/api/v1/me/saved-jobs?availability=closed').set('Cookie', cookie).expect(200);
    expect(closed.body.data).toHaveLength(1);
    expect(closed.body.data[0]).toMatchObject({ job: null, snapshot: { title: 'Data Analyst Intern' } });
    const open = await request(app).get('/api/v1/me/saved-jobs?availability=open').set('Cookie', cookie).expect(200);
    expect(open.body.data).toHaveLength(2);
    await Job.updateOne({ slug: slugs['Data Analyst Intern'] }, { status: 'published' });
  });

  it('removes saved jobs', async () => {
    await request(app).delete(`/api/v1/me/saved-jobs/${slugs['Data Analyst Intern']}`).set('Cookie', cookie).expect(204);
    await request(app).delete(`/api/v1/me/saved-jobs/${slugs['Data Analyst Intern']}`).set('Cookie', cookie).expect(404);
  });

  it('sends one deadline reminder for saved jobs closing within 2 days', async () => {
    const reminder = await signUp(app, 'reminder@example.com');
    await User.updateOne({ _id: reminder.id }, { emailVerifiedAt: new Date() });
    const slug = slugs['HR Executive – Talent Acquisition']!;
    await Job.updateOne({ slug }, { lastDateToApply: new Date(Date.now() + 86_400_000) });
    await request(app).put(`/api/v1/me/saved-jobs/${slug}`).set('Cookie', reminder.cookie).expect(201);

    await savedJobService.sendDeadlineReminders();
    await processQueue(new Date());
    expect(mailOutbox.some((m) => m.tag === 'deadline_reminders' && m.to === 'reminder@example.com')).toBe(true);
    expect(await Notification.countDocuments({ recipient: reminder.id, type: 'saved_job_deadline' })).toBe(1);
    await savedJobService.sendDeadlineReminders();
    expect(await Notification.countDocuments({ recipient: reminder.id, type: 'saved_job_deadline' })).toBe(1);
  });
});

describe('job alerts', () => {
  let cookie: string;
  let userId: string;
  beforeAll(async () => {
    ({ cookie, id: userId } = await signUp(app, 'alerts@example.com'));
    await User.updateOne({ _id: userId }, { emailVerifiedAt: new Date() });
  });

  it('validates input', async () => {
    const empty = await request(app).post('/api/v1/me/alerts').set('Cookie', cookie).send({ name: 'Anything' }).expect(422);
    expect(empty.body.error.details[0].path).toBe('keywords');
    const salary = await request(app).post('/api/v1/me/alerts').set('Cookie', cookie)
      .send({ name: 'Pay', salaryMin: 1000000, salaryMax: 500000 }).expect(422);
    expect(salary.body.error.details[0].path).toBe('salaryMax');
  });

  it('creates an alert with skills, salary, location, type, category and frequency', async () => {
    const res = await request(app).post('/api/v1/me/alerts').set('Cookie', cookie).send({
      name: 'React jobs',
      keywords: 'developer',
      skills: ['react'],
      locations: ['bengaluru', 'remote', 'pune'],
      categories: ['software-development'],
      jobTypes: ['full_time'],
      salaryMin: 500000,
      frequency: 'weekly',
    }).expect(201);
    expect(res.body.data).toMatchObject({ name: 'React jobs', frequency: 'weekly', isActive: true, salaryMin: 500000 });
    expect(res.body.data.skills).toEqual([{ slug: 'react', name: 'React' }]);
    expect(res.body.data.matchCount).toBeGreaterThan(0);

    const matches = await request(app).get(`/api/v1/me/alerts/${res.body.data.id}/matches`).set('Cookie', cookie).expect(200);
    expect(matches.body.data.length).toBe(res.body.data.matchCount);
    expect(matches.body.data.every((j: { skills: { slug: string }[] }) => j.skills.some((s) => s.slug === 'react'))).toBe(true);
  });

  it('updates, pauses and deletes alerts', async () => {
    const created = await request(app).post('/api/v1/me/alerts').set('Cookie', cookie).send({ name: 'Govt', sectors: ['government'] }).expect(201);
    const id = created.body.data.id;
    const updated = await request(app).put(`/api/v1/me/alerts/${id}`).set('Cookie', cookie)
      .send({ name: 'Govt + PSU', sectors: ['government', 'psu'], frequency: 'instant' }).expect(200);
    expect(updated.body.data).toMatchObject({ name: 'Govt + PSU', frequency: 'instant' });
    const paused = await request(app).patch(`/api/v1/me/alerts/${id}`).set('Cookie', cookie).send({ isActive: false }).expect(200);
    expect(paused.body.data.isActive).toBe(false);
    await request(app).delete(`/api/v1/me/alerts/${id}`).set('Cookie', cookie).expect(204);
    const list = await request(app).get('/api/v1/me/alerts').set('Cookie', cookie).expect(200);
    expect(list.body.data.map((a: { id: string }) => a.id)).not.toContain(id);
  });

  it('delivers new matches once (in-app + email) and supports one-click unsubscribe', async () => {
    const created = await request(app).post('/api/v1/me/alerts').set('Cookie', cookie)
      .send({ name: 'Instant remote', workModes: ['remote'], frequency: 'instant' }).expect(201);
    const id = created.body.data.id;
    // Pretend the alert was created an hour ago, then a new matching job is published.
    // Raw collection update: Mongoose treats `createdAt` as immutable.
    await JobAlert.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: { createdAt: new Date(Date.now() - 3_600_000) } });
    const template = await Job.findOne({ workMode: 'remote', status: 'published' }).lean();
    await Job.create({
      ...template,
      _id: undefined,
      slug: 'brand-new-remote-role-test',
      title: 'Brand New Remote Role',
      postedAt: new Date(),
      createdAt: undefined,
      updatedAt: undefined,
    });

    const run = await alertService.dispatchDue();
    expect(run.notified).toBeGreaterThanOrEqual(1);
    const note = await Notification.findOne({ recipient: userId, type: 'job_alert' }).lean();
    expect(note!.title).toMatch(/new job.*Instant remote/);
    expect(note!.link).toContain('workMode=remote');
    await processQueue(new Date());
    const mail = mailOutbox.find((m) => m.tag === 'job_alerts' && m.to === 'alerts@example.com');
    expect(mail!.text).toContain('Brand New Remote Role');

    // Immediately running again must not resend.
    mailOutbox.length = 0;
    await alertService.dispatchDue();
    expect(mailOutbox.filter((m) => m.tag === 'job_alerts' && m.to === 'alerts@example.com')).toHaveLength(0);

    const token = decodeURIComponent(/unsubscribe\?token=([^\s]+)/.exec(mail!.text)![1]!);
    const unsub = await request(app).post('/api/v1/alerts/unsubscribe').send({ token }).expect(200);
    expect(unsub.body.data.name).toBe('Instant remote');
    expect((await JobAlert.findById(id).lean())!.isActive).toBe(false);
  });

  it('respects email preferences (in-app only when job-alert emails are off)', async () => {
    const quiet = await signUp(app, 'quiet@example.com');
    await User.updateOne({ _id: quiet.id }, {
      emailVerifiedAt: new Date(),
      'notificationPreferences.email.jobAlerts': false,
    });
    const a = await request(app).post('/api/v1/me/alerts').set('Cookie', quiet.cookie)
      .send({ name: 'Quiet', jobTypes: ['internship'], frequency: 'instant' }).expect(201);
    await JobAlert.collection.updateOne({ _id: new Types.ObjectId(a.body.data.id) }, { $set: { createdAt: new Date(Date.now() - 30 * 86_400_000) } });
    await alertService.dispatchDue();
    expect(await Notification.countDocuments({ recipient: quiet.id, type: 'job_alert' })).toBe(1);
    expect(mailOutbox.some((m) => m.to === 'quiet@example.com' && m.tag === 'job_alerts')).toBe(false);
  });
});

describe('application tracker', () => {
  let cookie: string;
  beforeAll(async () => {
    ({ cookie } = await signUp(app, 'tracker@example.com'));
  });

  it('records manual applications and validates input', async () => {
    const res = await request(app).post('/api/v1/me/applications').set('Cookie', cookie).send({
      jobTitle: 'SDE 1',
      companyName: 'Elsewhere Ltd',
      location: 'Hyderabad',
      applicationUrl: 'https://careers.elsewhere.example/sde1',
      appliedAt: '2026-01-15',
      status: 'applied',
      notes: 'Referred by Ravi',
    }).expect(201);
    expect(res.body.data).toMatchObject({ jobTitle: 'SDE 1', status: 'applied', jobSlug: null, notes: 'Referred by Ravi' });
    expect(res.body.data.statusHistory).toHaveLength(1);

    const bad = await request(app).post('/api/v1/me/applications').set('Cookie', cookie).send({
      jobTitle: 'X',
      companyName: '',
      applicationUrl: 'ftp://nope',
      appliedAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      status: 'hired',
    }).expect(422);
    const paths = bad.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['jobTitle', 'companyName', 'applicationUrl', 'appliedAt', 'status']));
  });

  it('links JobSetu jobs, prefills details and prevents duplicates', async () => {
    const slug = slugs['Backend Engineer – Payments']!;
    const res = await request(app).post('/api/v1/me/applications').set('Cookie', cookie).send({ jobSlug: slug, status: 'interested' }).expect(201);
    expect(res.body.data).toMatchObject({ jobTitle: 'Backend Engineer – Payments', companyName: 'Kaveri Fintech', jobSlug: slug, appliedAt: null });
    expect(res.body.data.applicationUrl).toMatch(/^https:\/\/example\.com/);
    await request(app).post('/api/v1/me/applications').set('Cookie', cookie).send({ jobSlug: slug }).expect(409);
  });

  it('moves through every status with history, then filters, searches and counts', async () => {
    const created = await request(app).post('/api/v1/me/applications').set('Cookie', cookie)
      .send({ jobTitle: 'Data Engineer', companyName: 'Pipeline Co', status: 'interested' }).expect(201);
    const id = created.body.data.id;
    for (const status of ['applied', 'assessment', 'interview', 'offer']) {
      await request(app).patch(`/api/v1/me/applications/${id}`).set('Cookie', cookie).send({ status }).expect(200);
    }
    const final = await request(app).get(`/api/v1/me/applications/${id}`).set('Cookie', cookie).expect(200);
    expect(final.body.data.statusHistory.map((h: { status: string }) => h.status)).toEqual(['interested', 'applied', 'assessment', 'interview', 'offer']);
    expect(final.body.data.appliedAt).toBeTruthy();

    const offers = await request(app).get('/api/v1/me/applications?status=offer').set('Cookie', cookie).expect(200);
    expect(offers.body.data.map((a: { id: string }) => a.id)).toEqual([id]);
    const search = await request(app).get('/api/v1/me/applications?q=pipeline').set('Cookie', cookie).expect(200);
    expect(search.body.data).toHaveLength(1);
    const stats = await request(app).get('/api/v1/me/applications/stats').set('Cookie', cookie).expect(200);
    expect(stats.body.data).toMatchObject({ offer: 1, applied: 1, interested: 1, rejected: 0, withdrawn: 0 });

    await request(app).patch(`/api/v1/me/applications/${id}`).set('Cookie', cookie).send({ status: 'withdrawn', notes: 'Accepted elsewhere' }).expect(200);
    await request(app).delete(`/api/v1/me/applications/${id}`).set('Cookie', cookie).expect(204);
    await request(app).get(`/api/v1/me/applications/${id}`).set('Cookie', cookie).expect(404);
    await request(app).get('/api/v1/me/applications/not-an-id').set('Cookie', cookie).expect(422);
  });
});

describe('notifications, dashboard & security alerts', () => {
  it('lists, counts, marks read and deletes notifications', async () => {
    const { cookie, id } = await signUp(app, 'notify@example.com');
    await Notification.insertMany([
      { recipient: id, recipientModel: 'User', type: 'system', title: 'One' },
      { recipient: id, recipientModel: 'User', type: 'system', title: 'Two' },
    ]);
    const list = await request(app).get('/api/v1/me/notifications').set('Cookie', cookie).expect(200);
    expect(list.body.meta.unreadCount).toBe(2);
    const first = list.body.data[0].id;
    await request(app).patch(`/api/v1/me/notifications/${first}/read`).set('Cookie', cookie).expect(200);
    expect((await request(app).get('/api/v1/me/notifications/unread-count').set('Cookie', cookie)).body.data.count).toBe(1);
    const unreadOnly = await request(app).get('/api/v1/me/notifications?unread=true').set('Cookie', cookie).expect(200);
    expect(unreadOnly.body.data).toHaveLength(1);
    await request(app).post('/api/v1/me/notifications/read-all').set('Cookie', cookie).expect(200);
    expect((await request(app).get('/api/v1/me/notifications/unread-count').set('Cookie', cookie)).body.data.count).toBe(0);
    await request(app).delete(`/api/v1/me/notifications/${first}`).set('Cookie', cookie).expect(204);
  });

  it('notifies about sign-ins from a new device', async () => {
    const { id } = await signUp(app, 'device@example.com');
    await User.updateOne({ _id: id }, { emailVerifiedAt: new Date() });
    // Same device: no alert.
    await request(app).post('/api/v1/auth/login').set('User-Agent', CHROME_UA).send({ email: 'device@example.com', password: PASSWORD }).expect(200);
    expect(await Notification.countDocuments({ recipient: id, type: 'security' })).toBe(0);
    // New device: in-app + email.
    await request(app).post('/api/v1/auth/login').set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1')
      .send({ email: 'device@example.com', password: PASSWORD }).expect(200);
    const note = await Notification.findOne({ recipient: id, type: 'security' }).lean();
    expect(note!.message).toMatch(/Safari on iOS/);
    expect(mailOutbox.some((m) => m.tag === 'new_sign_in' && m.to === 'device@example.com')).toBe(true);
  });

  it('summarises the dashboard', async () => {
    const { cookie } = await signUp(app, 'dash@example.com');
    await request(app).patch('/api/v1/me/profile').set('Cookie', cookie).send({ skills: ['python'], preferredCategories: ['data-analytics'] });
    await Job.updateOne({ slug: slugs['Python Developer Intern'] }, { lastDateToApply: new Date(Date.now() + 3 * 86_400_000) });
    await request(app).put(`/api/v1/me/saved-jobs/${slugs['Python Developer Intern']}`).set('Cookie', cookie).expect(201);
    await request(app).post('/api/v1/me/applications').set('Cookie', cookie).send({ jobTitle: 'QA', companyName: 'Q Co', status: 'interview' });
    const res = await request(app).get('/api/v1/me/dashboard').set('Cookie', cookie).expect(200);
    expect(res.body.data.counts).toMatchObject({ savedJobs: 1, applications: 1 });
    expect(res.body.data.applicationsByStatus.interview).toBe(1);
    expect(res.body.data.closingSoon.map((s: { snapshot: { title: string } }) => s.snapshot.title)).toContain('Python Developer Intern');
    expect(res.body.data.recommended.length).toBeGreaterThan(0);
    expect(res.body.data.recommended.map((j: { slug: string }) => j.slug)).not.toContain(slugs['Python Developer Intern']);
  });
});

describe('data export & account deletion', () => {
  it('exports all personal data as a JSON download', async () => {
    const { cookie } = await signUp(app, 'export@example.com');
    await request(app).post('/api/v1/me/applications').set('Cookie', cookie).send({ jobTitle: 'PM', companyName: 'P Co' });
    const res = await request(app).get('/api/v1/me/export').set('Cookie', cookie).expect(200);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="jobsetu-data-/);
    expect(res.body.data).toHaveProperty('profile.email', 'export@example.com');
    expect(res.body.data.applications).toHaveLength(1);
    expect(res.body.data).toHaveProperty('savedJobs');
    expect(res.body.data).toHaveProperty('jobAlerts');
    expect(res.body.data).toHaveProperty('activity');
    expect(JSON.stringify(res.body.data)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });

  it('deletes the account after confirmation and removes personal data', async () => {
    const { cookie, id } = await signUp(app, 'leaving@example.com');
    await request(app).put(`/api/v1/me/saved-jobs/${slugs['Junior Clerk']}`).set('Cookie', cookie).expect(201);
    await request(app).post('/api/v1/me/alerts').set('Cookie', cookie).send({ name: 'Bye', jobTypes: ['contract'] }).expect(201);

    await request(app).delete('/api/v1/me').set('Cookie', cookie).send({ confirmEmail: 'other@example.com', password: PASSWORD }).expect(422);
    await request(app).delete('/api/v1/me').set('Cookie', cookie).send({ confirmEmail: 'leaving@example.com', password: 'Wrong1234' }).expect(422);
    await request(app).delete('/api/v1/me').set('Cookie', cookie).send({ confirmEmail: 'leaving@example.com', password: PASSWORD }).expect(200);

    expect(await SavedJob.countDocuments({ user: id })).toBe(0);
    expect(await JobAlert.countDocuments({ user: id }).setOptions({ withDeleted: true })).toBe(0);
    expect(await JobView.countDocuments({ user: id })).toBe(0);
    const row = await User.findById(id).setOptions({ withDeleted: true }).lean();
    expect(row).toMatchObject({ name: 'Deleted user', isDeleted: true, phone: null });
    expect(row!.email).not.toContain('leaving');
    expect(mailOutbox.some((m) => m.tag === 'account_deleted' && m.to === 'leaving@example.com')).toBe(true);

    // Session is gone, login fails, and the email can register again.
    await request(app).get('/api/v1/me/profile').set('Cookie', cookie).expect(401);
    await request(app).post('/api/v1/auth/login').send({ email: 'leaving@example.com', password: PASSWORD }).expect(401);
    await signUp(app, 'leaving@example.com');
  });
});

describe('optional Google OAuth (not configured here)', () => {
  it('reports the provider as disabled and refuses to start the flow', async () => {
    const providers = await request(app).get('/api/v1/auth/providers').expect(200);
    expect(providers.body.data).toEqual({ google: false });
    await request(app).get('/api/v1/auth/google').expect(404);
  });
});

describe('email verification token reuse with the shared helper', () => {
  it('verifies a newly registered account', async () => {
    await signUp(app, 'helper-verify@example.com');
    const token = lastMailToken('verify_email');
    await request(app).post('/api/v1/auth/verify-email').send({ token }).expect(200);
  });
});
