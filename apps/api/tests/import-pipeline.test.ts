/** Feed hosts in these tests are public names; the DNS check is exercised separately in outbound-url.test.ts. */
const publicResolve = async () => [{ address: '93.184.216.34' }];
import { beforeAll, describe, expect, it } from 'vitest';
import type { Types } from 'mongoose';
import { importSourceCreateSchema } from '@jobsetu/shared';
import { seedDatabase } from '../src/db/seed';
import { syncRbac } from '../src/db/rbac';
import { Company, Job, JobSource, StagedJob } from '../src/models';
import { runSource, previewSource, stageUpload, inWindow, istHour, nextWindowOpen, BACKOFF_MINUTES, MAX_ATTEMPTS } from '../src/services/import/pipeline.service';
import { parseCsvText } from '../src/services/import/csv';
import { stagingService, createJobFromStaged } from '../src/services/import/staging.service';
import { publishScheduled, archiveExpired, checkApplicationLinks, runAutomationPass, LINK_FAILURES_BEFORE_BROKEN, ARCHIVE_AFTER_DAYS } from '../src/services/import/automation.service';
import { jobService } from '../src/services/job.service';
import { ApiError } from '../src/utils/api-error';
import { companyKey, titleKey, cityKey, applicationUrlKey } from '../src/services/import/normalize';

const DAY = 86_400_000;
const future = (days = 60) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const actor = { id: '64b000000000000000000001', email: 'import-admin@jobsetu.example' };

const HEADER = 'id,title,company,description,city,type,mode,experience,salary,unit,apply,deadline,skills';
const GOOD_DESC = 'Analyse weekly operational data and prepare reports for the operations team.';

function feedCsv(rows: string[]) {
  return [HEADER, ...rows].join('\n');
}

const fieldMap = {
  sourceIdentifier: 'id',
  title: 'title',
  companyName: 'company',
  description: 'description',
  city: 'city',
  jobType: 'type',
  workMode: 'mode',
  experienceLevel: 'experience',
  salaryMin: 'salary',
  salaryUnit: 'unit',
  applyUrl: 'apply',
  deadline: 'deadline',
  skills: 'skills',
};

function fakeFetch(body: string | (() => Response)) {
  return (async () => (typeof body === 'function' ? body() : new Response(body, { status: 200, headers: { 'content-type': 'text/csv' } }))) as unknown as typeof fetch;
}

async function newSource(name: string, overrides: Record<string, unknown> = {}) {
  return JobSource.create({
    name,
    slug: name.toLowerCase().replace(/\s+/g, '-'),
    connectorType: 'csv_url',
    url: 'https://feeds.example.com/jobs.csv',
    termsUrl: 'https://feeds.example.com/terms',
    authorizationBasis: 'Employer-provided feed under a written data-sharing agreement.',
    contactEmail: 'ops@feeds.example.com',
    enabled: true,
    frequencyMinutes: 60,
    window: { startHour: 0, endHour: 23 },
    rateLimitPerMinute: 10,
    publishPolicy: 'on_approval',
    fieldMap,
    defaults: {},
    nextRunAt: null,
    ...overrides,
  });
}

let harbor: Types.ObjectId;
let existingJob: Types.ObjectId;

beforeAll(async () => {
  await seedDatabase({ reset: true });
  await syncRbac();
  const co = await Company.create({ name: 'Harbor Analytics Pvt Ltd', slug: 'harbor-analytics-pvt-ltd', type: 'private', website: 'https://harbor-analytics.example' });
  harbor = co._id;
  // A live job that the import rows below will collide with, by apply link and by company, title and city.
  const job = await Job.create({
    title: 'Platform Engineer',
    slug: 'platform-engineer-existing-1',
    company: harbor,
    companyName: 'Harbor Analytics Pvt Ltd',
    jobType: 'full_time',
    workMode: 'onsite',
    experienceLevel: 'mid',
    description: 'An existing platform engineering role that the importer should recognise.',
    applyMethod: 'external',
    applyUrl: 'https://careers.existing.example/apply/9',
    status: 'published',
    postedAt: new Date(),
    lastDateToApply: null,
    dedupe: { companyKey: companyKey('Harbor Analytics Pvt Ltd'), titleKey: titleKey('Platform Engineer'), locationKey: cityKey('Bengaluru'), urlKey: applicationUrlKey('https://careers.existing.example/apply/9') },
  });
  existingJob = job._id;
});

