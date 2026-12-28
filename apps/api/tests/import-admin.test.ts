import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Types } from 'mongoose';
import { createApp } from '../src/app';
import { seedDatabase } from '../src/db/seed';
import { syncRbac } from '../src/db/rbac';
import { Admin, Category, Company, ImportRun, Job, JobSource, Location, Permission, Role, Skill, StagedJob } from '../src/models';
import { runWhenDue } from '../src/jobs/task-lease';
import { hashPassword } from '../src/utils/password';
import { cookieHeader, cookies, PASSWORD } from './helpers';

const app = createApp();
const WEB = 'http://localhost:5173';
const cookieFor: Record<string, string> = {};

async function staff(role: string, email: string, roleDoc?: Types.ObjectId) {
  const r = roleDoc ?? (await Role.findOne({ slug: role }).select('_id').lean<{ _id: Types.ObjectId }>())!._id;
  await Admin.create({ name: `${role} importer`, email, role: r, passwordHash: await hashPassword(PASSWORD) });
  const res = await request(app).post('/api/v1/auth/login').set('Origin', WEB).send({ email, password: PASSWORD, accountType: 'admin' }).expect(200);
  return cookieHeader(cookies(res));
}

const as = (key: string) => ({
  get: (p: string) => request(app).get(`/api/v1/admin${p}`).set('Cookie', cookieFor[key]!),
  post: (p: string, body: object = {}) => request(app).post(`/api/v1/admin${p}`).set('Origin', WEB).set('Cookie', cookieFor[key]!).send(body),
  patch: (p: string, body: object) => request(app).patch(`/api/v1/admin${p}`).set('Origin', WEB).set('Cookie', cookieFor[key]!).send(body),
});

let companyId: string;
let categoryId: string;
let locationId: string;
let skillId: string;

beforeAll(async () => {
  await seedDatabase({ reset: true });
  await syncRbac();
  cookieFor.super = await staff('super_admin', 'import-super@importer.example');
  cookieFor.admin = await staff('admin', 'import-admin@importer.example');
  cookieFor.analyst = await staff('analyst', 'import-analyst@importer.example');
  // A role that can read the review queue but cannot approve from it.
  const readOnly = await Role.create({ name: 'Import Reader', slug: 'import-reader', description: 'Reads imports only.', permissions: [(await Permission.findOne({ key: 'import:read' }).lean<{ _id: Types.ObjectId }>())!._id] });
  cookieFor.reader = await staff('import-reader', 'import-reader@importer.example', readOnly._id);
  const reviewer = await Role.create({ name: 'Import Reviewer', slug: 'import-reviewer', permissions: [(await Permission.findOne({ key: 'import:approve' }).orFail())._id] });
  cookieFor.reviewer = await staff('import-reviewer', 'reviewer@example.test', reviewer._id);
  const co = await Company.create({ name: 'Admin Entry Co', slug: 'admin-entry-co', type: 'private', website: 'https://admin-entry.example' });
  companyId = String(co._id);
  categoryId = String((await Category.findOne({ isDeleted: false }).select('_id').lean<{ _id: Types.ObjectId }>())!._id);
  locationId = String((await Location.findOne({ isDeleted: false }).select('_id').lean<{ _id: Types.ObjectId }>())!._id);
  skillId = String((await Skill.findOne({ isDeleted: false }).select('_id').lean<{ _id: Types.ObjectId }>())!._id);
});

const GOOD_DESC = 'Support the admissions team with weekly reporting and records checks for the programme.';
const sourceBody = (overrides: Record<string, unknown> = {}) => ({
  name: 'Admin Test Feed',
  connectorType: 'csv_url',
  url: 'https://feeds.admin-test.example/jobs.csv',
  termsUrl: 'https://feeds.admin-test.example/terms',
  authorizationBasis: 'Written data-sharing agreement with the employer, reference DSA-2026-14.',
  contactEmail: 'feeds@admin-test.example',
  fieldMap: { sourceIdentifier: 'id', title: 'title', companyName: 'company', description: 'description', city: 'city', jobType: 'type', workMode: 'mode', experienceLevel: 'experience', applyUrl: 'apply', deadline: 'deadline' },
  ...overrides,
});

