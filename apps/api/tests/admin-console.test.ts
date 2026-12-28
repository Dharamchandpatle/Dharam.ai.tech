import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { seedDatabase } from '../src/db/seed';
import { syncRbac } from '../src/db/rbac';
import { Admin, AuditLog, Company, Job, JobSubmission, Report, Role, Session, User } from '../src/models';
import { hashPassword } from '../src/utils/password';
import { sanitizeForAudit } from '../src/services/audit.service';
import { toCsv } from '../src/utils/csv';
import { hasPermission } from '../src/utils/permissions';
import { cookieHeader, cookies, PASSWORD, signUp } from './helpers';
import { Types } from 'mongoose';

const app = createApp();
const WEB = 'http://localhost:5173';
const DAY_MS = 86_400_000;
const future = () => new Date(Date.now() + 30 * DAY_MS).toISOString();

type Role_ = 'super_admin' | 'admin' | 'job_manager' | 'editor' | 'moderator' | 'analyst';
const ROLES: Role_[] = ['super_admin', 'admin', 'job_manager', 'editor', 'moderator', 'analyst'];

const cookieOf: Partial<Record<Role_, string>> = {};
const staffId: Partial<Record<Role_, string>> = {};
let publishedId: string;
let publishedCompanyIdValue = '';
let otherStaffId: string;

async function createStaff(role: Role_, email: string) {
  const r = await Role.findOne({ slug: role }).select('_id').lean<{ _id: Types.ObjectId }>();
  const admin = await Admin.create({ name: `${role} test`, email, role: r!._id, passwordHash: await hashPassword(PASSWORD) });
  return String(admin._id);
}

async function loginStaff(email: string): Promise<string> {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .set('Origin', WEB)
    .send({ email, password: PASSWORD, accountType: 'admin' })
    .expect(200);
  return cookieHeader(cookies(res));
}

beforeAll(async () => {
  await seedDatabase({ reset: true });
  await syncRbac();
  for (const role of ROLES) {
    const email = `${role.replace('_', '-')}@console.example`;
    staffId[role] = await createStaff(role, email);
    cookieOf[role] = await loginStaff(email);
  }
  otherStaffId = await createStaff('analyst', 'second-analyst@console.example');
  const job = await Job.findOne({ status: 'published' }).select('_id company').lean<{ _id: Types.ObjectId; company: Types.ObjectId }>();
  publishedId = String(job!._id);
  publishedCompanyIdValue = String(job!.company);
});

/** One request as a given role. Keeps the matrix readable. */
const as = (role: Role_) => ({
  get: (path: string) => request(app).get(`/api/v1/admin${path}`).set('Cookie', cookieOf[role]!),
  post: (path: string, body?: object) => request(app).post(`/api/v1/admin${path}`).set('Origin', WEB).set('Cookie', cookieOf[role]!).send(body ?? {}),
  patch: (path: string, body: object) => request(app).patch(`/api/v1/admin${path}`).set('Origin', WEB).set('Cookie', cookieOf[role]!).send(body),
  put: (path: string, body: object) => request(app).put(`/api/v1/admin${path}`).set('Origin', WEB).set('Cookie', cookieOf[role]!).send(body),
});

