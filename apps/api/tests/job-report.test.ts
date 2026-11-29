import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { seedDatabase } from '../src/db/seed';
import { Job, Report } from '../src/models';
import { CHROME_UA, signUp } from './helpers';

const app = createApp();
const ORIGIN = 'http://localhost:5173';

let openSlug: string;
let closedSlug: string;

beforeAll(async () => {
  await seedDatabase({ reset: true });
  const open = await Job.findOne({ status: 'published' }).lean();
  if (!open) throw new Error('seed has no published job');
  openSlug = open.slug;
  // A closed listing stays visible with its status, so it must remain reportable.
  const other = await Job.findOne({ status: 'published', _id: { $ne: open._id } }).lean();
  if (!other) throw new Error('seed has no second published job');
  await Job.updateOne({ _id: other._id }, { status: 'closed' });
  closedSlug = other.slug;
});

describe('POST /api/v1/jobs/:slug/report', () => {
  it('lets a guest report a visible listing and stores the reporter email in lowercase', async () => {
    const before = await Report.countDocuments({ targetType: 'Job' });
    const res = await request(app)
      .post(`/api/v1/jobs/${openSlug}/report`)
      .set('Origin', ORIGIN)
      .set('User-Agent', CHROME_UA)
      .send({ reason: 'asks_for_payment', details: '  Asked for a registration fee.  ', reporterEmail: 'Guest@Example.com' })
      .expect(201);

    expect(res.body.data).toEqual({ reported: true });
    expect(await Report.countDocuments({ targetType: 'Job' })).toBe(before + 1);

    const report = await Report.findOne({ targetType: 'Job' }).sort({ createdAt: -1 }).lean();
    const job = await Job.findOne({ slug: openSlug }).lean();
    expect(String(report!.target)).toBe(String(job!._id));
    expect(report!.reason).toBe('asks_for_payment');
    expect(report!.details).toBe('Asked for a registration fee.');
    expect(report!.status).toBe('open');
    expect(report!.reporter).toMatchObject({ kind: 'Guest', id: null, email: 'guest@example.com' });
  });

  it('records a signed-in reporter by account, not by the email field', async () => {
    const seeker = await signUp(app, 'reporter@report.example', 'Reporter');
    await request(app)
      .post(`/api/v1/jobs/${openSlug}/report`)
      .set('Origin', ORIGIN)
      .set('Cookie', seeker.cookie)
      .send({ reason: 'other' })
      .expect(201);

    const report = await Report.findOne({ 'reporter.kind': 'User', reason: 'other' }).sort({ createdAt: -1 }).lean();
    expect(String(report!.reporter.id)).toBe(seeker.id);
    expect(report!.reporter.email).toBeNull();
  });

  it('accepts reports on closed listings, since those are often what people need to flag', async () => {
    await request(app).post(`/api/v1/jobs/${closedSlug}/report`).set('Origin', ORIGIN).send({ reason: 'expired' }).expect(201);
  });

  it('rejects an unknown reason with a validation error and stores nothing', async () => {
    const before = await Report.countDocuments({});
    const res = await request(app)
      .post(`/api/v1/jobs/${openSlug}/report`)
      .set('Origin', ORIGIN)
      .send({ reason: 'because' })
      .expect(422);
    expect(res.body.success).toBe(false);
    expect(await Report.countDocuments({})).toBe(before);
  });

  it('rejects a malformed reporter email', async () => {
    await request(app)
      .post(`/api/v1/jobs/${openSlug}/report`)
      .set('Origin', ORIGIN)
      .send({ reason: 'other', reporterEmail: 'not-an-email' })
      .expect(422);
  });

  it('returns 404 for a slug that does not exist', async () => {
    await request(app).post('/api/v1/jobs/no-such-listing-xyz/report').set('Origin', ORIGIN).send({ reason: 'other' }).expect(404);
  });

  it('is blocked for cross-site origins', async () => {
    await request(app)
      .post(`/api/v1/jobs/${openSlug}/report`)
      .set('Origin', 'https://evil.example')
      .send({ reason: 'other' })
      .expect(403);
  });
});