describe('import permissions: every endpoint is refused without the right permission', () => {
  it('an analyst cannot read or change anything in the import area', async () => {
    await as('analyst').get('/import/sources').expect(403);
    await as('analyst').get('/import/staged').expect(403);
    await as('analyst').get('/import/health').expect(403);
    await as('analyst').post('/import/sources', sourceBody()).expect(403);
  });

  it('a reader can see the review queue but cannot approve, reject or bulk-decide', async () => {
    await as('reader').get('/import/staged').expect(200);
    await as('reader').post('/import/staged/64b000000000000000000001/approve', {}).expect(403);
    await as('reader').post('/import/staged/64b000000000000000000001/reject', { reason: 'not for us' }).expect(403);
    await as('reader').post('/import/staged/bulk', { ids: ['64b000000000000000000001'], action: 'approve' }).expect(403);
    await as('reader').post('/import/sources', sourceBody()).expect(403);
  });

  it('manual job creation needs job:create, which analysts lack', async () => {
    await as('analyst').post('/jobs', {}).expect(403);
  });
});

describe('source configuration is checked before it is stored', () => {
  it('a feed on a private or loopback address is refused, with a clear reason', async () => {
    const res = await as('admin').post('/import/sources', sourceBody({ url: 'https://127.0.0.1/jobs.csv' })).expect(400);
    expect(res.body.error.message).toMatch(/private|public host/);
  });

  it('a feed with embedded credentials is refused', async () => {
    await as('admin').post('/import/sources', sourceBody({ url: 'https://user:secret@feeds.admin-test.example/jobs.csv' })).expect(400);
  });

  it('an unauthorised-looking basis is refused, and a valid source is stored disabled by default', async () => {
    await as('admin').post('/import/sources', sourceBody({ authorizationBasis: 'trust me' })).expect(422);
    const res = await as('admin').post('/import/sources', sourceBody()).expect(201);
    expect(res.body.data.enabled).toBe(false);
    expect(res.body.data.health.state).toBe('unknown');
  });

  it('a source cannot be created twice under the same name', async () => {
    await as('admin').post('/import/sources', sourceBody()).expect(409);
  });

  it('disabling a source removes it from the schedule', async () => {
    const list = await as('admin').get('/import/sources').expect(200);
    const id = list.body.data.find((s: { name: string }) => s.name === 'Admin Test Feed').id;
    await as('admin').patch(`/import/sources/${id}`, { enabled: true }).expect(200);
    const enabled = await JobSource.findById(id).lean<{ nextRunAt: Date | null }>();
    expect(enabled!.nextRunAt).not.toBeNull();
    const off = await as('admin').patch(`/import/sources/${id}`, { enabled: false }).expect(200);
    expect(off.body.data.enabled).toBe(false);
    expect((await JobSource.findById(id).lean<{ nextRunAt: Date | null }>())!.nextRunAt).toBeNull();
  });
});

describe('manual job creation', () => {
  const job = (overrides: Record<string, unknown> = {}) => ({
    title: 'Programme Coordinator',
    description: GOOD_DESC,
    companyId,
    jobType: 'full_time',
    workMode: 'onsite',
    experienceLevel: 'entry',
    categoryId,
    locationIds: [locationId],
    skillIds: [skillId],
    applyUrl: 'https://admin-entry.example/careers/programme-coordinator',
    lastDateToApply: '2099-06-30T23:59:59+05:30',
    ...overrides,
  });

  it('an admin creates a draft that is never staff-verified, and records who created it', async () => {
    const res = await as('admin').post('/jobs', job()).expect(201);
    expect(res.body.data.status).toBe('draft');
    expect(res.body.data.verification).toBe('unverified');
    const doc = await Job.findById(res.body.data.id).lean<{ source: string; attribution: { verification: string; editedBy: Types.ObjectId; sourceName: string } }>();
    expect(doc!.source).toBe('admin');
    expect(doc!.attribution.verification).toBe('unverified');
    expect(String(doc!.attribution.editedBy)).toBeTruthy();
  });

  it('a listing that matches an existing one by link or by company, title and city is refused with the reason', async () => {
    const res = await as('admin').post('/jobs', job({ title: 'Programme Coordinator (Pune)' })).expect(409);
    expect(res.body.error.details.length).toBeGreaterThan(0);
    expect(res.body.error.details[0].message).toMatch(/same application link/);
  });

  it('a deadline in the past cannot be published now', async () => {
    await as('admin').post('/jobs', job({ title: 'Expired Coordinator Role', applyUrl: 'https://admin-entry.example/careers/expired', lastDateToApply: '2001-01-01T00:00:00+05:30', publishNow: true })).expect(409);
  });

  it('a scheduled listing is stored as a draft with its publish time', async () => {
    const at = new Date(Date.now() + 3 * 24 * 3600_000).toISOString();
    const res = await as('admin').post('/jobs', job({ title: 'Scheduled Coordinator', applyUrl: 'https://admin-entry.example/careers/scheduled', publishAt: at })).expect(201);
    const doc = await Job.findById(res.body.data.id).lean<{ status: string; publishAt: Date }>();
    expect(doc!.status).toBe('draft');
    expect(new Date(doc!.publishAt).toISOString()).toBe(at);
  });

  it('editing a job records the editor and refreshes its duplicate keys', async () => {
    const created = await as('admin').post('/jobs', job({ title: 'Editable Coordinator', applyUrl: 'https://admin-entry.example/careers/editable' })).expect(201);
    await as('admin').patch(`/jobs/${created.body.data.id}`, { title: 'Renamed Coordinator Role' }).expect(200);
    const doc = await Job.findById(created.body.data.id).lean<{ dedupe: { titleKey: string }; attribution: { editedBy: Types.ObjectId } }>();
    expect(doc!.dedupe.titleKey).toBe('renamed coordinator role');
    expect(String(doc!.attribution.editedBy)).toBeTruthy();
  });
});

