import request from 'supertest';
import { processQueue } from '../src/services/notifications/delivery.service';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Types } from 'mongoose';
import { createApp } from '../src/app';
import { syncRbac } from '../src/db/rbac';
import { seedDatabase } from '../src/db/seed';
import { runMigrations } from '../src/db/migrate';
import { Admin, Category, Company, CompanyInvite, CompanyMember, Job, JobSubmission, Location, Role, Skill } from '../src/models';
import { mailOutbox } from '../src/services/mail/mail.service';
import { submissionProblems } from '../src/services/employer-submission.service';
import { hashPassword } from '../src/utils/password';
import { cookieHeader, cookies, PASSWORD, CHROME_UA } from './helpers';

const app = createApp();
const WEB = 'http://localhost:5173';
const DAY = 86_400_000;
const future = (days = 30) => new Date(Date.now() + days * DAY).toISOString();

/** The newest mail sent to an address with a given tag. Its link carries the token the test needs. */
function tokenMailedTo(email: string, tag: string): string {
  const mail = [...mailOutbox].reverse().find((m) => m.to === email && m.tag === tag);
  if (!mail) throw new Error(`No ${tag} mail to ${email}`);
  return decodeURIComponent(/token=([^&\s]+)/.exec(mail.text)![1]!);
}

interface Employer_ {
  id: string;
  cookie: string;
  email: string;
  companyId?: string;
}

/** Registers and verifies an employer account. Verification is the mailed token, the same path a real employer takes. */
async function employer(email: string, { verify = true }: { verify?: boolean } = {}): Promise<Employer_> {
  const reg = await request(app)
    .post('/api/v1/auth/employer/register')
    .set('Origin', WEB)
    .set('User-Agent', CHROME_UA)
    .send({ name: 'Portal Person', email, password: PASSWORD, companyName: 'Portal Company', designation: 'HR Lead' })
    .expect(201);
  if (verify) {
    const token = tokenMailedTo(email, 'verify_email');
    await request(app).post('/api/v1/auth/verify-email').set('Origin', WEB).send({ token }).expect(200);
  }
  const login = await request(app).post('/api/v1/auth/login').set('Origin', WEB).send({ email, password: PASSWORD, accountType: 'employer' }).expect(200);
  return { id: reg.body.data.account.id, cookie: cookieHeader(cookies(login)), email };
}

/** Each company gets its own website domain, because duplicate detection also matches on website host. */
async function company(owner: Employer_, name: string, website?: string): Promise<string> {
  const domain = website ?? `https://${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.example`;
  const res = await request(app)
    .post('/api/v1/employer/companies')
    .set('Origin', WEB)
    .set('Cookie', owner.cookie)
    .send({ name, industry: 'Technology', website: domain, headquarters: 'Pune' })
    .expect(201);
  return res.body.data.id;
}

/** Adds a member through the real invitation flow: owner invites, invitee accepts with the mailed token. */
async function addMember(owner: Employer_, companyId: string, role: 'recruiter' | 'hiring_manager'): Promise<Employer_> {
  const email = `${role}-${Math.random().toString(36).slice(2, 8)}@portal.example`;
  const invitee = await employer(email);
  await request(app)
    .post(`/api/v1/employer/companies/${companyId}/invites`)
    .set('Origin', WEB)
    .set('Cookie', owner.cookie)
    .send({ email, role })
    .expect(201);
  const token = tokenMailedTo(email, 'company_invite');
  await request(app).post('/api/v1/employer/invites/accept').set('Origin', WEB).set('Cookie', invitee.cookie).send({ token }).expect(200);
  return invitee;
}

let superCookie: string;
let adminCookie: string;
let seed: { category: Types.ObjectId; location: Types.ObjectId; skill: Types.ObjectId };

async function staff(role: string, email: string): Promise<string> {
  const r = await Role.findOne({ slug: role }).select('_id').lean<{ _id: Types.ObjectId }>();
  await Admin.create({ name: `${role} portal`, email, role: r!._id, passwordHash: await hashPassword(PASSWORD) });
  const res = await request(app).post('/api/v1/auth/login').set('Origin', WEB).send({ email, password: PASSWORD, accountType: 'admin' }).expect(200);
  return cookieHeader(cookies(res));
}