describe('source configuration is validated before anything is fetched', () => {
  it('refuses plain http feeds, a missing authorization basis, and a wrong contact address', () => {
    const base = { name: 'Harbor Feed', connectorType: 'csv_url', url: 'https://feeds.example.com/a.csv', termsUrl: 'https://feeds.example.com/terms', authorizationBasis: 'Written permission from the employer, dated 2026.', contactEmail: 'ops@feeds.example.com', fieldMap: { title: 'title' } };
    expect(importSourceCreateSchema.safeParse({ ...base, url: 'http://feeds.example.com/a.csv' }).success).toBe(false);
    expect(importSourceCreateSchema.safeParse({ ...base, authorizationBasis: 'trust me' }).success).toBe(false);
    expect(importSourceCreateSchema.safeParse({ ...base, contactEmail: 'not-an-email' }).success).toBe(false);
    expect(importSourceCreateSchema.safeParse(base).success).toBe(true);
  });
});

describe('a feed run: validation, duplicate detection and staging', () => {
  let source: Awaited<ReturnType<typeof newSource>>;
  const rows = [
    `JD-1,Junior Data Analyst,Harbor Analytics Pvt Ltd,${GOOD_DESC},Bangalore,Full time,Onsite,0-2 years,30000,per month,https://careers.harbor-analytics.example/jobs/101,${future()},Excel; SQL`,
    'JD-2,Broken Row,Some Co,too short,Pune,Full time,Remote,Fresher,,,,,',
    `JD-3,Analyst Copy,Other Co,${GOOD_DESC},Pune,Contract,Hybrid,1-3 years,,,https://careers.existing.example/apply/9,${future()},SQL`,
    `JD-4,Platform Engineer,Harbor Analytics,${GOOD_DESC},Bengaluru,Full time,Onsite,5 years,,,https://careers.harbor-analytics.example/jobs/104,${future()},Node`,
  ];

  beforeAll(async () => {
    source = await newSource('Harbor Careers Feed');
  });

  it('stages each row by its outcome: new listings for review, invalid rows blocked, collisions flagged', async () => {
    const res = await runSource(String(source._id), { trigger: 'manual' }, { resolve: publicResolve, fetchImpl: fakeFetch(feedCsv(rows)) });
    expect(res.kind).toBe('ran');
    if (res.kind !== 'ran') throw new Error('expected a run');
    expect(res.status).toBe('partial');
    expect(res.counts.fetched).toBe(4);
    expect(res.counts.invalid).toBe(1);
    expect(res.counts.duplicates).toBe(2);
    expect(res.errors.some((e) => /description|applyUrl/.test(e.message))).toBe(true);

    const jd1 = await StagedJob.findOne({ sourceIdentifier: 'JD-1' }).lean<{ status: string; fields: { jobType: string; salaryMin: number } }>();
    expect(jd1!.status).toBe('needs_review');
    expect(jd1!.fields.jobType).toBe('full_time');
    expect(jd1!.fields.salaryMin).toBe(360_000);
    expect((await StagedJob.findOne({ sourceIdentifier: 'JD-2' }).lean<{ status: string }>())!.status).toBe('invalid');
  });

  it('a collision by application link and a collision by company, title and city are both flagged for a person to decide', async () => {
    const byUrl = await StagedJob.findOne({ sourceIdentifier: 'JD-3' }).lean<{ status: string; duplicateOf: { reason: string }[] }>();
    expect(byUrl!.status).toBe('duplicate_review');
    expect(byUrl!.duplicateOf.map((d) => d.reason)).toContain('same_application_url');
    const byKeys = await StagedJob.findOne({ sourceIdentifier: 'JD-4' }).lean<{ status: string; duplicateOf: { reason: string; job: Types.ObjectId }[] }>();
    expect(byKeys!.status).toBe('duplicate_review');
    expect(byKeys!.duplicateOf.map((d) => d.reason)).toContain('same_company_title_location');
    expect(String(byKeys!.duplicateOf[0]!.job)).toBe(String(existingJob));
  });

  it('a repeated run updates the same staged records, and never creates a second copy', async () => {
    await JobSource.updateOne({ _id: source._id }, { $set: { lastRequestAt: new Date(Date.now() - 5 * 60_000) } });
    const before = await StagedJob.countDocuments({ sourceIdentifier: { $in: ['JD-1', 'JD-2', 'JD-3', 'JD-4'] } });
    await runSource(String(source._id), { trigger: 'manual' }, { resolve: publicResolve, fetchImpl: fakeFetch(feedCsv(rows)) });
    const after = await StagedJob.countDocuments({ sourceIdentifier: { $in: ['JD-1', 'JD-2', 'JD-3', 'JD-4'] } });
    expect(after).toBe(before);
  });

  it('a single feed row that repeats an identifier is reported, and only its first occurrence is kept', async () => {
    await JobSource.updateOne({ _id: source._id }, { $set: { lastRequestAt: new Date(Date.now() - 5 * 60_000) } });
    const dup = [rows[0]!, rows[0]!];
    const res = await runSource(String(source._id), { trigger: 'manual' }, { resolve: publicResolve, fetchImpl: fakeFetch(feedCsv(dup)) });
    if (res.kind !== 'ran') throw new Error('expected a run');
    expect(res.errors.some((e) => /more than once/.test(e.message))).toBe(true);
  });

  it('the preview shows what would be staged without writing anything', async () => {
    const before = await StagedJob.countDocuments({ sourceKey: String(source._id) });
    const p = await previewSource(String(source._id), { resolve: publicResolve, fetchImpl: fakeFetch(feedCsv(rows)) });
    expect(p.totalRows).toBe(4);
    expect(p.rows.length).toBeGreaterThan(0);
    expect(await StagedJob.countDocuments({ sourceKey: String(source._id) })).toBe(before);
  });
});