describe('authentication and the staff gate', () => {
  it('refuses anonymous requests and job seekers on every admin route', async () => {
    await request(app).get('/api/v1/admin/jobs').expect(401);
    const seeker = await signUp(app, 'seeker-not-staff@console.example');
    await request(app).get('/api/v1/admin/jobs').set('Cookie', seeker.cookie).expect(403);
  });

  it('applies a staff suspension to the very next request, without waiting for the token to expire', async () => {
    const email = 'live-suspend@console.example';
    const id = await createStaff('analyst', email);
    const cookie = await loginStaff(email);
    await request(app).get('/api/v1/admin/analytics/overview?from=2026-01-01&to=2026-01-07').set('Cookie', cookie).expect(200);

    await as('super_admin').patch(`/staff/${id}/status`, { status: 'suspended', reason: 'Test suspension' }).expect(200);
    const after = await request(app).get('/api/v1/admin/analytics/overview?from=2026-01-01&to=2026-01-07').set('Cookie', cookie).expect(401);
    expect(after.body.error.message).toMatch(/expired|invalid/);

    await as('super_admin').patch(`/staff/${id}/status`, { status: 'active' }).expect(200);
    await request(app).get('/api/v1/admin/analytics/overview?from=2026-01-01&to=2026-01-07').set('Cookie', cookie).expect(401);
    await request(app).get('/api/v1/admin/analytics/overview?from=2026-01-01&to=2026-01-07').set('Cookie', await loginStaff(email)).expect(200);
  });

  it('a staff account cannot suspend itself', async () => {
    await as('super_admin').patch(`/staff/${staffId.super_admin}/status`, { status: 'suspended' }).expect(409);
  });
});

describe('permission matrix: every role against the backend', () => {
  // Expected HTTP status per role. 200 means the permission is granted; 403 means the backend refuses it.
  const matrix: { name: string; run: (r: Role_) => Promise<number>; allowed: Role_[] }[] = [
    { name: 'list jobs (job:read)', run: async (r) => (await as(r).get('/jobs')).status, allowed: ROLES },
    { name: 'analytics overview (analytics:read)', run: async (r) => (await as(r).get('/analytics/overview?from=2026-01-01&to=2026-01-07')).status, allowed: ['super_admin', 'admin', 'analyst'] },
    { name: 'analytics CSV (analytics:export)', run: async (r) => (await as(r).get('/analytics/export.csv?from=2026-01-01&to=2026-01-07')).status, allowed: ['super_admin', 'admin', 'analyst'] },
    { name: 'audit log (audit_log:read)', run: async (r) => (await as(r).get('/audit')).status, allowed: ['super_admin', 'admin'] },
    { name: 'staff list (admin:read)', run: async (r) => (await as(r).get('/staff')).status, allowed: ['super_admin'] },
    { name: 'role matrix (role:read)', run: async (r) => (await as(r).get('/roles')).status, allowed: ['super_admin'] },
    { name: 'users (user:read)', run: async (r) => (await as(r).get('/users')).status, allowed: ['super_admin', 'admin'] },
    { name: 'submissions queue (submission:read)', run: async (r) => (await as(r).get('/submissions')).status, allowed: ['super_admin', 'admin', 'job_manager', 'moderator'] },
    { name: 'reports queue (report:read)', run: async (r) => (await as(r).get('/reports')).status, allowed: ['super_admin', 'admin', 'moderator'] },
    { name: 'job CSV export (job:export)', run: async (r) => (await as(r).get('/jobs/export.csv')).status, allowed: ['super_admin', 'admin'] },
    { name: 'companies list (company:read)', run: async (r) => (await as(r).get('/companies')).status, allowed: ROLES },
  ];

  for (const row of matrix) {
    it(`${row.name}`, async () => {
      for (const role of ROLES) {
        const status = await row.run(role);
        const expected = row.allowed.includes(role) ? 200 : 403;
        expect({ role, status }).toEqual({ role, status: expected });
      }
    });
  }

  it('GET /admin/me reports the caller’s own role and live permissions for the console to hide controls', async () => {
    const res = await as('analyst').get('/me').expect(200);
    expect(res.body.data.roleSlug).toBe('analyst');
    expect(res.body.data.perms).toEqual(expect.arrayContaining(['analytics:read', 'job:read']));
    expect(res.body.data.perms).not.toContain('job:publish');
  });

  it('permission check: the wildcard and resource:manage imply the actions they cover', () => {
    expect(hasPermission(['job:read'], 'job:publish')).toBe(false);
    expect(hasPermission(['job:manage'], 'job:publish')).toBe(true);
    expect(hasPermission(['*:manage'], 'staff:anything')).toBe(true);
    expect(hasPermission(undefined, 'job:read')).toBe(false);
  });
});