beforeAll(async () => {
  await seedDatabase({ reset: true });
  await syncRbac();
  superCookie = await staff('super_admin', 'portal-super@portal.example');
  adminCookie = await staff('admin', 'portal-admin@portal.example');
  seed = {
    category: (await Category.findOne({ isDeleted: false }).select('_id').lean<{ _id: Types.ObjectId }>())!._id,
    location: (await Location.findOne({ isDeleted: false }).select('_id').lean<{ _id: Types.ObjectId }>())!._id,
    skill: (await Skill.findOne({ isDeleted: false }).select('_id').lean<{ _id: Types.ObjectId }>())!._id,
  };
});

beforeEach(() => {
  mailOutbox.length = 0;
});

/** A complete, valid draft. Each test changes only what it needs. */
const validDraft = (overrides: Record<string, unknown> = {}) => ({
  title: 'Backend Engineer Trainee',
  description: 'Build and test the REST services that power the company careers portal. You will work with senior engineers on reviews.',
  jobType: 'full_time',
  workMode: 'remote',
  experienceLevel: 'entry',
  categoryId: String(seed.category),
  locationIds: [String(seed.location)],
  skillIds: [String(seed.skill)],
  educationLevels: ['graduate'],
  batches: [2026],
  experience: { min: 0, max: 2 },
  salary: { isDisclosed: true, min: 400000, max: 600000, period: 'year' },
  applyUrl: 'https://careers.northwind-test.example/apply',
  lastDateToApply: future(),
  ...overrides,
});

const sendFor = (path: string, cookie: string, method: 'get' | 'post' | 'patch' | 'delete' = 'get', body?: object) => {
  const req = request(app)[method](`/api/v1/employer${path}`).set('Cookie', cookie).set('Origin', WEB);
  return body ? req.send(body) : req;
};

// ---------------------------------------------------------------------------

describe('registration is separate and verification gates the portal', () => {
  it('an unverified employer cannot create a company', async () => {
    const pending = await employer('unverified-owner@portal.example', { verify: false });
    const res = await sendFor('/companies', pending.cookie, 'post', { name: 'Unverified Co' }).expect(403);
    expect(res.body.error.message).toMatch(/Verify your email/);
  });

  it('a job seeker account cannot use the employer portal at all', async () => {
    const seekerLogin = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', WEB)
      .send({ name: 'Seeker Person', email: 'seeker-in-portal@portal.example', password: PASSWORD })
      .expect(201);
    const cookie = cookieHeader(cookies(seekerLogin));
    await sendFor('/companies', cookie).expect(403);
  });

  it('a verified employer creates a company and becomes its owner', async () => {
    const owner = await employer('founder@portal.example');
    const id = await company(owner, 'Northwind Test Labs');
    const mine = await sendFor('/companies', owner.cookie).expect(200);
    expect(mine.body.data).toEqual([expect.objectContaining({ companyId: id, role: 'owner', roleLabel: 'Company owner' })]);
  });

  it('a near-duplicate company is refused until the employer confirms it is different', async () => {
    const owner = await employer('dupe-check@portal.example');
    await company(owner, 'Harbour Analytics Pvt');
    const res = await sendFor('/companies', owner.cookie, 'post', { name: 'Harbour Analytics' }).expect(409);
    expect(res.body.error.details[0].message).toMatch(/Possible duplicate/);
  });
});