describe('uploads: preview, mapping validation and the template', () => {
  it('the template has the canonical headers and an example row', async () => {
    const res = await as('admin').get('/import/template.csv').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.text).toMatch(/sourceIdentifier,title,companyName/);
  });

  it('a preview shows what would be staged, and writes nothing', async () => {
    const before = await StagedJob.countDocuments({});
    const csv = `id,title,company,description,city,type,mode,experience,apply,deadline\nU-1,Upload Preview Role,Admin Entry Co,${GOOD_DESC},Pune,Full time,Onsite,Fresher,https://admin-entry.example/careers/u1,2099-01-01\nU-2,No Apply,Admin Entry Co,${GOOD_DESC},Pune,Full time,Onsite,Fresher,,`;
    const map = { sourceIdentifier: 'id', title: 'title', companyName: 'company', description: 'description', city: 'city', jobType: 'type', workMode: 'mode', experienceLevel: 'experience', applyUrl: 'apply', deadline: 'deadline' };
    const res = await as('admin').post('/import/upload/preview', { csv, fieldMap: map, sourceName: 'Preview test' }).expect(200);
    expect(res.body.data.totalRows).toBe(2);
    expect(res.body.data.counts.invalid).toBe(1);
    expect(await StagedJob.countDocuments({})).toBe(before);
  });

  it('a mapping that names a column the file does not have is refused before anything is read', async () => {
    const res = await as('admin').post('/import/upload/preview', { csv: 'id,title\nA,Role', fieldMap: { sourceIdentifier: 'id', title: 'title', companyName: 'missing_column' }, sourceName: 'Bad map' }).expect(400);
    expect(res.body.error.message).toMatch(/missing_column/);
  });

  it('corrects an invalid row and publishes it only once under concurrent approval', async () => {
    const csv = 'id,title,company,description,apply\nR-1,Corrected test role,Admin Entry Co,' + GOOD_DESC + ',';
    const fieldMap = { sourceIdentifier: 'id', title: 'title', companyName: 'company', description: 'description', applyUrl: 'apply' };
    await as('admin').post('/import/upload/commit', { csv, fieldMap, sourceName: 'Corrected feed' }).expect(201);
    const row = await StagedJob.findOne({ sourceIdentifier: 'R-1', status: 'invalid' }).lean().orFail();
    const api = '/import/staged/' + row._id;
    await as('reader').post(api + '/retry', { fields: {} }).expect(403);
    const fields = { ...row.retryFields, jobType: 'Full time', workMode: 'Onsite', experienceLevel: 'Fresher', applyUrl: 'https://admin-entry.example/roles/corrected' };
    const fixed = await as('admin').post(api + '/retry', { fields }).expect(200);
    expect(fixed.body.data.status).toBe('needs_review');
    await as('reviewer').post(api + '/approve', { duplicateDecision: 'skip' }).expect(403);
    const results = await Promise.all([as('super').post(api + '/approve'), as('super').post(api + '/approve')]);
    expect(results.map(r => r.status).sort()).toEqual([200,409]);
    expect(await Job.countDocuments({ 'attribution.sourceIdentifier': 'R-1' })).toBe(1);
  });

  it('admits one worker per scheduled slot and lets an idle task run manually', async () => {
    let calls = 0;
    const run = async () => ++calls;
    const task = 'Test manual and scheduled leases';
    const results = await Promise.all(Array.from({ length: 5 }, () => runWhenDue(task, 60_000, run)));
    expect(results.filter(r => r.acquired)).toHaveLength(1);
    expect(await runWhenDue(task, 60_000, run, true)).toEqual({ acquired: true, result: 2 });
  });

  it('a commit stages the rows and records an upload run', async () => {
    const csv = `id,title,company,description,city,type,mode,experience,apply,deadline\nC-1,Committed Role,Admin Entry Co,${GOOD_DESC},Pune,Full time,Onsite,Fresher,https://admin-entry.example/careers/c1,2099-01-01`;
    const map = { sourceIdentifier: 'id', title: 'title', companyName: 'company', description: 'description', city: 'city', jobType: 'type', workMode: 'mode', experienceLevel: 'experience', applyUrl: 'apply', deadline: 'deadline' };
    const res = await as('admin').post('/import/upload/commit', { csv, fieldMap: map, sourceName: 'Commit test' }).expect(201);
    expect(res.body.data.counts.fetched).toBe(1);
    expect(await ImportRun.countDocuments({ _id: res.body.data.runId, trigger: 'upload' })).toBe(1);
  });
});