describe('job lifecycle, granular actions and history', () => {
  let draftId: string;

  beforeAll(async () => {
    const created = await as('super_admin').post(`/jobs/${publishedId}/duplicate`).expect(201);
    draftId = created.body.data.id;
    expect(created.body.data.status).toBe('draft');
    await as('super_admin').patch(`/jobs/${draftId}`, { lastDateToApply: future() }).expect(200);
  });

  it('a duplicate is an unpublished copy with its own slug and cleared counters', async () => {
    const src = await Job.findById(publishedId).lean<{ slug: string }>();
    const copy = await Job.findById(draftId).lean<{ slug: string; stats: { views: number }; source: string }>();
    expect(copy!.slug).not.toBe(src!.slug);
    expect(copy!.stats.views).toBe(0);
    expect(copy!.source).toBe('admin');
  });

  it('job_manager publishes a draft, but editor cannot (approval restriction)', async () => {
    await as('editor').post(`/jobs/${draftId}/status`, { action: 'publish' }).expect(403);
    const ok = await as('job_manager').post(`/jobs/${draftId}/status`, { action: 'publish' }).expect(200);
    expect(ok.body.data.status).toBe('published');
    expect(ok.body.data.postedAt).not.toBeNull();
  });

  it('job_manager cannot archive (needs job:delete), but admin can', async () => {
    await as('job_manager').post(`/jobs/${draftId}/status`, { action: 'archive' }).expect(403);
    await as('admin').post(`/jobs/${draftId}/status`, { action: 'unpublish' }).expect(200);
    const archived = await as('admin').post(`/jobs/${draftId}/status`, { action: 'archive' }).expect(200);
    expect(archived.body.data.status).toBe('archived');
  });

  it('refuses transitions that do not apply to the current status', async () => {
    const res = await as('super_admin').post(`/jobs/${draftId}/status`, { action: 'publish' }).expect(409);
    expect(res.body.error.message).toBe('Cannot publish a job that is archived.');
    await as('super_admin').post(`/jobs/${draftId}/status`, { action: 'restore' }).expect(200);
  });

  it('will not publish a job whose last date has passed', async () => {
    const past = new Date(Date.now() - 10 * DAY_MS).toISOString();
    await as('super_admin').patch(`/jobs/${draftId}`, { lastDateToApply: past }).expect(200);
    const res = await as('super_admin').post(`/jobs/${draftId}/status`, { action: 'publish' }).expect(409);
    expect(res.body.error.message).toMatch(/deadline has passed/);
    await as('super_admin').patch(`/jobs/${draftId}`, { lastDateToApply: future() }).expect(200);
  });

  it('bulk actions report each job separately, so one failure does not hide the others', async () => {
    const res = await as('super_admin')
      .post('/jobs/bulk', { ids: [draftId, publishedId], action: 'unpublish' })
      .expect(200);
    expect(res.body.data.updated).toEqual([publishedId]);
    expect(res.body.data.failed).toEqual([{ id: draftId, reason: 'Cannot unpublish a job that is draft.' }]);
    // Put the published seed job back so later tests see a live listing. Publishing needs a future deadline.
    await as('super_admin').patch(`/jobs/${publishedId}`, { lastDateToApply: future() }).expect(200);
    await as('super_admin').post(`/jobs/${publishedId}/status`, { action: 'publish' }).expect(200);
  });

  it('records every change with who made it and before/after values', async () => {
    const res = await as('super_admin').get(`/jobs/${draftId}/history`).expect(200);
    const actions = res.body.data.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['job.publish', 'job.unpublish', 'job.archive', 'job.restore']));
    const publish = res.body.data.find((e: { action: string }) => e.action === 'job.publish');
    expect(publish.changes.before).toEqual({ status: 'draft' });
    expect(publish.changes.after).toEqual({ status: 'published' });
    // The publish was made by the job manager, so the audit entry must name them, not the Super Admin.
    expect(publish.actor.email).toBe('job-manager@console.example');
  });

  it('editor can edit job details, but analyst cannot change anything', async () => {
    await as('editor').patch(`/jobs/${draftId}`, { title: 'Editor renamed this job' }).expect(200);
    await as('analyst').patch(`/jobs/${draftId}`, { title: 'Analyst tried to rename' }).expect(403);
  });

  it('validates edits instead of trusting the client', async () => {
    await as('editor').patch(`/jobs/${draftId}`, { applyUrl: 'javascript:alert(1)' }).expect(422);
    await as('editor').patch(`/jobs/${draftId}`, {}).expect(422);
  });

  it('rejects a malformed job id before touching the database', async () => {
    await as('super_admin').get('/jobs/not-an-id').expect(422);
  });
});