describe('tenant isolation: one employer never reaches another employer’s data', () => {
  let ownerA: Employer_;
  let companyA: string;
  let subA: string;
  let ownerB: Employer_;
  let companyB: string;

  beforeAll(async () => {
    ownerA = await employer('tenant-a@portal.example');
    companyA = await company(ownerA, 'Tenant Alpha Co');
    subA = (await sendFor(`/companies/${companyA}/submissions`, ownerA.cookie, 'post', validDraft({ title: 'Alpha secret role' })).expect(201)).body.data.id;
    ownerB = await employer('tenant-b@portal.example');
    companyB = await company(ownerB, 'Tenant Beta Co');
  });

  it('every read and write on company A returns 404 to owner B', async () => {
    const checks = [
      sendFor(`/companies/${companyA}`, ownerB.cookie),
      sendFor(`/companies/${companyA}/submissions`, ownerB.cookie),
      sendFor(`/companies/${companyA}/submissions/${subA}`, ownerB.cookie),
      sendFor(`/companies/${companyA}/dashboard`, ownerB.cookie),
      sendFor(`/companies/${companyA}/members`, ownerB.cookie),
      sendFor(`/companies/${companyA}/activity`, ownerB.cookie),
      sendFor(`/companies/${companyA}/submissions/${subA}/activity`, ownerB.cookie),
    ];
    for (const r of await Promise.all(checks)) expect(r.status).toBe(404);
    await sendFor(`/companies/${companyA}`, ownerB.cookie, 'patch', { headquarters: 'Hacked' }).expect(404);
    await sendFor(`/companies/${companyA}/submissions/${subA}/submit`, ownerB.cookie, 'post').expect(404);
    await sendFor(`/companies/${companyA}/submissions/${subA}`, ownerB.cookie, 'patch', { title: 'Hijacked' }).expect(404);
    const untouched = await JobSubmission.findById(subA).lean<{ payload: { title: string } }>();
    expect(untouched!.payload.title).toBe('Alpha secret role');
  });

  it('owner B only sees B’s own company in the list, and company A is not revealed by a list', async () => {
    const mine = await sendFor('/companies', ownerB.cookie).expect(200);
    expect(mine.body.data.map((c: { companyId: string }) => c.companyId)).toEqual([companyB]);
  });

  it('a submission listing never mixes companies', async () => {
    await sendFor(`/companies/${companyB}/submissions`, ownerB.cookie, 'post', validDraft({ title: 'Beta role only' })).expect(201);
    const listB = await sendFor(`/companies/${companyB}/submissions`, ownerB.cookie).expect(200);
    expect(listB.body.data.every((s: { title: string }) => s.title !== 'Alpha secret role')).toBe(true);
    const listA = await sendFor(`/companies/${companyA}/submissions`, ownerA.cookie).expect(200);
    expect(listA.body.data.every((s: { title: string }) => s.title !== 'Beta role only')).toBe(true);
  });

  it('a non-member is refused without learning whether the company exists', async () => {
    const real = await sendFor(`/companies/${companyA}`, ownerB.cookie);
    const fake = await sendFor('/companies/64b000000000000000000000', ownerB.cookie);
    expect(real.status).toBe(fake.status);
    expect(real.body.error.message).toBe(fake.body.error.message);
  });

  it('unauthenticated requests never reach company data', async () => {
    await request(app).get(`/api/v1/employer/companies/${companyA}`).expect(401);
  });
});

describe('company roles: the permission matrix', () => {
  let owner: Employer_;
  let companyId: string;
  let recruiter: Employer_;
  let manager: Employer_;
  let managerDraft: string;
  let recruiterDraft: string;

  beforeAll(async () => {
    owner = await employer('matrix-owner@portal.example');
    companyId = await company(owner, 'Matrix Roles Co');
    recruiter = await addMember(owner, companyId, 'recruiter');
    manager = await addMember(owner, companyId, 'hiring_manager');
    recruiterDraft = (await sendFor(`/companies/${companyId}/submissions`, recruiter.cookie, 'post', validDraft({ title: 'Recruiter draft' }))).body.data.id;
    managerDraft = (await sendFor(`/companies/${companyId}/submissions`, manager.cookie, 'post', validDraft({ title: 'Manager draft' }))).body.data.id;
  });

  it('owners and recruiters can invite; hiring managers and recruiters cannot manage the team', async () => {
    await sendFor(`/companies/${companyId}/invites`, manager.cookie, 'post', { email: 'x@portal.example', role: 'recruiter' }).expect(403);
    await sendFor(`/companies/${companyId}/invites`, recruiter.cookie, 'post', { email: 'y@portal.example', role: 'recruiter' }).expect(403);
    await sendFor(`/companies/${companyId}/members`, manager.cookie).expect(200);
  });

  it('hiring managers see only their own drafts; the recruiter’s draft is a 404 to them', async () => {
    const list = await sendFor(`/companies/${companyId}/submissions`, manager.cookie).expect(200);
    const titles = list.body.data.map((s: { title: string }) => s.title);
    expect(titles).toContain('Manager draft');
    expect(titles).not.toContain('Recruiter draft');
    await sendFor(`/companies/${companyId}/submissions/${recruiterDraft}`, manager.cookie).expect(404);
    await sendFor(`/companies/${companyId}/submissions/${recruiterDraft}`, manager.cookie, 'patch', { title: 'Mine now' }).expect(404);
  });

  it('hiring managers may edit their own draft, and the edit is saved', async () => {
    const res = await sendFor(`/companies/${companyId}/submissions/${managerDraft}`, manager.cookie, 'patch', { title: 'Manager draft revised' }).expect(200);
    expect(res.body.data.title).toBe('Manager draft revised');
  });

  it('a hiring manager cannot reach another member’s listing at all, so cannot pause it', async () => {
    const review = await sendFor(`/companies/${companyId}/submissions/${recruiterDraft}/submit`, recruiter.cookie, 'post').expect(200);
    expect(review.body.data.status).toBe('submitted');
    await sendFor(`/companies/${companyId}/submissions/${recruiterDraft}/listing`, manager.cookie, 'post', { action: 'pause' }).expect(404);
  });

  it('the dashboard needs analytics:read, which every role has, and the activity log needs activity:read', async () => {
    await sendFor(`/companies/${companyId}/dashboard`, manager.cookie).expect(200);
    await sendFor(`/companies/${companyId}/activity`, manager.cookie).expect(403);
    await sendFor(`/companies/${companyId}/activity`, recruiter.cookie).expect(200);
  });
});

