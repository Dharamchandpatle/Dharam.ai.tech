import request from 'supertest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { bootstrapDatabase } from '../src/db/bootstrap';
import { seedDatabase } from '../src/db/seed';
import { Admin, Article, Category, Company, DiscoveryEvent, Employer, Job, Location, NotificationDelivery, Permission, Role, SchedulerRun, Skill } from '../src/models';
import { jobRepository, publicJobFilter, startOfTodayIST } from '../src/repositories/job.repository';
import { hashPassword } from '../src/utils/password';
import { newsletterService } from '../src/services/notifications/newsletter.service';
import { processQueue } from '../src/services/notifications/delivery.service';
import { unsubscribeToken } from '../src/services/notifications/tokens';
import { publishScheduled } from '../src/services/import/automation.service';
import { backupInventory, verifyBackupArchive } from '../src/services/backup-inventory.service';
import { env } from '../src/config/env';
import { signAccessToken } from '../src/utils/tokens';
import { cookieHeader, cookies, lastMailToken, PASSWORD, signUp } from './helpers';

const app = createApp();
const origin = 'http://localhost:5173';
const ownerEmail = 'owner-cms@example.org';
let superCookie: string;
let creatorCookie: string;
let companyId: string;

async function staffCookie(email: string, password: string) {
  const login = await request(app).post('/api/v1/auth/login').set('Origin', origin)
    .send({ email, password, accountType: 'admin' }).expect(200);
  return cookieHeader(cookies(login));
}

function admin(cookie = superCookie) {
  return {
    get: (path: string) => request(app).get(`/api/v1/admin${path}`).set('Cookie', cookie),
    patch: (path: string, body: object) => request(app).patch(`/api/v1/admin${path}`).set('Origin', origin).set('Cookie', cookie).send(body),
    post: (path: string, body: object) => request(app).post(`/api/v1/admin${path}`).set('Origin', origin).set('Cookie', cookie).send(body),
  };
}

beforeAll(async () => {
  await bootstrapDatabase({}, { SEED_ADMIN_EMAIL: ownerEmail, SEED_ADMIN_PASSWORD: 'Cms-Test-Owner-Pass' });
  await seedDatabase({ reset: false });
  superCookie = await staffCookie(ownerEmail, 'Cms-Test-Owner-Pass');
  const createPermission = await Permission.findOne({ key: 'job:create' }).select('_id').orFail();
  const role = await Role.create({ name: 'Draft author', slug: 'test-draft-author', permissions: [createPermission._id] });
  await Admin.create({ name: 'Draft author', role: role._id, email: 'draft-author@example.org', passwordHash: await hashPassword(PASSWORD) });
  creatorCookie = await staffCookie('draft-author@example.org', PASSWORD);
  companyId = String((await Company.findOne().select('_id').orFail())._id);
});