describe('approval queue', () => {
  let submissionId: string;

  beforeAll(async () => {
    const sub = await JobSubmission.create({
      status: 'submitted',
      submittedBy: { kind: 'Guest', id: null },
      contact: { name: 'Priya Hiring', email: 'hr-contact@example.com' },
      payload: {
        title: 'Junior QA Engineer',
        companyName: 'Lotus Health Foundation',
        description: 'Test quality for the Lotus portal across releases.',
        jobType: 'full_time',
        workMode: 'onsite',
        experienceLevel: 'fresher',
        locationText: 'Bengaluru',
        applyUrl: 'https://example.com/careers/qa',
        lastDateToApply: null,
      },
    });
    submissionId = String(sub._id);
  });

  it('approving needs a company when the submission has none', async () => {
    await as('job_manager').post(`/submissions/${submissionId}/decision`, { decision: 'approve' }).expect(400);
  });

  it('moderators can review the queue and approve a submission (submission:approve)', async () => {
    const pending = await as('moderator').get('/submissions').expect(200);
    expect(pending.body.data.map((s: { id: string }) => s.id)).toContain(submissionId);
    const claimed = await as('moderator').post(`/submissions/${submissionId}/decision`, { decision: 'start_review' }).expect(200);
    expect(claimed.body.data.status).toBe('under_review');
    await as('moderator').post(`/submissions/${submissionId}/decision`, { decision: 'start_review' }).expect(409);
    const approved = await as('moderator').post(`/submissions/${submissionId}/decision`, { decision: 'approve', companyId: publishedCompanyId() }).expect(200);
    expect(approved.body.data).toMatchObject({ status: 'approved', jobId: null });
    expect(await Job.countDocuments({ submission: submissionId })).toBe(0);
    await as('moderator').post(`/submissions/${submissionId}/publish`, {}).expect(403);
  });

  it('a decision is final: deciding again is a conflict', async () => {
    const res = await as('job_manager').post(`/submissions/${submissionId}/decision`, { decision: 'reject', reason: 'Too late now' }).expect(409);
    expect(res.body.error.message).toMatch(/already been decided/);
  });

  it('rejections and change requests need a written reason', async () => {
    const other = await JobSubmission.create({
      status: 'submitted',
      submittedBy: { kind: 'Guest', id: null },
      contact: { name: 'Another Contact', email: 'other-contact@example.com' },
      payload: {
        title: 'Data Entry Operator',
        companyName: 'Blue River Labs',
        description: 'Maintain records for the operations desk.',
        jobType: 'part_time',
        workMode: 'onsite',
        experienceLevel: 'fresher',
        applyEmail: 'jobs@example.com',
      },
    });
    const id = String(other._id);
    await as('job_manager').post(`/submissions/${id}/decision`, { decision: 'reject', reason: 'x' }).expect(422);
    await as('job_manager').post(`/submissions/${id}/decision`, { decision: 'request_changes', note: 'x' }).expect(422);
    await as('job_manager').post(`/submissions/${id}/decision`, { decision: 'request_changes', note: 'Add a salary range.' }).expect(409);
  });

  it('the approved submission became a live job that is linked back to it', async () => {
    const attempts = await Promise.all([
      as('admin').post(`/submissions/${submissionId}/publish`, {}),
      as('admin').post(`/submissions/${submissionId}/publish`, {}),
    ]);
    expect(attempts.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await Job.countDocuments({ submission: submissionId })).toBe(1);
    const sub = await JobSubmission.findById(submissionId).lean<{ status: string; job: Types.ObjectId }>();
    expect(sub!.status).toBe('published');
    const job = await Job.findById(sub!.job).lean<{ status: string; source: string; submission: Types.ObjectId }>();
    expect(job!.status).toBe('published');
    expect(job!.source).toBe('submission');
    expect(String(job!.submission)).toBe(submissionId);
    const detail = await as('moderator').get(`/submissions/${submissionId}`).expect(200);
    expect(detail.body.data.history).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'submission.approve', status: 'approved' }),
      expect.objectContaining({ action: 'submission.publish', status: 'published' }),
    ]));
  });
});