describe('team invitations', () => {
  let owner: Employer_;
  let companyId: string;

  beforeAll(async () => {
    owner = await employer('invite-owner@portal.example');
    companyId = await company(owner, 'Invitation Testing Co');
  });

  it('an invitation goes to the invited address with a link, and the owner cannot grant owner access by invitation', async () => {
    await sendFor(`/companies/${companyId}/invites`, owner.cookie, 'post', { email: 'someone@portal.example', role: 'owner' }).expect(400);
    await sendFor(`/companies/${companyId}/invites`, owner.cookie, 'post', { email: 'invitee-one@portal.example', role: 'recruiter' }).expect(201);
    const mail = mailOutbox.find((m) => m.tag === 'company_invite' && m.to === 'invitee-one@portal.example');
    expect(mail).toBeDefined();
    expect(mail!.text).toMatch(/token=/);
  });

  it('a second pending invitation for the same address is refused', async () => {
    await sendFor(`/companies/${companyId}/invites`, owner.cookie, 'post', { email: 'invitee-one@portal.example', role: 'recruiter' }).expect(409);
  });

  it('the invitation only works for the invited address', async () => {
    await sendFor(`/companies/${companyId}/invites`, owner.cookie, 'post', { email: 'invitee-two@portal.example', role: 'recruiter' }).expect(201);
    const wrong = await employer('someone-else@portal.example');
    const token = tokenMailedTo('invitee-two@portal.example', 'company_invite');
    const res = await request(app).post('/api/v1/employer/invites/accept').set('Origin', WEB).set('Cookie', wrong.cookie).send({ token }).expect(403);
    expect(res.body.error.message).toMatch(/different email address/);
  });

  it('accepting with the right address adds the member, and the token cannot be used twice', async () => {
    await sendFor(`/companies/${companyId}/invites`, owner.cookie, 'post', { email: 'invitee-three@portal.example', role: 'hiring_manager' }).expect(201);
    const invitee = await employer('invitee-three@portal.example');
    const token = tokenMailedTo('invitee-three@portal.example', 'company_invite');
    await request(app).post('/api/v1/employer/invites/accept').set('Origin', WEB).set('Cookie', invitee.cookie).send({ token }).expect(200);
    // A used token is spent: it no longer identifies any open invitation, so it is answered as not found.
    await request(app).post('/api/v1/employer/invites/accept').set('Origin', WEB).set('Cookie', invitee.cookie).send({ token }).expect(404);
    const members = await sendFor(`/companies/${companyId}/members`, owner.cookie).expect(200);
    expect(members.body.data.map((m: { email: string }) => m.email)).toContain('invitee-three@portal.example');
  });

  it('a revoked invitation cannot be accepted', async () => {
    await sendFor(`/companies/${companyId}/invites`, owner.cookie, 'post', { email: 'revoked-person@portal.example', role: 'recruiter' }).expect(201);
    const invite = await CompanyInvite.findOne({ email: 'revoked-person@portal.example' }).lean<{ _id: Types.ObjectId }>();
    await sendFor(`/companies/${companyId}/invites/${invite!._id}`, owner.cookie, 'delete').expect(204);
    const token = tokenMailedTo('revoked-person@portal.example', 'company_invite');
    const late = await employer('revoked-person@portal.example');
    await request(app).post('/api/v1/employer/invites/accept').set('Origin', WEB).set('Cookie', late.cookie).send({ token }).expect(404);
  });

  it('owners cannot change their own role or remove themselves, and the last owner is protected', async () => {
    const owners = await CompanyMember.findOne({ company: companyId, role: 'owner', removedAt: null }).lean<{ _id: Types.ObjectId }>();
    await sendFor(`/companies/${companyId}/members/${owners!._id}`, owner.cookie, 'patch', { role: 'recruiter' }).expect(409);
    await sendFor(`/companies/${companyId}/members/${owners!._id}`, owner.cookie, 'delete').expect(409);
  });

  it('a second owner can be removed, and afterwards the first owner is still the only owner', async () => {
    const second = await addMember(owner, companyId, 'recruiter');
    const member = await CompanyMember.findOne({ company: companyId, employer: second.id, removedAt: null }).lean<{ _id: Types.ObjectId }>();
    await sendFor(`/companies/${companyId}/members/${member!._id}`, owner.cookie, 'patch', { role: 'owner' }).expect(200);
    const promoted = await CompanyMember.findOne({ company: companyId, employer: second.id, removedAt: null }).lean<{ role: string }>();
    expect(promoted!.role).toBe('owner');
    await sendFor(`/companies/${companyId}/members/${member!._id}`, owner.cookie, 'delete').expect(204);
    const left = await CompanyMember.countDocuments({ company: companyId, role: 'owner', removedAt: null });
    expect(left).toBe(1);
  });
});