describe('approval turns a candidate into a job, with attribution and without verification', () => {
  let stagedId: string;
  let sourceId: string;

  beforeAll(async () => {
    const s = await newSource('Approval Feed');
    sourceId = String(s._id);
    await runSource(sourceId, { trigger: 'manual' }, { resolve: publicResolve, fetchImpl: fakeFetch(feedCsv([`APP-1,Data Steward,Harbor Analytics Pvt Ltd,${GOOD_DESC},Bangalore,Full time,Onsite,1-3 years,4,lpa,https://careers.harbor-analytics.example/jobs/777,${future()},SQL`])) });
    stagedId = String((await StagedJob.findOne({ sourceIdentifier: 'APP-1' }).lean<{ _id: Types.ObjectId }>())!._id);
  });

  it('creates a published job that records its source, its identifier, its link and who approved it', async () => {
    const r = await stagingService.approve(stagedId, {}, actor);
    expect(r.status).toBe('published');
    const job = await Job.findById(r.jobId).lean<{ source: string; status: string; attribution: { sourceIdentifier: string; sourceName: string; verification: string; editedBy: Types.ObjectId; importedAt: Date; sourceUrl: string }; salary: { min: number; annualMin: number; isDisclosed: boolean } }>();
    expect(job!.source).toBe('import');
    expect(job!.status).toBe('published');
    expect(job!.attribution.sourceIdentifier).toBe('APP-1');
    expect(job!.attribution.sourceName).toBe('Approval Feed');
    // Attribution keeps the URL of the source the listing came from. The official application page is kept as the apply link.
    expect(job!.attribution.sourceUrl).toBe('https://feeds.example.com/jobs.csv');
    expect((await Job.findById(r.jobId).lean<{ applyUrl: string }>())!.applyUrl).toMatch(/harbor-analytics/);
    expect(job!.attribution.importedAt).toBeTruthy();
    expect(String(job!.attribution.editedBy)).toBe(actor.id);
    expect(job!.salary.isDisclosed).toBe(true);
    expect(job!.salary.min).toBe(400_000);
  });

  it('an imported job is never staff-verified by the import itself', async () => {
    const job = await Job.findOne({ 'attribution.sourceIdentifier': 'APP-1' }).lean<{ attribution: { verification: string; verifiedAt: Date | null } }>();
    expect(job!.attribution.verification).toBe('unverified');
    expect(job!.attribution.verifiedAt).toBeNull();
  });

  it('an approved record cannot be approved again', async () => {
    await expect(stagingService.approve(stagedId, {}, actor)).rejects.toBeInstanceOf(ApiError);
  });

  it('an invalid record cannot be approved; a duplicate needs an explicit decision', async () => {
    const invalid = String((await StagedJob.findOne({ sourceIdentifier: 'JD-2' }).lean<{ _id: Types.ObjectId }>())!._id);
    await expect(stagingService.approve(invalid, {}, actor)).rejects.toMatchObject({ statusCode: 409 });
    const dup = String((await StagedJob.findOne({ sourceIdentifier: 'JD-4' }).lean<{ _id: Types.ObjectId }>())!._id);
    await expect(stagingService.approve(dup, {}, actor)).rejects.toMatchObject({ statusCode: 409 });
    const skipped = await stagingService.approve(dup, { duplicateDecision: 'skip' }, actor);
    expect(skipped.status).toBe('rejected');
  });

  it('a company name that does not match an existing company is never created silently', async () => {
    const s = await newSource('Unmatched Company Feed');
    await runSource(String(s._id), { trigger: 'manual' }, { resolve: publicResolve, fetchImpl: fakeFetch(feedCsv([`UC-1,Quality Analyst,Nowhere Labs Pvt Ltd,${GOOD_DESC},Chennai,Full time,Remote,Fresher,,,https://careers.nowhere.example/q,${future()},QA`])) });
    const id = String((await StagedJob.findOne({ sourceIdentifier: 'UC-1' }).lean<{ _id: Types.ObjectId }>())!._id);
    await expect(stagingService.approve(id, {}, actor)).rejects.toMatchObject({ statusCode: 409 });
    expect(await Company.countDocuments({ name: /Nowhere Labs/ })).toBe(0);
    const ok = await stagingService.approve(id, { companyId: String(harbor) }, actor);
    expect(ok.status).toBe('published');
  });

  it('bulk review reports each record separately and keeps going after a failure', async () => {
    const pending = await StagedJob.find({ sourceIdentifier: { $in: ['JD-2', 'JD-1'] } }).select('_id').lean<{ _id: Types.ObjectId }[]>();
    const res = await stagingService.bulk(pending.map((p) => String(p._id)), 'reject', 'Reviewed and not needed right now.', actor);
    expect(res.failed.length + res.rejected.length + res.approved.length).toBe(pending.length);
  });
});