function publishedCompanyId() {
  return publishedCompanyIdValue;
}

describe('report triage', () => {
  let reportId: string;

  beforeAll(async () => {
    const report = await Report.create({
      targetType: 'Job',
      target: publishedId,
      reason: 'fake_or_scam',
      details: 'Asked for a registration fee before the interview.',
      reporter: { kind: 'Guest', id: null, email: 'worried.candidate@example.com' },
    });
    reportId = String(report._id);
  });

  it('keeps company reports out of content reports and resolves them without changing company verification', async () => {
    const companyId = publishedCompanyId();
    const before = await Company.findById(companyId).orFail();
    const companyReport = await Report.create({ targetType: 'Company', target: companyId, reason: 'incorrect_details', reporter: { kind: 'Guest' } });
    const content = await as('moderator').get('/reports?scope=content').expect(200);
    expect(content.body.data.every((row: { targetType: string }) => row.targetType !== 'Company')).toBe(true);
    const companies = await as('moderator').get('/reports?targetType=Company').expect(200);
    expect(companies.body.data).toEqual([expect.objectContaining({ id: String(companyReport._id), targetType: 'Company' })]);
    const endpoint = '/reports/' + companyReport._id;
    await as('moderator').patch(endpoint, { status: 'resolved', resolutionNote: 'Checked the evidence against the company profile.' }).expect(200);
    await as('moderator').patch(endpoint, { status: 'resolved', resolutionNote: 'Repeat decision' }).expect(409);
    expect((await Company.findById(companyId).orFail()).isVerified).toBe(before.isVerified);
  });

  it('assigns moderators, retains internal notes and lists moderation totals', async () => {
    const members = await as('moderator').get('/reports/moderators').expect(200);
    expect(members.body.data.some((m: { id: string }) => m.id === staffId.moderator)).toBe(true);
    await as('moderator').patch('/reports/' + reportId, { status:'investigating', assignee:staffId.analyst }).expect(400);
    await as('moderator').patch('/reports/' + reportId, { status:'investigating', assignee:staffId.moderator }).expect(200);
    const noted = await as('moderator').patch('/reports/' + reportId, { status:'investigating', internalNote:'Checked the public listing.' }).expect(200);
    expect(noted.body.data.history.at(-1).note).toBe('Checked the public listing.');
    expect((await as('moderator').get('/reports/summary')).body.data.investigating).toBeGreaterThan(0);
  });
  it('shows guest reporters with a masked email only', async () => {
    const res = await as('moderator').get('/reports').expect(200);
    const row = res.body.data.find((r: { id: string }) => r.id === reportId);
    expect(row.reporter.emailMasked).toBe('w***@example.com');
    expect(JSON.stringify(res.body)).not.toContain('worried.candidate');
  });

  it('resolving or dismissing needs a note', async () => {
    await as('moderator').patch(`/reports/${reportId}`, { status: 'resolved' }).expect(422);
  });

  it('closing the listing with a report needs job:update, which moderators lack', async () => {
    await as('moderator')
      .patch(`/reports/${reportId}`, { status: 'resolved', resolutionNote: 'Confirmed', closeListing: true })
      .expect(403);
    const still = await Job.findById(publishedId).lean<{ status: string }>();
    expect(still!.status).toBe('published');
  });

  it('a super admin can resolve and close the listing together, and it is audited', async () => {
    const res = await as('super_admin')
      .patch(`/reports/${reportId}`, { status: 'resolved', resolutionNote: 'Confirmed fee demand', closeListing: true })
      .expect(200);
    expect(res.body.data.status).toBe('resolved');
    const job = await Job.findById(publishedId).lean<{ status: string }>();
    expect(job!.status).toBe('closed');
    const audit = await AuditLog.findOne({ action: 'report.update', 'resource.id': new Types.ObjectId(reportId) }).lean();
    expect(audit).not.toBeNull();
    // A closed listing can reopen only with a deadline that is still in the future.
    await as('super_admin').patch(`/jobs/${publishedId}`, { lastDateToApply: new Date(Date.now() - DAY_MS).toISOString() }).expect(200);
    await as('super_admin').post(`/jobs/${publishedId}/status`, { action: 'publish' }).expect(409);
    await as('super_admin').patch(`/jobs/${publishedId}`, { lastDateToApply: future() }).expect(200);
    await as('super_admin').post(`/jobs/${publishedId}/status`, { action: 'publish' }).expect(200);
  });
});