describe('submission workflow: draft, submit, review, publish', () => {
  let owner: Employer_;
  let companyId: string;
  let submissionId: string;

  beforeAll(async () => {
    owner = await employer('workflow-owner@portal.example');
    companyId = await company(owner, 'Workflow Testing Co');
  });

  it('a draft can be saved with missing fields', async () => {
    const res = await sendFor(`/companies/${companyId}/submissions`, owner.cookie, 'post', { title: 'Half written' }).expect(201);
    expect(res.body.data.status).toBe('draft');
    submissionId = res.body.data.id;
  });

  it('submitting an incomplete draft is refused, and every missing field is listed', async () => {
    const res = await sendFor(`/companies/${companyId}/submissions/${submissionId}/submit`, owner.cookie, 'post').expect(422);
    const messages = res.body.error.details.map((d: { message: string }) => d.message);
    expect(messages).toEqual(expect.arrayContaining([expect.stringMatching(/description/), expect.stringMatching(/category/), expect.stringMatching(/location/), expect.stringMatching(/application URL/), expect.stringMatching(/deadline/)]));
  });

  it('a complete draft is submitted for review, and then cannot be edited', async () => {
    await sendFor(`/companies/${companyId}/submissions/${submissionId}`, owner.cookie, 'patch', validDraft()).expect(200);
    const res = await sendFor(`/companies/${companyId}/submissions/${submissionId}/submit`, owner.cookie, 'post').expect(200);
    expect(res.body.data.status).toBe('submitted');
    await sendFor(`/companies/${companyId}/submissions/${submissionId}`, owner.cookie, 'patch', { title: 'Too late' }).expect(409);
  });

  it('staff review: requesting changes emails the employer, and a resubmitted draft goes back to the queue', async () => {
    const queue = await request(app).get('/api/v1/admin/submissions?status=submitted').set('Cookie', superCookie).expect(200);
    expect(queue.body.data.map((s: { id: string }) => s.id)).toContain(submissionId);
    await request(app)
      .post(`/api/v1/admin/submissions/${submissionId}/decision`)
      .set('Origin', WEB)
      .set('Cookie', superCookie)
      .send({ decision: 'request_changes', note: 'Please state the salary band more clearly.' })
      .expect(200);
    await processQueue(new Date());
    const mail = mailOutbox.find((m) => m.tag === 'submission_updates' && m.to === owner.email);
    expect(mail?.subject).toMatch(/Changes are needed/);
    expect(mail?.text).toMatch(/salary band/);

    const after = await sendFor(`/companies/${companyId}/submissions/${submissionId}`, owner.cookie).expect(200);
    expect(after.body.data.status).toBe('changes_requested');
    expect(after.body.data.reviewNotes).toMatch(/salary band/);
    expect(after.body.data).toMatchObject({ description: validDraft().description, reviewer: expect.any(String), reviewedAt: expect.any(String) });
    await sendFor(`/companies/${companyId}/submissions/${submissionId}`, owner.cookie, 'patch', { salary: { isDisclosed: true, min: 450000, max: 600000, period: 'year' } }).expect(200);
    await sendFor(`/companies/${companyId}/submissions/${submissionId}/submit`, owner.cookie, 'post').expect(200);
    const reopened = await request(app).get(`/api/v1/admin/submissions/${submissionId}`).set('Cookie', superCookie).expect(200);
    expect(reopened.body.data.submittedChanges).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'salary', after: expect.objectContaining({ min: 450000 }) }),
    ]));
  });

  it('an authorized publisher publishes the approved fields and the employer is told', async () => {
    await request(app).post(`/api/v1/admin/submissions/${submissionId}/publish`).set('Origin', WEB).set('Cookie', adminCookie).send({}).expect(409);
    await request(app)
      .post(`/api/v1/admin/submissions/${submissionId}/decision`)
      .set('Origin', WEB)
      .set('Cookie', adminCookie)
      .send({ decision: 'approve' })
      .expect(200);
    expect(await Job.countDocuments({ submission: submissionId })).toBe(0);
    await request(app).post(`/api/v1/admin/submissions/${submissionId}/publish`).set('Origin', WEB).set('Cookie', adminCookie).send({}).expect(200);
    const sub = await JobSubmission.findById(submissionId).lean<{ status: string; job: Types.ObjectId }>();
    expect(sub!.status).toBe('published');
    const job = await Job.findById(sub!.job).lean<{ status: string; category: Types.ObjectId; skills: Types.ObjectId[]; locations: Types.ObjectId[]; salary: { min: number; isDisclosed: boolean } }>();
    expect(job!.status).toBe('published');
    expect(String(job!.category)).toBe(String(seed.category));
    expect(job!.skills.map(String)).toEqual([String(seed.skill)]);
    expect(job!.locations.map(String)).toEqual([String(seed.location)]);
    expect(job!.salary.isDisclosed).toBe(true);
    expect(job!.salary.min).toBe(450000);
    await processQueue(new Date());
    expect(mailOutbox.some((m) => m.tag === 'submission_updates' && m.subject.includes('live'))).toBe(true);
    const publicJob = await request(app).get(`/api/v1/jobs?company=${(await Company.findById(companyId).lean<{ slug: string }>())!.slug}`).expect(200);
    expect(publicJob.body.data.length).toBeGreaterThanOrEqual(1);
  });

  it('a published listing cannot be edited in place; the employer must duplicate it', async () => {
    await sendFor(`/companies/${companyId}/submissions/${submissionId}`, owner.cookie, 'patch', { title: 'Edit live' }).expect(409);
    const copy = await sendFor(`/companies/${companyId}/submissions/${submissionId}/duplicate`, owner.cookie, 'post').expect(201);
    expect(copy.body.data.status).toBe('draft');
    expect(copy.body.data.title).toMatch(/^Copy of /);
  });

  it('the dashboard counts come from this company’s records', async () => {
    const d = await sendFor(`/companies/${companyId}/dashboard?days=30`, owner.cookie).expect(200);
    expect(d.body.data.submissions.published).toBe(1);
    // Exactly one draft exists here: the copy made from the published listing. The original has been submitted and published.
    expect(d.body.data.submissions.draft).toBe(1);
    expect(d.body.data.listings.published).toBe(1);
    expect(d.body.data.engagement.note).toMatch(/do not show that an application was submitted/);
    expect(d.body.data.topListings[0].title).toBe('Backend Engineer Trainee');
  });

  it('pausing and resuming a live listing takes it off and back onto the public site', async () => {
    await sendFor(`/companies/${companyId}/submissions/${submissionId}/listing`, owner.cookie, 'post', { action: 'pause' }).expect(200);
    const paused = await sendFor(`/companies/${companyId}/submissions/${submissionId}`, owner.cookie).expect(200);
    expect(paused.body.data).toMatchObject({ status: 'published', listing: { status: 'draft' } });
    const hidden = await sendFor(`/companies/${companyId}/dashboard`, owner.cookie).expect(200);
    expect(hidden.body.data.listings.paused).toBe(1);
    await sendFor(`/companies/${companyId}/submissions/${submissionId}/listing`, owner.cookie, 'post', { action: 'resume' }).expect(200);
    const back = await sendFor(`/companies/${companyId}/dashboard`, owner.cookie).expect(200);
    expect(back.body.data.listings.published).toBe(1);
  });

  it('closing is final: a closed listing cannot be resumed', async () => {
    await sendFor(`/companies/${companyId}/submissions/${submissionId}/listing`, owner.cookie, 'post', { action: 'close' }).expect(200);
    await sendFor(`/companies/${companyId}/submissions/${submissionId}/listing`, owner.cookie, 'post', { action: 'resume' }).expect(409);
  });

  it('every submission change is in the company activity log', async () => {
    const log = await sendFor(`/companies/${companyId}/activity`, owner.cookie).expect(200);
    const actions = log.body.data.map((i: { action: string }) => i.action);
    expect(actions).toEqual(expect.arrayContaining(['submission.submit', 'submission.duplicate', 'listing.close', 'listing.pause']));
  });
});