describe('admin workspaces', () => {
  it('publishes managed media for articles and companies while enforcing upload authorization and type', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kv1sAAAAASUVORK5CYII=', 'base64');
    const upload = (cookie: string, type = 'image/png', body = png) => request(app).post('/api/v1/admin/media?name=test.png&alt=Pixel')
      .set('Origin', origin).set('Cookie', cookie).set('Content-Type', type).send(body);
    await upload(creatorCookie).expect(403);
    await upload(superCookie, 'image/png', Buffer.from('<svg />')).expect(400);
    await upload(superCookie, 'image/png', Buffer.alloc(2 * 1024 * 1024 + 1)).expect(413);
    const uploaded = await upload(superCookie).expect(201);
    const { id, path } = uploaded.body.data;
    expect(uploaded.body.data).toMatchObject({ bytes: png.length, alt: 'Pixel', type: 'image/png' });
    const image = await request(app).get(path).expect(200).expect('Content-Type', 'image/png').expect('Cross-Origin-Resource-Policy', 'cross-origin');
    expect(image.body).toEqual(png);
    const assets = await admin().get('/media').expect(200);
    expect(assets.body.data).toEqual([uploaded.body.data]);
    expect(id).toMatch(/^[0-9a-f]{24}$/);
    await admin(creatorCookie).get('/system/storage').expect(403);
    expect((await admin().get('/system/storage').expect(200)).body.data).toEqual({ count: 1, bytes: png.length });
    const article = await admin().post('/articles', { title: 'An article with managed media', content: 'A published article with a managed image.', category: 'hiring_news', coverImageUrl: path, status: 'published' }).expect(201);
    expect((await request(app).get(`/api/v1/articles/${article.body.data.slug}`).expect(200)).body.data.coverImageUrl).toBe(path);
    await admin().patch(`/companies/${companyId}`, { logoUrl: path }).expect(200);
    const company = await admin().get(`/companies/${companyId}`).expect(200);
    expect(company.body.data.logoUrl).toBe(path);

    await admin().patch(`/companies/${companyId}`, { coverUrl: path, logoUrl: null }).expect(200);
    const companyPath = `/api/v1/companies/${company.body.data.slug}`;
    const publicProfile = await request(app).get(companyPath).expect(200);
    expect(publicProfile.body.data).toMatchObject({ coverUrl: path, logoUrl: null });
    await request(app).get(publicProfile.body.data.coverUrl).expect(200).expect('Content-Type', 'image/png');

    await admin().patch(`/companies/${companyId}`, { coverUrl: null, logoUrl: path }).expect(200);
    expect((await request(app).get(companyPath).expect(200)).body.data).toMatchObject({ coverUrl: null, logoUrl: path });
  });

  it('records only valid public-section opens and ignores privacy opt-outs', async () => {
    const post = (area: object) => request(app).post('/api/v1/analytics/page-open').set('Origin', origin).send(area);
    await post({ area: 'jobs', path: '/account/private' }).expect(422);
    await post({ area: 'account' }).expect(422);
    await post({ area: 'jobs' }).set('Sec-GPC', '1').expect(204);
    await Promise.all([post({ area: 'home' }).expect(204), post({ area: 'home' }).expect(204), post({ area: 'companies' }).expect(204)]);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const analytics = `/analytics/website?from=${today}&to=${today}`;
    await admin(creatorCookie).get(analytics).expect(403);
    expect((await admin().get(analytics).expect(200)).body.data).toEqual({
      total: 3, days: [{ date: today, pageOpens: 3 }], areas: [{ area: 'home', pageOpens: 2 }, { area: 'companies', pageOpens: 1 }],
    });
  });

  it('persists company cover creation, replacement and removal while keeping the logo', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kv1sAAAAASUVORK5CYII=', 'base64');
    const upload = async (name: string) => (await request(app).post('/api/v1/admin/media').query({ name })
      .set('Origin', origin).set('Cookie', superCookie).set('Content-Type', 'image/png').send(png).expect(201)).body.data.path as string;
    const first = await upload('cover-first.png');
    const second = await upload('cover-second.png');
    const logo = 'https://example.org/company-logo.png';
    const { body: { data: company } } = await admin().post('/companies', { name: 'CMS cover regression', logoUrl: logo, coverUrl: first }).expect(201);
    const path = '/api/v1/companies/' + company.slug;
    const before = await request(app).get(path).expect(200).expect('Cache-Control', 'public, no-cache');
    expect(before.body.data).toMatchObject({ coverUrl: first, logoUrl: logo });
    expect((await Company.findById(company.id).orFail()).cover?.url).toBe(first);
    await request(app).get(first).expect(200).expect('Content-Type', 'image/png');
    await admin().patch('/companies/' + company.id, { coverUrl: second }).expect(200);
    expect(before.headers.etag).toBeTruthy();
    const replaced = await request(app).get(path).set('If-None-Match', before.headers.etag!).expect(200);
    expect(replaced.body.data).toMatchObject({ coverUrl: second, logoUrl: logo });
    await request(app).get(second).expect(200).expect('Content-Type', 'image/png');
    await admin().patch('/companies/' + company.id, { coverUrl: null }).expect(200);
    expect((await request(app).get(path).expect(200)).body.data).toMatchObject({ coverUrl: null, logoUrl: logo });
  });

  it('edits catalog references and batches, filters by their persisted values and expires timed jobs', async () => {
    const company = await Company.create({ name: 'Clockwork Catalog Labs', slug: 'clockwork-catalog-labs' });
    const category = await Category.create({ name: 'Clockwork Engineering', slug: 'clockwork-engineering' });
    const location = await Location.create({ name: 'Clockwork City', slug: 'clockwork-city' });
    const skill = await Skill.create({ name: 'Clockwork Testing', slug: 'clockwork-testing' });
    const deadline = new Date(Date.now() + 120_000);
    const { body: { data: job } } = await admin().post('/jobs', {
      title: 'Timed catalog regression job', companyId, description: 'A complete listing for the catalog and deadline regression test.',
      jobType: 'full_time', workMode: 'onsite', experienceLevel: 'entry', applyUrl: 'https://example.org/timed-catalog-regression',
      lastDateToApply: deadline.toISOString(), batches: [2025],
    }).expect(201);
    const ids = { companyId: String(company._id), categoryId: String(category._id), locationIds: [String(location._id)], skillIds: [String(skill._id)] };
    const edit = '/jobs/' + job.id;
    await admin().patch(edit, { skillIds: ['64b000000000000000000000'] }).expect(400);
    const response = await admin().patch(edit, { ...ids, skillIds: [...ids.skillIds, ...ids.skillIds], batches: [2024, 2026] }).expect(200);
    expect(response.body.data).toMatchObject({ ...ids, companyName: company.name, batches: [2024, 2026], lastDateToApply: deadline.toISOString() });
    await admin().post(edit + '/status', { action: 'schedule', publishAt: new Date(deadline.getTime() + 1000).toISOString() }).expect(409);
    await admin().post(edit + '/status', { action: 'publish' }).expect(200);
    const filtered = await request(app).get('/api/v1/jobs').query({
      q: 'Clockwork', category: category.slug, location: location.slug, batch: 2026,
    }).expect(200);
    expect(filtered.body.data).toEqual([expect.objectContaining({ id: job.id, batches: [2024, 2026], skills: [expect.objectContaining({ slug: skill.slug })] })]);
    expect(await Job.exists({ _id: job.id, ...publicJobFilter(deadline) })).toBeNull();
    await jobRepository.expireOverdue(deadline);
    expect((await Job.findById(job.id).orFail()).status).toBe('expired');
    await admin().patch(edit, { lastDateToApply: new Date(Date.now() - 1000).toISOString() }).expect(200);
    await admin().post(edit + '/status', { action: 'publish' }).expect(409);
    await admin().patch(edit, { lastDateToApply: null }).expect(200);
    await admin().post(edit + '/status', { action: 'publish' }).expect(200);
    expect((await request(app).get('/api/v1/jobs/' + job.slug).expect(200)).body.data.lifecycle.canApply).toBe(true);
  });

  it('limits backup inspection to the Super Admin and verifies only named, completed archives', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'jobsetu-backup-test-'));
    const good = 'jobsetu-2026-01-01T00-00-00-000Z.archive.gz';
    const corrupt = 'jobsetu-2026-01-02T00-00-00-000Z.archive.gz';
    const originalDirectory = env.BACKUP_DIR;
    try {
      await writeFile(join(directory, good), gzipSync(Buffer.from('backup fixture')));
      await writeFile(join(directory, corrupt), 'not gzip');
      await writeFile(join(directory, 'jobsetu-2026-01-03T00-00-00-000Z.archive.gz.partial'), 'in progress');
      await writeFile(join(directory, 'ignore.txt'), 'other files');
      expect((await backupInventory(directory)).archives.map(({ name }) => name)).toEqual([corrupt, good]);
      expect(await verifyBackupArchive(directory, good)).toEqual({ valid: true });
      expect(await verifyBackupArchive(directory, corrupt)).toEqual({ valid: false });
      await expect(verifyBackupArchive(directory, `../${good}`)).rejects.toMatchObject({ statusCode: 404 });
      Object.assign(env, { BACKUP_DIR: directory });
      await admin(creatorCookie).get('/system/backups').expect(403);
      await admin(creatorCookie).post(`/system/backups/${good}/verify`, {}).expect(403);
      expect((await admin().get('/system/backups').expect(200)).body.data.archives).toHaveLength(2);
      expect((await admin().post(`/system/backups/${good}/verify`, {}).expect(200)).body.data).toEqual({ valid: true });
    } finally {
      Object.assign(env, { BACKUP_DIR: originalDirectory });
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('keeps job review decisions private until a scheduled approved job becomes eligible', async () => {
    const title = 'Structured operations specialist';
    const payload = {
      title, slug: 'ops-specialist-cms', companyId, description: 'A complete listing for the staff job review workflow.',
      jobType: 'full_time', workMode: 'remote', experienceLevel: 'fresher',
      applyUrl: 'https://example.org/jobs/ops-specialist-cms', officialSourceUrl: 'https://example.org/official',
      qualifications: ['Bachelor of Science'], experience: { min: 0, max: 3 }, batches: [2026],
      salary: { min: 24000, max: 30000, currency: 'INR', period: 'month', isDisclosed: true },
      seo: { metaTitle: 'Operations specialist', metaDescription: 'Operations specialist job opening.' },
    };
    const { body: { data: { id, slug } } } = await admin().post('/jobs', payload).expect(201);
    expect((await admin().get(`/jobs/${id}`).expect(200)).body.data).toMatchObject({ qualifications: payload.qualifications, batches: [2026] });
    const categoryId = String((await Category.findOne({ isActive: true }).orFail())._id);
    expect((await admin().post('/jobs/bulk', { action: 'assign_category', ids: [id, id], categoryId }).expect(200)).body.data.updated).toEqual([id]);
    await admin().post('/jobs/bulk', { action: 'update_deadline', ids: [id], lastDateToApply: null }).expect(200);
    expect(String((await Job.findById(id).orFail()).category)).toBe(categoryId);
    const status = `/jobs/${id}/status`;
    await admin().post(status, { action: 'submit_for_review' }).expect(200);
    await admin(creatorCookie).post(status, { action: 'approve' }).expect(403);
    await admin().post(status, { action: 'reject' }).expect(422);
    expect((await admin().post(status, { action: 'reject', reason: 'Review the obligations in the listing.' }).expect(200)).body.data.status).toBe('rejected');
    await request(app).get(`/api/v1/jobs/${slug}`).expect(404);
    await admin().post(status, { action: 'submit_for_review' }).expect(200);
    expect((await admin().post(status, { action: 'approve' }).expect(200)).body.data.status).toBe('approved');
    const date = new Date(Date.now() + 60_000);
    await admin().post(status, { action: 'schedule', publishAt: date.toISOString() }).expect(200);
    await admin().post(status, { action: 'cancel_schedule' }).expect(200);
    await admin().post(status, { action: 'schedule', publishAt: date.toISOString() }).expect(200);
    await request(app).get(`/api/v1/jobs/${slug}`).expect(404);
    expect(await publishScheduled(new Date(date.getTime() + 1))).toBe(1);
    const listing = await request(app).get(`/api/v1/jobs/${slug}`).expect(200);
    expect(listing.body.data).toMatchObject({ officialSourceUrl: payload.officialSourceUrl, seo: payload.seo, qualifications: payload.qualifications });
    await admin().post(`/jobs/${id}/verification`, { verified: true }).expect(200);
    const history = await admin().get(`/jobs/${id}/history`).expect(200);
    expect(history.body.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'job.reject', changes: expect.objectContaining({ after: { status: 'rejected', reason: 'Review the obligations in the listing.' } }) }),
      expect.objectContaining({ action: 'job.verify' }),
    ]));
  });

  it('lists Universal AI job drafts and requires fresh approval after editing approved content', async () => {
    const company = await Company.findById(companyId).orFail();
    const draft = await Job.create({
      title: 'Universal AI approval regression', slug: 'universal-ai-approval-regression', company: company._id,
      companyName: company.name, description: 'A complete imported job draft for checking its approval workflow.',
      experienceLevel: 'entry', jobType: 'full_time', workMode: 'onsite', applyUrl: 'https://example.org/ai-approval-regression',
      source: 'admin', status: 'draft', attribution: { sourceIdentifier: 'universal-ai:64b0000000000000000000aa' },
    });
    const id = String(draft._id);
    const queue = await admin().get('/jobs?source=ai&status=draft').expect(200);
    expect(queue.body.data).toEqual([expect.objectContaining({ id, importSessionId: '64b0000000000000000000aa' })]);
    await admin().post(`/jobs/${id}/status`, { action: 'publish' }).expect(409);
    await admin().post(`/jobs/${id}/status`, { action: 'submit_for_review' }).expect(200);
    await admin().post(`/jobs/${id}/status`, { action: 'approve' }).expect(200);
    const revised = await admin().patch(`/jobs/${id}`, { title: 'Corrected Universal AI draft' }).expect(200);
    expect(revised.body.data.status).toBe('draft');
    await admin().post(`/jobs/${id}/status`, { action: 'publish' }).expect(409);
    await request(app).get('/api/v1/jobs/' + draft.slug).expect(404);
    await admin().post(`/jobs/${id}/status`, { action: 'submit_for_review' }).expect(200);
    await admin().post(`/jobs/${id}/status`, { action: 'approve' }).expect(200);
    await admin().post(`/jobs/${id}/status`, { action: 'publish' }).expect(200);
  });

  it('archives and restores a company, preserving the profile and keeping scheduled references protected', async () => {
    const created = await admin().post('/companies', {
      name: 'CMS Restore Organisation', type: 'private', careersUrl: 'https://example.org/careers',
      officeLocations: ['Pune', 'Mumbai'], seo: { metaTitle: 'Restore company profile', metaDescription: 'Test employer profile' },
    }).expect(201);
    const { id, slug } = created.body.data;
    const companyPath = `/companies/${id}`;
    const schedule = await admin().post('/jobs', {
      title: 'Restore organisation test job', companyId: id, description: 'A scheduled role blocks archiving the referenced company.',
      jobType: 'full_time', workMode: 'remote', experienceLevel: 'fresher', applyUrl: 'https://example.org/jobs/restore-org',
      publishAt: new Date(Date.now() + 86_400_000).toISOString(),
    }).expect(201);
    const archive = () => request(app).delete(`/api/v1/admin${companyPath}`).set('Cookie', superCookie).set('Origin', origin);
    await archive().expect(409);
    await admin().post(`/jobs/${schedule.body.data.id}/status`, { action: 'cancel_schedule' }).expect(200);
    await archive().expect(204);
    const archived = await admin().get('/companies?archived=true&q=CMS%20Restore').expect(200);
    expect(archived.body.data).toEqual([expect.objectContaining({ id, archived: true })]);
    await request(app).get(`/api/v1/companies/${slug}`).expect(404);
    await admin().post(`${companyPath}/restore`, {}).expect(200);
    expect((await request(app).get(`/api/v1/companies/${slug}`).expect(200)).body.data).toMatchObject({
      careersUrl: 'https://example.org/careers', officeLocations: ['Pune', 'Mumbai'],
    });
  });

  it('minimizes job seeker profile exports and immediately revokes both user token types', async () => {
    const email = 'profile-support@example.org';
    const user = await signUp(app, email);
    const path = `/users/${user.id}`;
    await admin(user.cookie).get(path).expect(403);
    await admin(creatorCookie).get(`${path}/export`).expect(403);
    const exported = await admin().get(`${path}/export`).expect(200).expect('Cache-Control', 'no-store');
    expect(exported.body.data).toMatchObject({ email, savedJobs: 0, jobAlerts: [] });
    for (const field of ['passwordHash', 'passwordReset', 'refreshToken', 'phone', 'userAgent']) {
      expect(exported.body.data).not.toHaveProperty(field);
    }
    const legacy = `Bearer ${signAccessToken({ sub: user.id, kind: 'User' })}`;
    await request(app).get('/api/v1/auth/me').set('Authorization', legacy).expect(200);
    await admin().post(`${path}/support`, { action: 'revoke_sessions' }).expect(200);
    await request(app).get('/api/v1/auth/me').set('Authorization', legacy).expect(401);
    await request(app).get('/api/v1/auth/me').set('Cookie', user.cookie).expect(401);
    await request(app).post('/api/v1/auth/refresh').set('Cookie', user.cookie).expect(401);
    await admin().post(`${path}/support`, { action: 'password_reset' }).expect(200);
    const reset = await request(app).post('/api/v1/auth/reset-password').set('Origin', origin)
      .send({ token: lastMailToken('reset_password'), password: PASSWORD }).expect(200);
    expect(reset.body.success).toBe(true);
    await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
  });

  it('requires a reason for an employer rejection and blocks the rejected account session', async () => {
    const email = 'rejected-employer@example.org';
    const registered = await request(app).post('/api/v1/auth/employer/register').set('Origin', origin)
      .send({ name: 'Potential Recruiter', email, password: PASSWORD, companyName: 'Test Employer', designation: 'Recruiter' }).expect(201);
    const id = registered.body.data.account.id;
    await admin().patch(`/employers/${id}/status`, { status: 'rejected' }).expect(422);
    await admin().patch(`/employers/${id}/status`, { status: 'rejected', reason: 'Unable to confirm the employer request.' }).expect(200);
    const rejected = await admin().get('/employers?status=rejected').expect(200);
    expect(rejected.body.data).toEqual([expect.objectContaining({ id, status: 'rejected' })]);
    await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD, accountType: 'employer' }).expect(403);
  });

  it('imports and exports authorized catalog records and records real job usage', async () => {
    const csv = 'name,aliases\r\nCMS Analytics Skill,Measurement|Reporting\r\nCMS Analytics Skill,Duplicate\r\n';
    await admin(creatorCookie).post('/skills/import', { csv }).expect(403);
    const imported = await admin().post('/skills/import', { csv }).expect(200);
    expect(imported.body.data).toMatchObject({ created: 1, failures: [expect.objectContaining({ record: 2 })] });
    const catalog = await admin().get('/skills?q=CMS%20Analytics').expect(200);
    expect(catalog.body.data).toEqual([expect.objectContaining({ aliases: ['measurement', 'reporting'], usage: 0 })]);
    await admin().post('/jobs', {
      title: 'Catalog usage fixture', companyId, description: 'A job that references the newly imported catalog skill.',
      jobType: 'full_time', workMode: 'remote', experienceLevel: 'fresher',
      skillIds: [catalog.body.data[0].id],
    }).expect(201);
    const filtered = await admin().get('/skills?q=CMS%20Analytics').expect(200);
    expect(filtered.body.data[0].usage).toBe(1);
    await admin().patch(`/skills/${filtered.body.data[0].id}`, { isActive: false }).expect(409);
    const exported = await admin().get('/skills/export.csv?q=CMS%20Analytics').expect(200).expect('Content-Type', /text\/csv/);
    expect(exported.text).toContain('CMS Analytics Skill,cms-analytics-skill,,1,false');
  });

  it('allows draft creation while protecting publish and schedule actions', async () => {
    const base = {
      title: 'CMS scheduling test', companyId, description: 'A test listing for verifying that publishing permission is enforced.',
      jobType: 'full_time', workMode: 'remote', experienceLevel: 'fresher', applyUrl: 'https://example.org/jobs/cms-scheduling',
    };
    const publishAt = new Date(Date.now() + 86_400_000).toISOString();
    await admin(creatorCookie).post('/jobs', { ...base, publishNow: true }).expect(403);
    await admin(creatorCookie).post('/jobs', { ...base, publishAt }).expect(403);
    await admin(creatorCookie).post('/jobs', { ...base, title: 'Draft only listing', applyUrl: 'https://example.org/jobs/cms-draft' }).expect(201);
    const scheduled = await admin().post('/jobs', { ...base, publishAt }).expect(201);
    const duplicate = await admin().post(`/jobs/${scheduled.body.data.id}/duplicate`, {}).expect(201);
    expect(duplicate.body.data.publishAt).toBeNull();
    const list = await admin().get('/jobs?queue=scheduled').expect(200);
    expect(list.body.data.map((row: { id: string }) => row.id)).toEqual([scheduled.body.data.id]);
  });

  it('validates public content without modifying existing settings during a read', async () => {
    const initial = await admin().get('/settings').expect(200);
    expect(initial.body.data.find((row: { key: string }) => row.key === 'site.hero')).toMatchObject({ value: { title: '', description: '' }, updatedAt: null });
    await admin().patch('/settings/site.hero', { value: { title: 'New hero', description: 'Focused on job discovery' } }).expect(200);
    await admin().patch('/settings/site.home_sections', { value: ['unknown'] }).expect(422);
    await admin().patch('/settings/site.faq', { value: [{ question: 'How can I browse?', answer: 'Use the public jobs page.' }] }).expect(200);
    await admin().patch('/settings/community.telegram_url', { value: 'invalid-url' }).expect(422);
    const publicSettings = await request(app).get('/api/v1/site-settings').expect(200);
    expect(publicSettings.body.data).toMatchObject({ 'site.hero': { title: 'New hero' }, 'site.faq': [{ question: 'How can I browse?' }] });
    expect(publicSettings.body.data).not.toHaveProperty('seo.indexing_enabled');
  });

  it('requires staff permissions for employer listings and system health', async () => {
    const candidate = await signUp(app, 'cms-candidate@example.org');
    await admin(candidate.cookie).get('/employers').expect(403);
    await admin(creatorCookie).get('/employers').expect(403);
    await admin(creatorCookie).get('/system/health').expect(403);
    await admin().get('/employers?status=pending').expect(200);
    const system = await admin().get('/system/health').expect(200);
    expect(system.body.data.checks.database.status).toBe('up');
  });

  it('invites a staff member through the existing one-time email flow', async () => {
    const email = 'invited-cms@example.org';
    const body = { name: 'Invited Editor', email, role: 'editor' };
    await admin(creatorCookie).post('/staff', body).expect(403);
    await admin().post('/staff', { ...body, role: 'super_admin' }).expect(422);
    const created = await admin().post('/staff', body).expect(201);
    expect(Object.keys(created.body.data).sort()).toEqual(['id', 'role']);
    await admin().post('/staff', body).expect(409);
    const token = lastMailToken('reset_password');
    await request(app).post('/api/v1/auth/reset-password').set('Origin', origin).send({ token, password: PASSWORD, accountType: 'admin' }).expect(200);
    expect(await Admin.countDocuments({ email })).toBe(1);
    await admin(await staffCookie(email, PASSWORD)).get('/articles').expect(200);
  });

  it('schedules a draft announcement once and can cancel the pending delivery', async () => {
    const payload = { title: 'Upcoming maintenance notice', body: 'An announcement for the isolated admin dashboard test.', category: 'announcements', audience: 'all_seekers' };
    const draft = await admin().post('/announcements', payload).expect(201);
    const path = `/announcements/${draft.body.data.id}`;
    const body = { scheduledAt: new Date(Date.now() + 86_400_000).toISOString() };
    await admin().post(`${path}/schedule`, body).expect(200);
    await admin().post(`${path}/schedule`, body).expect(409);
    await admin().post(`${path}/cancel`, {}).expect(200);
  });

  it('uses recorded skill filters and article opens for analytics', async () => {
    const article = await Article.findOne({ status: 'published' }).select('_id slug').orFail();
    const skill = await Skill.findOne({ isActive: true }).select('_id slug name').orFail();
    await request(app).get(`/api/v1/jobs?skill=${skill.slug}&page=1`).expect(200);
    await request(app).get(`/api/v1/jobs?skill=${skill.slug}&page=2`).expect(200);
    await request(app).post(`/api/v1/articles/${article.slug}/open`).expect(204);
    await request(app).post('/api/v1/articles/no-matching-article/open').expect(404);
    expect(await DiscoveryEvent.countDocuments()).toBe(2);
    const today = new Date(startOfTodayIST().getTime() + 6 * 3_600_000).toISOString().slice(0, 10);
    await admin().get('/analytics/overview?from=2026-02-31&to=2026-03-03').expect(422);
    const response = await admin().get(`/analytics/overview?from=${today}&to=${today}`).expect(200);
    expect(response.body.data.popularSearches).toEqual([{ id: String(skill._id), label: skill.name, count: 1 }]);
    expect(response.body.data.articlePerformance[0]).toMatchObject({ id: String(article._id), count: 1 });
    expect(response.body.data.totals.published).toBe(await Job.countDocuments({ status: 'published' }));
    expect(response.body.data.distributions.workModes).not.toHaveLength(0);
  });

  it('lists verified newsletter opt-ins, queues one digest, and respects unsubscribe before delivery', async () => {
    const account = await signUp(app, 'weekly-cms@example.org');
    const patch = () => request(app).patch('/api/v1/me/newsletter').set('Cookie', account.cookie).set('Origin', origin).send({ subscribed: true });
    await patch().expect(409);
    const token = lastMailToken('verify_email');
    await request(app).post('/api/v1/auth/verify-email').set('Origin', origin).set('Cookie', account.cookie).send({ token }).expect(200);
    await patch().expect(200);
    const list = await admin().get('/newsletter').expect(200);
    expect(list.body.meta.pagination.total).toBe(1);
    expect(list.body.data[0]).toMatchObject({ email: 'w***@example.org' });
    expect(await newsletterService.queueWeekly()).toBe(1);
    expect(await newsletterService.queueWeekly()).toBe(0);
    await request(app).post('/api/v1/notifications/unsubscribe').send({ token: unsubscribeToken(account.id, 'newsletter') }).expect(200);
    await processQueue(new Date(Date.now() + 60_000), 20);
    expect(await NotificationDelivery.findOne({ recipient: account.id, category: 'newsletter' }).lean()).toMatchObject({ status: 'suppressed', suppressedReason: 'unsubscribed' });
  });

  it('lets staff pause public browsing while admin and session endpoints stay available', async () => {
    await admin(creatorCookie).patch('/settings/site.maintenance', { value: { enabled: true, message: '' } }).expect(403);
    await admin().patch('/settings/site.maintenance', { value: { enabled: true, message: 'Scheduled maintenance' } }).expect(200);
    try {
      const response = await request(app).get('/api/v1/jobs').expect(503);
      expect(response.headers['retry-after']).toBeDefined();
      await request(app).get('/api/v1/site-settings').expect(200);
      await request(app).get('/api/v1/auth/session').set('Cookie', superCookie).expect(200);
      await admin().get('/jobs').expect(200);
    } finally {
      await admin().patch('/settings/site.maintenance', { value: { enabled: false, message: '' } }).expect(200);
    }
    await request(app).get('/api/v1/jobs').expect(200);
  });

  it('manages public redirects and gives featured active companies priority', async () => {
    const article = await Article.findOne({ status: 'published' }).select('slug').orFail();
    const input = { entityType: 'article', fromSlug: 'old-cms-title', toSlug: article.slug };
    await admin(creatorCookie).post('/seo/redirects', input).expect(403);
    const created = await admin().post('/seo/redirects', input).expect(201);
    await admin().get('/seo/redirects?entityType=article').expect(200);
    const result = await request(app).get('/api/v1/seo/resolve?type=article&slug=old-cms-title').expect(200);
    expect(result.body.data.path).toBe(`/articles/${article.slug}`);
    await request(app).delete(`/api/v1/admin/seo/redirects/${created.body.data.id}`).set('Cookie', superCookie).set('Origin', origin).expect(204);
    await request(app).get('/api/v1/seo/resolve?type=article&slug=old-cms-title').expect(404);
    const job = await Job.findOne({ status: 'published' }).select('company').orFail();
    await admin().patch(`/companies/${job.company}`, { isFeatured: true }).expect(200);
    const featured = await admin().get('/companies?featured=true').expect(200);
    expect(featured.body.data[0]).toMatchObject({ id: String(job.company), isFeatured: true });
    const directory = await request(app).get('/api/v1/companies?sort=featured').expect(200);
    expect(directory.body.data[0].id).toBe(String(job.company));
  });

  it('supports employer approvals and exposes observed background task results', async () => {
    const employer = await Employer.create({ name: 'Pending recruiter', email: 'pending-cms@example.org', passwordHash: await hashPassword(PASSWORD) });
    const path = `/employers/${employer._id}/status`;
    await admin(creatorCookie).patch(path, { status: 'active' }).expect(403);
    await admin().patch(path, { status: 'active' }).expect(409);
    await Employer.updateOne({ _id: employer._id }, { $set: { emailVerifiedAt: new Date() } });
    await admin().patch(path, { status: 'active' }).expect(200);
    expect((await Employer.findById(employer._id).lean())?.status).toBe('active');
    await SchedulerRun.create({ task: 'Job imports', status: 'succeeded', durationMs: 30, completedAt: new Date() });
    const health = await admin().get('/import/health').expect(200);
    expect(health.body.data.tasks).toHaveLength(1);
    expect(health.body.data.tasks[0]).toMatchObject({ task: 'Job imports', status: 'succeeded', durationMs: 30 });
    await admin(creatorCookie).get('/activity').expect(403);
    await admin().get('/taxonomy/jobs/jobType').expect(200);
  });
});