describe('privilege escalation and role management', () => {
  it('an admin cannot change any staff role, including its own peers', async () => {
    await as('admin').patch(`/staff/${otherStaffId}/role`, { role: 'admin' }).expect(403);
  });

  it('nobody changes their own role', async () => {
    await as('super_admin').patch(`/staff/${staffId.super_admin}/role`, { role: 'admin' }).expect(409);
  });

  it('the Super Admin role is locked and cannot be edited through the matrix', async () => {
    await as('super_admin').put('/roles/super_admin/permissions', { permissions: ['job:read'] }).expect(409);
  });

  it('the wildcard permission cannot be granted through the matrix', async () => {
    await as('super_admin').put('/roles/analyst/permissions', { permissions: ['*:manage'] }).expect(422);
  });

  it('unknown permissions are rejected', async () => {
    await as('super_admin').put('/roles/analyst/permissions', { permissions: ['job:teleport'] }).expect(400);
  });

  it('a manager cannot grant permissions it does not hold, even if it can edit roles', async () => {
    // Give the admin role the ability to manage roles, then check it still cannot hand out permissions it lacks.
    await as('super_admin')
      .put('/roles/admin/permissions', {
        permissions: [
          'job:manage', 'company:manage', 'category:manage', 'skill:manage', 'location:manage', 'article:manage',
          'user:manage', 'employer:manage', 'submission:manage', 'report:manage', 'analytics:manage',
          'audit_log:read', 'setting:read', 'role:read', 'role:manage',
        ],
      })
      .expect(200);
    const res = await as('admin').put('/roles/analyst/permissions', { permissions: ['admin:manage'] }).expect(403);
    expect(res.body.error.message).toMatch(/do not hold/);
    // The admin role cannot drop its own role:manage either.
    await as('admin').put('/roles/admin/permissions', { permissions: ['job:read'] }).expect(409);
    // Restore the default admin role so later tests see the shipped configuration.
    await as('super_admin').put('/roles/admin/permissions', {
      permissions: [
        'job:manage', 'company:manage', 'category:manage', 'skill:manage', 'location:manage', 'article:manage',
        'user:manage', 'employer:manage', 'submission:manage', 'report:manage', 'analytics:manage', 'audit_log:read', 'setting:read',
      ],
    }).expect(200);
  });

  it('the matrix lists every role with its permissions and the full catalogue', async () => {
    const res = await as('super_admin').get('/roles').expect(200);
    const slugs = res.body.data.roles.map((r: { slug: string }) => r.slug);
    expect(slugs).toEqual(expect.arrayContaining(['super_admin', 'admin', 'job_manager', 'editor', 'moderator', 'analyst']));
    expect(res.body.data.roles.find((r: { slug: string }) => r.slug === 'super_admin').locked).toBe(true);
    expect(res.body.data.catalog.map((p: { key: string }) => p.key)).toContain('job:publish');
  });

  it('a Super Admin can change a staff member’s role, and that member’s sessions end', async () => {
    const id = await createStaff('analyst', 'promote-me@console.example');
    const cookie = await loginStaff('promote-me@console.example');
    await as('super_admin').patch(`/staff/${id}/role`, { role: 'editor' }).expect(200);
    const sessions = await Session.countDocuments({ account: id, accountModel: 'Admin', revokedAt: null });
    expect(sessions).toBe(0);
    await request(app).get('/api/v1/admin/jobs').set('Cookie', cookie).expect(401);
    const fresh = await loginStaff('promote-me@console.example');
    await request(app).get('/api/v1/admin/jobs').set('Cookie', fresh).expect(200);
    await request(app).get('/api/v1/admin/analytics/overview?from=2026-01-01&to=2026-01-07').set('Cookie', fresh).expect(403);
  });

  it('an admin cannot suspend a Super Admin, or anyone else', async () => {
    await as('admin').patch(`/staff/${staffId.analyst}/status`, { status: 'suspended' }).expect(403);
  });
});