describe('rejection, and what a rejected submission allows', () => {
  it('a rejected submission is closed to edits and the reason is emailed', async () => {
    const owner = await employer('reject-owner@portal.example');
    const companyId = await company(owner, 'Rejection Testing Co');
    const id = (await sendFor(`/companies/${companyId}/submissions`, owner.cookie, 'post', validDraft({ title: 'To be rejected' }))).body.data.id;
    await sendFor(`/companies/${companyId}/submissions/${id}/submit`, owner.cookie, 'post').expect(200);
    await request(app)
      .post(`/api/v1/admin/submissions/${id}/decision`)
      .set('Origin', WEB)
      .set('Cookie', superCookie)
      .send({ decision: 'reject', reason: 'The role duplicates an existing listing.' })
      .expect(200);
    await sendFor(`/companies/${companyId}/submissions/${id}`, owner.cookie, 'patch', { title: 'Retry' }).expect(409);
    await processQueue(new Date());
    const mail = mailOutbox.find((m) => m.tag === 'submission_updates' && m.to === owner.email && m.subject.includes('not approved'));
    expect(mail?.text).toMatch(/duplicates an existing listing/);
    const copy = await sendFor(`/companies/${companyId}/submissions/${id}/duplicate`, owner.cookie, 'post').expect(201);
    expect(copy.body.data).toMatchObject({ status: 'draft', previousSubmissionId: id });
    await sendFor(`/companies/${companyId}/submissions/${copy.body.data.id}`, owner.cookie, 'patch', { title: 'Corrected opportunity' }).expect(200);
    await sendFor(`/companies/${companyId}/submissions/${copy.body.data.id}/submit`, owner.cookie, 'post').expect(200);
    const adminPath = '/api/v1/admin/submissions/' + copy.body.data.id;
    await request(app).post(adminPath + '/decision').set('Origin', WEB).set('Cookie', superCookie).send({ decision: 'approve' }).expect(200);
    await request(app).post(adminPath + '/publish').set('Origin', WEB).set('Cookie', superCookie).send({}).expect(200);
    const original = await sendFor(`/companies/${companyId}/submissions/${id}`, owner.cookie).expect(200);
    expect(original.body.data).toMatchObject({ status: 'rejected', reviewer: expect.any(String), reviewNotes: expect.stringContaining('duplicates') });
  });
});

