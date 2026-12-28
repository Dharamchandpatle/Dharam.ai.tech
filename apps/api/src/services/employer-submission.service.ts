import type { CompanyPermission, EmployerSubmissionInput, JobStatus } from '@jobsetu/shared';
import { Types } from 'mongoose';
import { Admin, AuditLog, Company, Employer, Job, JobEvent, JobSubmission, type IJobSubmission } from '../models';
import { jobDeadlinePassed, startOfTodayIST } from '../repositories/job.repository';
import type { CompanyContext } from '../middleware/company-access';
import { ApiError } from '../utils/api-error';
import { buildPagination, skipFor } from '../utils/pagination';
import { escapeRegex } from '../utils/strings';
import { recordAudit } from './audit.service';

const DAY_MS = 86_400_000;
type Actor = { kind: 'Employer'; id: string; email: string };
type Ctx = { ip?: string | null; userAgent?: string | null; requestId?: string | null };

/** A submission can be edited while it is with the employer. Once submitted it is with the reviewer and is locked. */
const EDITABLE: readonly string[] = ['draft', 'changes_requested'];

/** Maps the employer form onto the stored submission payload. Only keys the form sent are touched. */
function payloadFrom(input: Partial<EmployerSubmissionInput>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const map: Record<string, string> = {
    title: 'title',
    description: 'description',
    jobType: 'jobType',
    workMode: 'workMode',
    experienceLevel: 'experienceLevel',
    sector: 'sector',
    categoryId: 'category',
    locationIds: 'locations',
    skillIds: 'skills',
    preferredSkillIds: 'preferredSkills',
    educationLevels: 'educationLevels',
    batches: 'batches',
    experience: 'experience',
    salary: 'salary',
    openings: 'openings',
    applyUrl: 'applyUrl',
    applyEmail: 'applyEmail',
    lastDateToApply: 'lastDateToApply',
    eligibilityNotes: 'eligibilityNotes',
    selectionProcess: 'selectionProcess',
  };
  for (const [from, to] of Object.entries(map)) {
    if (input[from as keyof EmployerSubmissionInput] !== undefined) {
      let value: unknown = input[from as keyof EmployerSubmissionInput];
      if (to === 'lastDateToApply') value = value ? new Date(value as string) : null;
      out[to] = value;
    }
  }
  return out;
}

/** The stored submission payload, as read for validation. Fields are optional because drafts are partial. */
type PayloadLike = Record<string, unknown> & { title?: string; description?: string; jobType?: string; workMode?: string; experienceLevel?: string; category?: unknown; locations?: unknown[]; skills?: unknown[]; applyUrl?: string | null; applyEmail?: string | null; lastDateToApply?: Date | string | null; salary?: { isDisclosed?: boolean; min?: number | null } | null; experience?: { min?: number | null } | null };

/** Every problem with a draft, so the employer can fix them all in one pass. Empty list means ready to submit. */
export function submissionProblems(p: PayloadLike, companyName: string): string[] {
  const problems: string[] = [];
  if (!p.title || String(p.title).trim().length < 3) problems.push('Add a job title of at least 3 characters.');
  if (!p.description || String(p.description).trim().length < 50) problems.push('Write a description of at least 50 characters.');
  if (!p.jobType) problems.push('Choose an employment type.');
  if (!p.workMode) problems.push('Choose a work mode.');
  if (!p.experienceLevel) problems.push('Choose an experience level.');
  if (!p.category) problems.push('Choose a category.');
  if (!p.locations?.length) problems.push('Add at least one location.');
  if (!p.skills?.length) problems.push('Add at least one required skill.');
  if (!p.applyUrl && !p.applyEmail) problems.push('Add the official application URL, or an application email address.');
  if (!p.lastDateToApply) problems.push('Set the application deadline.');
  else if (new Date(p.lastDateToApply) < startOfTodayIST()) problems.push('The application deadline must be today or later.');
  if (p.salary?.isDisclosed && p.salary.min == null) problems.push('Enter the minimum salary, or mark the salary as not disclosed.');
  if (!p.experience || p.experience.min == null) problems.push('Set the minimum experience in years.');
  if (!companyName) problems.push('The company name is missing.');
  return problems;
}