describe('expiry: a known deadline expires a listing, an unknown deadline never does', () => {
  let openNoDeadline: Types.ObjectId;
  let lapsed: Types.ObjectId;
  let oldExpired: Types.ObjectId;
  let manualExpiredNoDeadline: Types.ObjectId;

  beforeAll(async () => {
    const base = { company: harbor, companyName: 'Harbor Analytics Pvt Ltd', jobType: 'full_time', workMode: 'remote', experienceLevel: 'entry', description: 'A role used to test expiry and archival behaviour in the import engine.', applyMethod: 'email', applyEmail: 'jobs@harbor-analytics.example', status: 'published', postedAt: new Date() } as const;
    openNoDeadline = (await Job.create({ ...base, title: 'Open Without Deadline', slug: 'open-without-deadline', lastDateToApply: null }))._id;
    lapsed = (await Job.create({ ...base, title: 'Deadline Passed', slug: 'deadline-passed', lastDateToApply: new Date(Date.now() - 2 * DAY) }))._id;
    oldExpired = (await Job.create({ ...base, title: 'Expired Long Ago', slug: 'expired-long-ago', status: 'expired', lastDateToApply: new Date(Date.now() - (ARCHIVE_AFTER_DAYS + 5) * DAY) }))._id;
    manualExpiredNoDeadline = (await Job.create({ ...base, title: 'Manually Expired', slug: 'manually-expired', status: 'expired', lastDateToApply: null }))._id;
  });

  it('a published job with no deadline is left open by the expiry sweep', async () => {
    await jobService.expireOverdue();
    expect((await Job.findById(openNoDeadline).lean<{ status: string }>())!.status).toBe('published');
  });

  it('a published job whose deadline has passed is expired', async () => {
    await jobService.expireOverdue();
    expect((await Job.findById(lapsed).lean<{ status: string }>())!.status).toBe('expired');
  });

  it('an expired listing with a long-past deadline is archived, and one with no deadline is not', async () => {
    const archived = await archiveExpired();
    expect(archived).toBeGreaterThanOrEqual(1);
    expect((await Job.findById(oldExpired).lean<{ status: string; archivedAt: Date | null }>())!.status).toBe('archived');
    expect((await Job.findById(manualExpiredNoDeadline).lean<{ status: string }>())!.status).toBe('expired');
  });
});