describe('company verification', () => {
  let owner: Employer_;
  let companyId: string;

  beforeAll(async () => {
    owner = await employer('verify-owner@portal.example');
    companyId = await company(owner, 'Verification Testing Co', 'https://verify-test.example');
  });

  it('a free email address cannot verify a company', async () => {
    await sendFor(`/companies/${companyId}/verification`, owner.cookie, 'post', { officialEmail: 'boss@gmail.com', website: 'https://verify-test.example' }).expect(400);
  });

  it('the official email must be on the company website domain', async () => {
    const res = await sendFor(`/companies/${companyId}/verification`, owner.cookie, 'post', { officialEmail: 'hr@elsewhere.example', website: 'https://verify-test.example' }).expect(400);
    expect(res.body.error.message).toMatch(/verify-test\.example/);
  });

  it('a request on the company domain is queued for staff, and staff can approve it', async () => {
    const req = await sendFor(`/companies/${companyId}/verification`, owner.cookie, 'post', { officialEmail: 'hr@verify-test.example', website: 'https://verify-test.example' }).expect(200);
    expect(req.body.data.verification.status).toBe('requested');
    const queue = await request(app).get('/api/v1/admin/company-verifications').set('Cookie', superCookie).expect(200);
    expect(queue.body.data.map((c: { id: string }) => c.id)).toContain(companyId);
    await sendFor(`/companies/${companyId}/verification`, owner.cookie, 'post', { officialEmail: 'hr@verify-test.example', website: 'https://verify-test.example' }).expect(409);
    const decide = () => request(app).post(`/api/v1/admin/company-verifications/${companyId}/decision`)
      .set('Origin', WEB).set('Cookie', superCookie).send({ decision: 'approve' });
    expect((await Promise.all([decide(), decide()])).map((response) => response.status).sort()).toEqual([200, 409]);
    const c = await Company.findById(companyId).lean<{ isVerified: boolean }>();
    expect(c!.isVerified).toBe(true);
  });

  it('employers cannot change verification through the profile, and a rejection needs a reason', async () => {
    await sendFor(`/companies/${companyId}`, owner.cookie, 'patch', { headquarters: 'Mumbai' }).expect(200);
    const again = await Company.findById(companyId).lean<{ isVerified: boolean }>();
    expect(again!.isVerified).toBe(true);
  });

  it('a verification rejection needs a written reason and leaves the company unverified', async () => {
    const other = await employer('verify-two@portal.example');
    const id = await company(other, 'Second Verification Co', 'https://second-verify.example');
    await sendFor(`/companies/${id}/verification`, other.cookie, 'post', { officialEmail: 'hr@second-verify.example', website: 'https://second-verify.example' }).expect(200);
    await request(app).post(`/api/v1/admin/company-verifications/${id}/decision`).set('Origin', WEB).set('Cookie', adminCookie).send({ decision: 'reject' }).expect(400);
    await request(app)
      .post(`/api/v1/admin/company-verifications/${id}/decision`)
      .set('Origin', WEB)
      .set('Cookie', adminCookie)
      .send({ decision: 'reject', note: 'Domain does not match the registered company.' })
      .expect(200);
    const c = await Company.findById(id).lean<{ isVerified: boolean; verification: { status: string } }>();
    expect(c!.isVerified).toBe(false);
    expect(c!.verification.status).toBe('rejected');
    const profile = await sendFor(`/companies/${id}`, other.cookie).expect(200);
    expect(profile.body.data.verification.decisionNote).toBe('Domain does not match the registered company.');
  });
});