interface SubRow {
  _id: Types.ObjectId;
  status: IJobSubmission['status'];
  company: Types.ObjectId | null;
  submittedBy: { kind: string; id: Types.ObjectId | null };
  payload: PayloadLike;
  reviewNotes?: string | null;
  reviewedAt?: Date | null;
  reviewedBy?: Types.ObjectId | null;
  previousSubmission?: Types.ObjectId | null;
  job?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const toDto = (s: SubRow) => ({
  id: String(s._id),
  status: s.status === 'pending' ? 'submitted' : s.status,
  title: s.payload.title ?? '',
  jobType: s.payload.jobType ?? null,
  workMode: s.payload.workMode ?? null,
  experienceLevel: s.payload.experienceLevel ?? null,
  categoryId: s.payload.category ? String(s.payload.category) : null,
  locationIds: (s.payload.locations ?? []).map(String),
  skillIds: (s.payload.skills ?? []).map(String),
  deadline: s.payload.lastDateToApply ? new Date(s.payload.lastDateToApply).toISOString() : null,
  applyUrl: s.payload.applyUrl ?? null,
  applyEmail: s.payload.applyEmail ?? null,
  reviewNotes: s.reviewNotes ?? null,
  reviewedAt: s.reviewedAt?.toISOString() ?? null,
  previousSubmissionId: s.previousSubmission ? String(s.previousSubmission) : null,
  jobId: s.job ? String(s.job) : null,
  createdById: s.submittedBy.id ? String(s.submittedBy.id) : null,
  createdAt: new Date(s.createdAt).toISOString(),
  updatedAt: new Date(s.updatedAt).toISOString(),
});

async function withListings(rows: SubRow[], companyId: string) {
  const ids = rows.flatMap((row) => row.job ? [row.job] : []);
  const jobs = ids.length ? await Job.find({ _id: { $in: ids }, company: companyId }).select('status slug').lean() : [];
  const byId = new Map(jobs.map((job) => [String(job._id), { status: job.status, slug: job.slug }]));
  return rows.map((row) => ({ ...toDto(row), listing: row.job ? byId.get(String(row.job)) ?? null : null }));
}

/** Hiring managers see and edit only their own drafts. Anything else in the company is answered as not found. */
function visibleTo(ctx: CompanyContext, s: SubRow): boolean {
  if (ctx.role !== 'hiring_manager') return true;
  return String(s.submittedBy.id) === ctx.employerId;
}

async function loadScoped(ctx: CompanyContext, id: string): Promise<SubRow> {
  const s = await JobSubmission.findOne({ _id: id, company: ctx.companyId }).lean<SubRow>();
  if (!s || !visibleTo(ctx, s)) throw ApiError.notFound('Submission');
  return s;
}

export const employerSubmissionService = {
  async list(ctx: CompanyContext, query: { page: number; limit: number; status?: string; q?: string }) {
    const filter: Record<string, unknown> = { company: ctx.companyId };
    if (ctx.role === 'hiring_manager') filter['submittedBy.id'] = ctx.employerId;
    if (query.status) filter.status = query.status === 'submitted' ? { $in: ['submitted', 'pending'] } : query.status;
    if (query.q) filter['payload.title'] = new RegExp(escapeRegex(query.q), 'i');
    const [rows, total] = await Promise.all([
      JobSubmission.find(filter).sort({ updatedAt: -1, _id: -1 }).skip(skipFor(query.page, query.limit)).limit(query.limit).lean<SubRow[]>(),
      JobSubmission.countDocuments(filter),
    ]);
    return { items: await withListings(rows, ctx.companyId), pagination: buildPagination(query.page, query.limit, total) };
  },

  async get(ctx: CompanyContext, id: string) {
    const row = await loadScoped(ctx, id);
    const [summary] = await withListings([row], ctx.companyId);
    const payload = row.payload;
    const reviewerId = row.reviewedBy;
    const reviewer = reviewerId ? await Admin.findById(reviewerId).setOptions({ withDeleted: true }).select('name').lean() : null;
    return {
      ...summary, reviewer: reviewerId ? reviewer?.name ?? 'Staff reviewer' : null,
      description: payload.description ?? '', sector: payload.sector ?? 'private',
      preferredSkillIds: Array.isArray(payload.preferredSkills) ? payload.preferredSkills.map(String) : [],
      educationLevels: payload.educationLevels ?? [], batches: payload.batches ?? [], experience: payload.experience ?? null,
      salary: payload.salary ?? null, openings: payload.openings ?? null, eligibilityNotes: payload.eligibilityNotes ?? null,
      selectionProcess: payload.selectionProcess ?? [],
    };
  },

  async create(ctx: CompanyContext, input: Partial<EmployerSubmissionInput>, actor: Actor, context: Ctx) {
    const company = await Company.findById(ctx.companyId).select('name').lean<{ name: string }>();
    if (!company) throw ApiError.notFound('Company');
    const employer = await Employer.findById(actor.id).select('name email phone').lean<{ name: string; email: string; phone?: string | null }>();
    const doc = await JobSubmission.create({
      submittedBy: { kind: 'Employer', id: actor.id },
      contact: { name: employer?.name ?? actor.email, email: actor.email, phone: employer?.phone ?? null },
      company: ctx.companyId,
      status: 'draft',
      payload: { companyName: company.name, sector: 'private', ...payloadFrom(input) },
    });
    await recordAudit({ actor: { kind: 'Employer', id: actor.id, email: actor.email }, action: 'submission.create', resource: { type: 'JobSubmission', id: doc._id }, changes: { after: { status: 'draft', title: input.title ?? null } }, metadata: { companyId: ctx.companyId }, context });
    return toDto(doc.toObject() as unknown as SubRow);
  },

  /** Saves edits to a draft, or to a submission the reviewer sent back. Anything else is locked. */
  async update(ctx: CompanyContext, id: string, input: Partial<EmployerSubmissionInput>, actor: Actor, context: Ctx) {
    const s = await loadScoped(ctx, id);
    if (!EDITABLE.includes(s.status)) throw ApiError.conflict('This submission is with the reviewer and cannot be edited right now.');
    const patch = payloadFrom(input);
    const doc = await JobSubmission.findOneAndUpdate(
      { _id: id, company: ctx.companyId, status: s.status, updatedAt: s.updatedAt },
      { $set: Object.fromEntries(Object.entries(patch).map(([name, value]) => ['payload.' + name, value])) },
      { returnDocument: 'after', runValidators: true },
    );
    if (!doc) throw ApiError.conflict('The submission changed while you were editing it. Reload before saving.');
    await recordAudit({ actor: { kind: 'Employer', id: actor.id, email: actor.email }, action: 'submission.update', resource: { type: 'JobSubmission', id }, changes: { after: { fields: Object.keys(patch) } }, metadata: { companyId: ctx.companyId }, context });
    return toDto(doc.toObject() as unknown as SubRow);
  },

  /** Sends the draft to review. Every required field must be present; the reply lists what is missing. */
  async submit(ctx: CompanyContext, id: string, actor: Actor, context: Ctx) {
    const s = await loadScoped(ctx, id);
    if (!EDITABLE.includes(s.status)) throw ApiError.conflict('Only a draft or a submission with requested changes can be sent for review.');
    const company = await Company.findById(ctx.companyId).select('name').lean<{ name: string }>();
    const problems = submissionProblems(s.payload, company?.name ?? '');
    if (problems.length) throw new ApiError(422, 'VALIDATION_ERROR', 'This listing is not ready for review yet.', problems.map((message) => ({ path: 'listing', message })));
    const submitted = await JobSubmission.updateOne({ _id: id, company: ctx.companyId, status: s.status, updatedAt: s.updatedAt }, {
      $set: { status: 'submitted', submittedAt: new Date(), reviewNotes: null, reviewedBy: null, reviewedAt: null },
    });
    if (!submitted.matchedCount) throw ApiError.conflict('The submission changed. Reload before sending it for review.');
    await recordAudit({ actor: { kind: 'Employer', id: actor.id, email: actor.email }, action: 'submission.submit', resource: { type: 'JobSubmission', id }, changes: { before: { status: s.status }, after: { status: 'submitted' } }, metadata: { companyId: ctx.companyId }, context });
    return this.get(ctx, id);
  },

  /** A copy of any submission as a new draft. The way to change a live listing: copy, edit the copy, submit it for review. */
  async duplicate(ctx: CompanyContext, id: string, actor: Actor, context: Ctx) {
    const s = await loadScoped(ctx, id);
    const source = await JobSubmission.findById(id).select('contact').lean<{ contact: { name: string; email: string; phone: string | null } }>();
    const title = s.payload.title ?? '';
    const copyPayload = { ...s.payload, title: title && s.status !== 'rejected' ? `Copy of ${title}`.slice(0, 150) : title };
    const doc = await new JobSubmission({
      submittedBy: { kind: 'Employer', id: actor.id },
      contact: source!.contact,
      company: ctx.companyId,
      status: 'draft',
      previousSubmission: id,
      previousPayload: s.payload,
      payload: copyPayload,
    }).save();
    await recordAudit({ actor: { kind: 'Employer', id: actor.id, email: actor.email }, action: 'submission.duplicate', resource: { type: 'JobSubmission', id: doc._id }, changes: { after: { copiedFrom: id } }, metadata: { companyId: ctx.companyId }, context });
    return toDto(doc.toObject() as unknown as SubRow);
  },

  /**
   * Pause, resume or close a listing that went live through review. Pausing and closing never need a new review.
   * Resuming needs the deadline to still be in the future. A listing's content cannot be edited in place.
   */
  async listingAction(ctx: CompanyContext, submissionId: string, action: 'pause' | 'resume' | 'close', actor: Actor, context: Ctx) {
    const s = await loadScoped(ctx, submissionId);
    if (!s.job) throw ApiError.conflict('This submission has no live listing.');
    const job = await Job.findOne({ _id: s.job, company: ctx.companyId }).select('status lastDateToApply deadlineHasTime updatedAt')
      .lean<{ _id: Types.ObjectId; status: JobStatus; lastDateToApply: Date | null; deadlineHasTime?: boolean; updatedAt: Date }>();
    if (!job) throw ApiError.notFound('Listing');
    const permission: CompanyPermission = action === 'close' ? 'jobs:close' : 'jobs:pause';
    if (!ctx.permissions.includes(permission)) throw ApiError.forbidden('Your role in this company cannot change listings.');

    const rules: Record<typeof action, { from: string[]; to: string }> = {
      pause: { from: ['published'], to: 'draft' },
      resume: { from: ['draft'], to: 'published' },
      close: { from: ['published', 'draft', 'expired'], to: 'closed' },
    };
    const rule = rules[action];
    if (!rule.from.includes(job.status)) throw ApiError.conflict(`A listing that is ${job.status} cannot be ${action === 'pause' ? 'paused' : action === 'resume' ? 'resumed' : 'closed'}.`);
    if (action === 'resume' && jobDeadlinePassed(job.lastDateToApply, job.deadlineHasTime)) {
      throw ApiError.conflict('The application deadline has passed. Duplicate the listing and submit a new deadline for review.');
    }
    const changed = await Job.updateOne({ _id: job._id, status: job.status, updatedAt: job.updatedAt }, { $set: { status: rule.to } });
    if (!changed.matchedCount) throw ApiError.conflict('The listing changed. Reload before trying again.');
    await recordAudit({ actor: { kind: 'Employer', id: actor.id, email: actor.email }, action: `listing.${action}`, resource: { type: 'Job', id: job._id }, changes: { before: { status: job.status }, after: { status: rule.to } }, metadata: { companyId: ctx.companyId, submissionId }, context });
    return { jobId: String(job._id), status: rule.to };
  },

  /** Counts for one company only. Every number is an aggregation over this company's submissions, jobs and events. */
  async dashboard(ctx: CompanyContext, days: number) {
    const since = new Date(Date.now() - days * DAY_MS);
    // Aggregation pipelines do not cast strings to ObjectIds the way find() does, so ids are converted explicitly.
    const companyId = new Types.ObjectId(ctx.companyId);
    const memberId = new Types.ObjectId(ctx.employerId);
    const companyJobs = await Job.find({ company: ctx.companyId }).select('_id').lean<{ _id: Types.ObjectId }[]>();
    const jobIds = companyJobs.map((j) => j._id);
    const [submissionRows, jobRows, views, clicks, topJobs] = await Promise.all([
      JobSubmission.aggregate<{ _id: string; n: number }>([{ $match: { company: companyId, ...(ctx.role === 'hiring_manager' ? { 'submittedBy.id': memberId } : {}) } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      Job.aggregate<{ _id: string; n: number }>([{ $match: { company: companyId } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      JobEvent.countDocuments({ job: { $in: jobIds }, type: 'view', at: { $gte: since } }),
      JobEvent.countDocuments({ job: { $in: jobIds }, type: 'apply_click', at: { $gte: since } }),
      Job.find({ company: ctx.companyId }).sort({ 'stats.views': -1 }).limit(5).select('title slug status stats').lean<{ title: string; slug: string; status: string; stats: { views: number; applyClicks: number } }[]>(),
    ]);
    const sub = Object.fromEntries(submissionRows.map((r) => [r._id, r.n]));
    const job = Object.fromEntries(jobRows.map((r) => [r._id, r.n]));
    return {
      days,
      submissions: {
        draft: sub.draft ?? 0,
        submitted: (sub.submitted ?? 0) + (sub.pending ?? 0),
        underReview: sub.under_review ?? 0,
        changesRequested: sub.changes_requested ?? 0,
        approved: sub.approved ?? 0,
        published: sub.published ?? 0,
        rejected: sub.rejected ?? 0,
        expired: sub.expired ?? 0,
      },
      pendingApprovals: (sub.submitted ?? 0) + (sub.pending ?? 0) + (sub.under_review ?? 0),
      listings: { published: job.published ?? 0, paused: job.draft ?? 0, expired: job.expired ?? 0, closed: job.closed ?? 0 },
      engagement: {
        views,
        applyClicks: clicks,
        note: 'Views are counted per visit event. Apply clicks count people who left for your application link. They do not show that an application was submitted.',
      },
      topListings: topJobs.map((j) => ({ title: j.title, slug: j.slug, status: j.status, views: j.stats.views, applyClicks: j.stats.applyClicks })),
    };
  },

  /** Activity recorded for one submission: who created, edited, submitted, or changed the listing. */
  async activity(ctx: CompanyContext, submissionId: string) {
    await loadScoped(ctx, submissionId);
    const rows = await AuditLog.find({ 'resource.type': 'JobSubmission', 'resource.id': submissionId }).sort({ createdAt: -1 }).limit(50)
      .select('action actor.kind createdAt changes.after.reviewNotes')
      .lean<{ action: string; actor: { kind: string }; changes?: { after?: { reviewNotes?: string | null } }; createdAt: Date }[]>();
    return rows.map((r) => ({ action: r.action, actor: r.actor.kind === 'Admin' ? 'Staff reviewer' : r.actor.kind,
      note: r.changes?.after?.reviewNotes ?? null, createdAt: new Date(r.createdAt).toISOString() }));
  },
};