describe('user management and sessions', () => {
  it('suspending a job seeker ends their sessions and blocks new sign-ins', async () => {
    const seeker = await signUp(app, 'to-be-suspended@console.example');
    const user = await User.findOne({ email: 'to-be-suspended@console.example' }).select('_id').lean<{ _id: Types.ObjectId }>();
    await as('admin').patch(`/users/${String(user!._id)}/status`, { status: 'suspended', reason: 'Abuse report' }).expect(200);

    await request(app).post('/api/v1/auth/refresh').set('Origin', WEB).set('Cookie', `js_rt=${seeker.jar.js_rt}`).expect(401);
    await request(app).post('/api/v1/auth/login').send({ email: 'to-be-suspended@console.example', password: PASSWORD }).expect(403);

    await as('admin').patch(`/users/${String(user!._id)}/status`, { status: 'active' }).expect(200);
  });

  it('analysts cannot suspend users', async () => {
    const someone = await User.findOne({}).select('_id').lean<{ _id: Types.ObjectId }>();
    await as('analyst').patch(`/users/${String(someone!._id)}/status`, { status: 'suspended' }).expect(403);
  });
});

describe('exports and analytics', () => {
  it('job CSV neutralises formulas and keeps the byte-order mark for spreadsheets', async () => {
    await as('super_admin').patch(`/jobs/${publishedId}`, { title: '=HYPERLINK("https://evil.example","open")' }).expect(200);
    const res = await as('super_admin').get('/jobs/export.csv').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    expect(res.text).toContain(`"'=HYPERLINK(""https://evil.example"",""open"")"`);
    await as('super_admin').patch(`/jobs/${publishedId}`, { title: 'Restored seed title for this job' }).expect(200);
  });

  it('analytics windows are validated: no inverted ranges, nothing over 366 days', async () => {
    await as('analyst').get('/analytics/overview?from=2026-03-10&to=2026-03-01').expect(422);
    await as('analyst').get('/analytics/overview?from=2024-01-01&to=2026-03-01').expect(422);
  });

  it('the overview counts only stored records, shows a comparison period, and has one point per day', async () => {
    const res = await as('super_admin').get('/analytics/overview?from=2026-03-01&to=2026-03-07').expect(200);
    const d = res.body.data;
    expect(d.series).toHaveLength(7);
    expect(d.comparison).toEqual({ from: '2026-02-22', to: '2026-02-28', days: 7 });
    expect(d.popularSearches).toBeNull();
    expect(d.totals.users).toBeGreaterThanOrEqual(1);
    expect(d.totals.active).toBeGreaterThanOrEqual(0);
  });

  it('the analytics CSV has a header row and one row per day', async () => {
    const res = await as('analyst').get('/analytics/export.csv?from=2026-03-01&to=2026-03-03&compare=false').expect(200);
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toBe('Period,Range start,Range end,Date,Time zone,Exported at (UTC),Jobs published,Job seeker registrations,Job detail views,Apply button clicks,External redirects issued,Application tracker entries added,Reports opened,Confirmed completed applications');
    expect(lines).toHaveLength(4);
  });
});