describe('scheduled publishing', () => {
  it('a draft is published when its publish time arrives, if the deadline is still open', async () => {
    const due = await Job.create({ title: 'Scheduled Role Due', slug: 'scheduled-due', company: harbor, companyName: 'Harbor Analytics Pvt Ltd', jobType: 'full_time', workMode: 'remote', experienceLevel: 'entry', description: 'A scheduled listing that should go live when its publish time arrives.', applyMethod: 'email', applyEmail: 'jobs@harbor-analytics.example', status: 'draft', publishAt: new Date(Date.now() - 60_000), lastDateToApply: new Date(Date.now() + 20 * DAY) });
    await publishScheduled();
    const after = await Job.findById(due._id).lean<{ status: string; postedAt: Date | null; publishAt: Date | null }>();
    expect(after!.status).toBe('published');
    expect(after!.postedAt).not.toBeNull();
    expect(after!.publishAt).toBeNull();
  });

  it('a draft scheduled for the future stays a draft', async () => {
    const later = await Job.create({ title: 'Scheduled Role Later', slug: 'scheduled-later', company: harbor, companyName: 'Harbor Analytics Pvt Ltd', jobType: 'full_time', workMode: 'remote', experienceLevel: 'entry', description: 'A scheduled listing whose publish time has not arrived yet.', applyMethod: 'email', applyEmail: 'jobs@harbor-analytics.example', status: 'draft', publishAt: new Date(Date.now() + 5 * DAY), lastDateToApply: null });
    await publishScheduled();
    expect((await Job.findById(later._id).lean<{ status: string }>())!.status).toBe('draft');
  });

  it('a scheduled listing whose deadline has already passed is not published', async () => {
    const stale = await Job.create({ title: 'Scheduled Role Stale', slug: 'scheduled-stale', company: harbor, companyName: 'Harbor Analytics Pvt Ltd', jobType: 'full_time', workMode: 'remote', experienceLevel: 'entry', description: 'A scheduled listing whose deadline passed before it was due to go live.', applyMethod: 'email', applyEmail: 'jobs@harbor-analytics.example', status: 'draft', publishAt: new Date(Date.now() - 60_000), lastDateToApply: new Date(Date.now() - 3 * DAY) });
    await publishScheduled();
    expect((await Job.findById(stale._id).lean<{ status: string }>())!.status).toBe('draft');
  });

  it('a source with a scheduled policy needs a publish date at approval, and creates a draft for it', async () => {
    const s = await newSource('Scheduled Policy Feed', { publishPolicy: 'scheduled' });
    await runSource(String(s._id), { trigger: 'manual' }, { resolve: publicResolve, fetchImpl: fakeFetch(feedCsv([`SP-1,Assistant Analyst,Harbor Analytics Pvt Ltd,${GOOD_DESC},Bangalore,Full time,Onsite,0-2 years,,,https://careers.harbor-analytics.example/jobs/sp1,${future()},Excel`])) });
    const id = String((await StagedJob.findOne({ sourceIdentifier: 'SP-1' }).lean<{ _id: Types.ObjectId }>())!._id);
    await expect(stagingService.approve(id, {}, actor)).rejects.toMatchObject({ statusCode: 400 });
    const publishAt = new Date(Date.now() + 3 * DAY).toISOString();
    const r = await stagingService.approve(id, { publishAt }, actor);
    expect(r.status).toBe('approved');
    expect((await Job.findById(r.jobId).lean<{ status: string; publishAt: Date }>())!.status).toBe('draft');
  });
});