describe('verification is a staff decision, never a side effect of importing', () => {
  it('only a staff member who can approve imports may verify a listing, and the verifier is recorded', async () => {
    const created = await as('admin').post('/jobs', {
      title: 'Verification Target Role',
      description: GOOD_DESC,
      companyId,
      jobType: 'full_time',
      workMode: 'onsite',
      experienceLevel: 'entry',
      applyUrl: 'https://admin-entry.example/careers/verify-target',
      lastDateToApply: '2099-06-30T23:59:59+05:30',
    }).expect(201);
    const id = created.body.data.id;
    await as('reader').post(`/import/jobs/${id}/verification`, { verified: true }).expect(403);
    const res = await as('admin').post(`/import/jobs/${id}/verification`, { verified: true }).expect(200);
    expect(res.body.data.verification).toBe('staff_verified');
    const doc = await Job.findById(id).lean<{ attribution: { verification: string; verifiedBy: Types.ObjectId; verifiedAt: Date } }>();
    expect(doc!.attribution.verification).toBe('staff_verified');
    expect(String(doc!.attribution.verifiedBy)).toBeTruthy();
    expect(doc!.attribution.verifiedAt).toBeTruthy();
    await as('admin').post(`/import/jobs/${id}/verification`, { verified: false }).expect(200);
    const back = await Job.findById(id).lean<{ attribution: { verification: string; verifiedBy: Types.ObjectId | null } }>();
    expect(back!.attribution.verification).toBe('unverified');
    expect(back!.attribution.verifiedBy).toBeNull();
  });
});

describe('review queue and reports', () => {
  it('the health dashboard reports sources, the queue, broken links and unverified imports', async () => {
    const res = await as('admin').get('/import/health').expect(200);
    expect(res.body.data).toHaveProperty('sources');
    expect(res.body.data).toHaveProperty('staged');
    expect(res.body.data.applicationLinks).toHaveProperty('broken');
    expect(res.body.data).toHaveProperty('importedUnverifiedLive');
  });

  it('a rejection needs a reason, and an unknown record is not found', async () => {
    const staged = await StagedJob.findOne({ status: 'needs_review' }).lean<{ _id: Types.ObjectId } | null>();
    if (staged) {
      await as('admin').post(`/import/staged/${staged._id}/reject`, { reason: 'no' }).expect(422);
    }
    await as('admin').post('/import/staged/64b000000000000000000099/approve', {}).expect(404);
  });

  it('bulk decisions validate the list and the action', async () => {
    await as('admin').post('/import/staged/bulk', { ids: [], action: 'approve' }).expect(422);
    await as('admin').post('/import/staged/bulk', { ids: ['64b000000000000000000001'], action: 'publish' }).expect(422);
  });

  it('an error report downloads as CSV for a run, and an unknown run is not found', async () => {
    const run = await ImportRun.create({ sourceName: 'Report run', trigger: 'upload', status: 'partial', errors: [{ row: 3, message: 'applyUrl: link must start with https' }] });
    const res = await as('admin').get(`/import/runs/${run._id}/errors.csv`).expect(200);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    expect(res.text).toMatch(/row,message/);
    expect(res.text).toMatch(/3,applyUrl/);
    await as('admin').get('/import/runs/64b000000000000000000099/errors.csv').expect(404);
  });

  it('protects failed-run retry and requires manual uploads to be uploaded again', async () => {
    const run = await ImportRun.create({ sourceName: 'Failed upload', trigger: 'upload', status: 'failed', error: 'private provider diagnostic' });
    await as('reader').post(`/import/runs/${run._id}/retry`, {}).expect(403);
    await as('admin').post(`/import/runs/${run._id}/retry`, {}).expect(409);
    const history = await as('admin').get('/import/runs').expect(200);
    const item = history.body.data.find((row: { id: string }) => row.id === String(run._id));
    expect(item.error).not.toContain('private provider diagnostic');
    expect(item.error).toContain('Upload it again');
  });

  it('the super admin keeps every import permission', async () => {
    await as('super').get('/import/sources').expect(200);
    await as('super').post('/import/automation/run', {}).expect(200);
  });
});