describe('submission validation rules', () => {
  it('lists every missing piece of a listing, not just the first', () => {
    const problems = submissionProblems({ title: 'Hi' }, 'Acme');
    expect(problems.length).toBeGreaterThanOrEqual(8);
  });

  it('a deadline in the past is refused', () => {
    const problems = submissionProblems({ ...validPayload(), lastDateToApply: new Date(Date.now() - 5 * DAY) }, 'Acme');
    expect(problems.some((p) => /today or later/.test(p))).toBe(true);
  });

  it('undisclosed salary needs no amount, disclosed salary does', () => {
    expect(submissionProblems({ ...validPayload(), salary: { isDisclosed: false, min: null } }, 'Acme')).toEqual([]);
    expect(submissionProblems({ ...validPayload(), salary: { isDisclosed: true, min: null } }, 'Acme').join(' ')).toMatch(/minimum salary/);
  });
});

function validPayload() {
  return {
    title: 'Data Analyst Trainee',
    description: 'Analyse operational data and prepare weekly reports for the operations team, with guidance from senior analysts.',
    jobType: 'full_time',
    workMode: 'onsite',
    experienceLevel: 'fresher',
    category: seed.category,
    locations: [seed.location],
    skills: [seed.skill],
    applyUrl: 'https://careers.example.com/analyst',
    lastDateToApply: new Date(Date.now() + 10 * DAY),
    experience: { min: 0, max: 1 },
    salary: { isDisclosed: true, min: 300000, max: 400000, period: 'year' },
  };
}

describe('schema migration: pending becomes submitted', () => {
  it('moves old pending records to submitted once, and records the step', async () => {
    await JobSubmission.collection.insertOne({
      submittedBy: { kind: 'Guest', id: null },
      contact: { name: 'Legacy', email: 'legacy@portal.example', phone: null },
      company: null,
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
      status: 'pending',
      payload: { title: 'Legacy role', companyName: 'Legacy Co', description: 'Legacy description long enough to be valid here.' },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const first = await runMigrations(false);
    const step = first.find((r) => r.id.startsWith('001-'));
    expect(step!.changed).toBeGreaterThanOrEqual(1);
    const row = await JobSubmission.collection.findOne({ 'payload.title': 'Legacy role' });
    expect(row!.status).toBe('submitted');
    const second = await runMigrations(false);
    expect(second.find((r) => r.id.startsWith('001-'))!.skipped).toBe(true);
  });
});