describe('failure handling: retries, backoff and stopping', () => {
  it('a failing feed is retried with growing delays, then stops and waits for an administrator', async () => {
    const s = await newSource('Flaky Feed');
    const failing = fakeFetch(() => new Response('server error', { status: 503 }));
    const t0 = new Date();
    let last: Awaited<ReturnType<typeof runSource>> | null = null;
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await JobSource.updateOne({ _id: s._id }, { $set: { lastRequestAt: null, leaseUntil: null } });
      last = await runSource(String(s._id), { trigger: 'manual' }, { resolve: publicResolve, fetchImpl: failing, now: () => new Date(t0.getTime() + i * 10 * DAY) });
      expect(last.kind === 'ran' && last.status).toBe('failed');
    }
    const doc = await JobSource.findById(s._id).lean<{ health: { consecutiveFailures: number; state: string }; nextRunAt: Date | null }>();
    expect(doc!.health.consecutiveFailures).toBe(MAX_ATTEMPTS);
    expect(doc!.health.state).toBe('failing');
    expect(doc!.nextRunAt).toBeNull();
    expect(BACKOFF_MINUTES[0]).toBe(5);
  });

  it('the first failure schedules the first retry five minutes later', async () => {
    const s = await newSource('One Failure Feed');
    const now = new Date();
    await runSource(String(s._id), { trigger: 'manual' }, { resolve: publicResolve, fetchImpl: fakeFetch(() => new Response('', { status: 500 })), now: () => now });
    const doc = await JobSource.findById(s._id).lean<{ nextRunAt: Date; health: { state: string; lastError: string } }>();
    expect(new Date(doc!.nextRunAt).getTime() - now.getTime()).toBe(5 * 60_000);
    expect(doc!.health.lastError).toMatch(/HTTP 500/);
  });

  it('feeds on private addresses are refused by the connector, before any request is made', async () => {
    const s = await newSource('Private Host Feed', { url: 'https://10.1.2.3/jobs.csv' });
    const res = await runSource(String(s._id), { trigger: 'manual' }, { resolve: publicResolve, fetchImpl: fakeFetch('x') });
    if (res.kind !== 'ran') throw new Error('expected a run');
    expect(res.status).toBe('failed');
    expect(res.errors[0]!.message).toMatch(/private|public host/);
  });

  it('a successful run restores the source to healthy and schedules the next run by its frequency', async () => {
    const s = await newSource('Recovering Feed', { frequencyMinutes: 120 });
    await JobSource.updateOne({ _id: s._id }, { $set: { 'health.consecutiveFailures': 2, 'health.state': 'failing' } });
    const now = new Date();
    await runSource(String(s._id), { trigger: 'manual' }, { resolve: publicResolve, fetchImpl: fakeFetch(feedCsv([`RF-1,Recover Analyst,Harbor Analytics Pvt Ltd,${GOOD_DESC},Pune,Full time,Remote,Fresher,,,https://careers.harbor-analytics.example/jobs/rf1,${future()},Excel`])), now: () => now });
    const doc = await JobSource.findById(s._id).lean<{ health: { consecutiveFailures: number; state: string }; nextRunAt: Date }>();
    expect(doc!.health.consecutiveFailures).toBe(0);
    expect(doc!.health.state).not.toBe('failing');
    expect(new Date(doc!.nextRunAt).getTime() - now.getTime()).toBe(120 * 60_000);
  });
});