describe('audit log and sensitive data', () => {
  it('shows safe operational status to staff with setting read permission', async () => {
    const res = await as('admin').get('/system/health').expect(200);
    expect(res.body.data).toMatchObject({ databaseMode: 'externally-managed', scheduler: { running: false, tasks: [] } });
    expect(res.body.data.checks.database.status).toBe('up');
    expect(JSON.stringify(res.body)).not.toMatch(/mongodb\+srv:|REDIS_URL|RESEND_API_KEY/);
    await as('analyst').get('/system/health').expect(403);
  });

  it('records failed staff sign-in with role, outcome and request id', async () => {
    await request(app).post('/api/v1/auth/login').set('Origin', WEB)
      .send({ email: 'admin@console.example', password: 'wrong-password', accountType: 'admin' }).expect(401);
    const res = await as('admin').get('/audit?action=auth.login_failed&result=failure').expect(200);
    const entry = res.body.data.find((row: { actor: { id: string } }) => row.actor.id === staffId.admin);
    expect(entry).toMatchObject({ action: 'auth.login_failed', result: 'failure', reason: 'incorrect_password', actor: { role: 'admin' } });
    expect(entry.requestId).toBeTruthy();
    expect(JSON.stringify(entry)).not.toContain('wrong-password');
  });

  it('restricts CSV export to staff with audit export permission', async () => {
    await as('admin').get('/audit/export.csv').expect(403);
    const res = await as('super_admin').get('/audit/export.csv?result=failure').expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text).toContain('auth.login_failed');
    expect(res.text).not.toContain('wrong-password');
  });

  it('audit entries are readable by admins and filterable by resource', async () => {
    const res = await as('admin').get(`/audit?resourceType=Job&resourceId=${publishedId}`).expect(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data.every((e: { resource: { id: string } }) => e.resource.id === publishedId)).toBe(true);
  });

  it('redacts credential-like keys and shortens long text before anything is stored', () => {
    const cleaned = sanitizeForAudit({
      title: 'Ok',
      passwordHash: '$2a$secret',
      nested: { refreshToken: 'abc', email: 'private@example.com', note: 'x'.repeat(1000) },
    }) as { title: string; passwordHash: string; nested: { refreshToken: string; email: string; note: string } };
    expect(cleaned.title).toBe('Ok');
    expect(cleaned.passwordHash).toBe('[redacted]');
    expect(cleaned.nested.refreshToken).toBe('[redacted]');
    expect(cleaned.nested.email).toBe('[redacted]');
    expect(cleaned.nested.note.length).toBeLessThanOrEqual(501);
  });

  it('CSV cells that could run as formulas are prefixed, and quotes are escaped', () => {
    const csv = toCsv(['a', 'b'], [['=cmd', 'say "hi", ok']]);
    expect(csv).toBe(`a,b\r\n'=cmd,"say ""hi"", ok"\r\n`);
  });
});