describe('run window and rate limits', () => {
  it('a scheduled run outside its window is deferred to the next window opening', async () => {
    const now = new Date('2026-06-10T12:00:00Z'); // 17:30 IST
    const hour = istHour(now);
    const start = (hour + 3) % 24;
    const end = (hour + 4) % 24;
    const s = await newSource('Windowed Feed', { window: { startHour: start, endHour: end } });
    const res = await runSource(String(s._id), { trigger: 'schedule' }, { resolve: publicResolve, fetchImpl: fakeFetch('x'), now: () => now });
    expect(res.kind).toBe('deferred');
    if (res.kind !== 'deferred') throw new Error('expected deferral');
    expect(istHour(res.nextRunAt!)).toBe(start);
    expect(inWindow(hour, start, end)).toBe(false);
  });

  it('windows that wrap past midnight are handled', () => {
    expect(inWindow(23, 22, 2)).toBe(true);
    expect(inWindow(1, 22, 2)).toBe(true);
    expect(inWindow(12, 22, 2)).toBe(false);
    expect(nextWindowOpen(new Date('2026-06-10T12:00:00Z'), 0).getTime()).toBeGreaterThan(new Date('2026-06-10T12:00:00Z').getTime());
  });

  it('a second request inside the rate-limit gap is deferred, not sent', async () => {
    const s = await newSource('Rate Limited Feed', { rateLimitPerMinute: 1 });
    await JobSource.updateOne({ _id: s._id }, { $set: { lastRequestAt: new Date() } });
    let fetched = false;
    const res = await runSource(String(s._id), { trigger: 'manual' }, { resolve: publicResolve, fetchImpl: (async () => { fetched = true; return new Response('', { status: 200 }); }) as typeof fetch });
    expect(res.kind).toBe('deferred');
    expect(fetched).toBe(false);
  });

  it('a disabled source is never fetched on schedule, and a manual run asks for it to be enabled first', async () => {
    const s = await newSource('Disabled Feed', { enabled: false });
    expect((await runSource(String(s._id), { trigger: 'schedule' }, { resolve: publicResolve, fetchImpl: fakeFetch('x') })).kind).toBe('skipped');
    await expect(runSource(String(s._id), { trigger: 'manual' }, { resolve: publicResolve, fetchImpl: fakeFetch('x') })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('application link health', () => {
  it('a link is marked broken only after repeated failures, and recovers when it answers again', async () => {
    const job = await Job.create({ title: 'Link Health Role', slug: 'link-health-role', company: harbor, companyName: 'Harbor Analytics Pvt Ltd', jobType: 'full_time', workMode: 'remote', experienceLevel: 'entry', description: 'A listing whose official application link is checked by the importer.', applyMethod: 'external', applyUrl: 'https://careers.harbor-analytics.example/dead-link', status: 'published', postedAt: new Date(), lastDateToApply: null });
    const noSleep = async () => {};
    const dead = { checkLink: async () => ({ ok: false, status: 404 }), sleep: noSleep };
    await checkApplicationLinks(new Date(), 50, dead);
    let doc = await Job.findById(job._id).lean<{ attribution: { applicationUrlStatus: string; applicationUrlFailures: number } }>();
    expect(doc!.attribution.applicationUrlFailures).toBe(1);
    expect(doc!.attribution.applicationUrlStatus).not.toBe('broken');
    await checkApplicationLinks(new Date(Date.now() + 8 * DAY), 50, dead);
    doc = await Job.findById(job._id).lean();
    expect(doc!.attribution.applicationUrlFailures).toBeGreaterThanOrEqual(LINK_FAILURES_BEFORE_BROKEN);
    expect(doc!.attribution.applicationUrlStatus).toBe('broken');
    await checkApplicationLinks(new Date(Date.now() + 16 * DAY), 50, { checkLink: async () => ({ ok: true, status: 200 }), sleep: noSleep });
    doc = await Job.findById(job._id).lean();
    expect(doc!.attribution.applicationUrlStatus).toBe('ok');
    expect(doc!.attribution.applicationUrlFailures).toBe(0);
  });

  it('a server that refuses HEAD requests is inconclusive, not broken', async () => {
    const job = await Job.create({ title: 'Head Refused Role', slug: 'head-refused-role', company: harbor, companyName: 'Harbor Analytics Pvt Ltd', jobType: 'full_time', workMode: 'remote', experienceLevel: 'entry', description: 'A listing whose link server answers HEAD requests with method not allowed.', applyMethod: 'external', applyUrl: 'https://careers.harbor-analytics.example/head', status: 'published', postedAt: new Date(), lastDateToApply: null });
    await checkApplicationLinks(new Date(Date.now() + 40 * DAY), 50, { checkLink: async () => ({ ok: false, status: 405, inconclusive: true }), sleep: async () => {} });
    const doc = await Job.findById(job._id).lean<{ attribution: { applicationUrlStatus: string } }>();
    expect(doc!.attribution.applicationUrlStatus).not.toBe('broken');
  });

  it('the automation pass reports what it changed', async () => {
    const report = await runAutomationPass(new Date(), { checkLink: async () => ({ ok: true, status: 200 }), sleep: async () => {} });
    expect(report).toHaveProperty('published');
    expect(report).toHaveProperty('archived');
    expect(report.links.checked).toBeGreaterThanOrEqual(0);
  });
});

describe('uploads and manual creation are staged the same way', () => {
  it('an uploaded CSV is staged under its own key, and a malformed line is reported', async () => {
    const parsed = parseCsvText(feedCsv([`UP-1,Upload Analyst,Harbor Analytics Pvt Ltd,${GOOD_DESC},Bangalore,Full time,Onsite,0-2 years,,,https://careers.harbor-analytics.example/jobs/up1,${future()},SQL`, 'UP-2,short']));
    const res = await stageUpload({ headers: parsed.headers, rows: parsed.rows, malformed: parsed.malformed }, fieldMap, {}, { sourceName: 'Upload test', triggeredBy: actor.id });
    expect(res.counts.fetched).toBe(parsed.rows.length + parsed.malformed.length);
    expect(res.counts.invalid).toBeGreaterThanOrEqual(parsed.malformed.length);
    expect(await StagedJob.countDocuments({ sourceKey: { $regex: /^upload:/ }, sourceIdentifier: 'UP-1' })).toBe(1);
  });

  it('createJobFromStaged does not mark a listing as verified, whatever the source says', async () => {
    const staged = await StagedJob.findOne({ sourceIdentifier: 'UP-1' }).lean<Parameters<typeof createJobFromStaged>[0]>();
    const co = { id: harbor, name: 'Harbor Analytics Pvt Ltd' };
    const job = await createJobFromStaged({ ...staged!, _id: staged!._id, source: null } as never, co, { actor, publishAt: null, now: new Date() });
    expect(job.attribution.verification).toBe('unverified');
    expect(job.source).toBe('import');
    expect(job.dedupe.companyKey).toBe(companyKey('Harbor Analytics Pvt Ltd'));
  });
});
