import type {
  AdminReportTriageInput,
  AdminReportListQuery,
  AdminSubmissionDecisionInput,
  AdminSubmissionListQuery,
} from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { Permission, Role, Admin, Article, AuditLog, Category, CompanyMember, Notification, Company, Employer, Job, JobSubmission, Location, Report, Skill, type IJobSubmission } from '../models';
import { startOfTodayIST } from '../repositories/job.repository';
import { logger } from '../config/logger';
import { ApiError } from '../utils/api-error';
import { buildPagination, skipFor } from '../utils/pagination';
import { escapeRegex, newJobSlug } from '../utils/strings';
import { recordAudit } from './audit.service';
import { searchTextFor, type RequestContextLite, type StaffActor } from './admin-jobs.service';
import { enqueue } from './notifications/delivery.service';
import { mailTemplates } from './mail/templates';

/** Tells the employer who submitted a listing what happened to it. Job-seeker and guest submissions are not emailed here. */
export async function notifySubmitter(sub: { _id: Types.ObjectId; submittedBy: { kind: string; id?: Types.ObjectId | null }; payload: { title: string } }, event: 'published' | 'rejected' | 'changes_requested', note: string | null, revision: string) {
  if (sub.submittedBy.kind !== 'Employer' || !sub.submittedBy.id) return;
  const employer = await Employer.findById(sub.submittedBy.id).select('email name').lean<{ email: string; name: string }>();
  if (!employer) return;
  // The address is used only to build the message; the queue looks the recipient up again when it sends.
  const msg = mailTemplates.submissionDecision(employer.email, employer.name, sub.payload.title, event, note);
  await enqueue({
    key: `submission:${String(sub._id)}:${event}:${revision}`,
    recipient: sub.submittedBy.id!,
    recipientModel: 'Employer',
    category: 'submission_updates',
    message: { subject: msg.subject, html: msg.html, text: msg.text },
    link: null,
  });
}

/** Hides most of a guest's email in staff views. Staff can still see enough to follow up. */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split('@');
  if (!local || !domain) return null;
  return `${local.charAt(0)}***@${domain}`;
}

interface SubmissionLean {
  submittedBy: { kind: string; id?: Types.ObjectId | null };
  _id: Types.ObjectId;
  status: IJobSubmission['status'];
  company?: Types.ObjectId | null;
  contact: { name: string; email: string; phone?: string | null };
  payload: {
    title: string;
    companyName: string;
    description: string;
    jobType: string;
    workMode: string;
    experienceLevel: string;
    locationText?: string | null;
    salaryText?: string | null;
    applyUrl?: string | null;
    applyEmail?: string | null;
    lastDateToApply?: Date | null;
    category?: Types.ObjectId | null;
    locations?: Types.ObjectId[];
    skills?: Types.ObjectId[];
    preferredSkills?: Types.ObjectId[];
    educationLevels?: string[];
    batches?: number[];
    experience?: { min: number; max: number | null } | null;
    salary?: { isDisclosed: boolean; min: number | null; max: number | null; period: string } | null;
    openings?: number | null;
    sector?: string;
    eligibilityNotes?: string | null;
    selectionProcess?: string[];
  };
  reviewNotes?: string | null;
  reviewedAt?: Date | null;
  reviewedBy?: Types.ObjectId | null;
  submittedAt?: Date | null;
  previousSubmission?: Types.ObjectId | null;
  previousPayload?: SubmissionLean['payload'] | null;
  updatedAt: Date;
  job?: Types.ObjectId | null;
  createdAt: Date;
}

const toSubmission = (s: SubmissionLean) => ({
  id: String(s._id),
  status: s.status === 'pending' ? 'submitted' : s.status,
  submittedAt: new Date(s.submittedAt ?? s.createdAt).toISOString(),
  updatedAt: new Date(s.updatedAt ?? s.createdAt).toISOString(),
  source: s.submittedBy.kind,
  previousSubmissionId: s.previousSubmission ? String(s.previousSubmission) : null,
  companyId: s.company ? String(s.company) : null,
  contact: { name: s.contact.name, email: maskEmail(s.contact.email) },
  payload: {
    title: s.payload.title,
    companyName: s.payload.companyName,
    description: s.payload.description,
    jobType: s.payload.jobType ?? null,
    workMode: s.payload.workMode ?? null,
    experienceLevel: s.payload.experienceLevel ?? null,
    sector: s.payload.sector ?? null,
    locationText: s.payload.locationText ?? null,
    salaryText: s.payload.salaryText ?? null,
    applyUrl: s.payload.applyUrl ?? null,
    applyEmail: s.payload.applyEmail ?? null,
    lastDateToApply: s.payload.lastDateToApply ? new Date(s.payload.lastDateToApply).toISOString() : null,
  },
  reviewNotes: s.reviewNotes ?? null,
  reviewedAt: s.reviewedAt ? new Date(s.reviewedAt).toISOString() : null,
  jobId: s.job ? String(s.job) : null,
});

/** Submissions a reviewer can decide. Drafts and changes-requested items are with the employer, not the review queue. */
const OPEN_STATUSES: readonly IJobSubmission['status'][] = ['submitted', 'under_review', 'pending'];

const SUBMISSION_DECIDED_MESSAGE = 'This submission has already been decided. Refresh the queue to see its current state.';

function assertSubmissionDeadline(payload: SubmissionLean['payload']) {
  const deadline = payload.lastDateToApply ? new Date(payload.lastDateToApply) : null;
  if (deadline && deadline < startOfTodayIST()) {
    throw ApiError.conflict('The application deadline has passed. Request a new date before approval or publication.');
  }
  return deadline;
}

function reportTargets(query: Pick<AdminReportListQuery, 'targetType' | 'scope'>) {
  return query.targetType ? { targetType: query.targetType } : query.scope === 'content' ? { targetType: { $in: ['Job', 'Article'] } } : {};
}

export const adminReviewService = {
  // ---------- approval queue ----------

  async listSubmissions(query: AdminSubmissionListQuery) {
    const filter: Record<string, unknown> = { status: query.status === 'submitted' ? { $in: ['submitted', 'pending'] } : query.status };
    if (query.source) filter['submittedBy.kind'] = query.source;
    if (query.q) {
      const re = new RegExp(escapeRegex(query.q), 'i');
      filter.$or = [{ 'payload.title': re }, { 'payload.companyName': re }, { 'contact.email': re }];
    }
    const [rows, total] = await Promise.all([
      JobSubmission.find(filter)
        .sort({ createdAt: 1, _id: 1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<SubmissionLean[]>(),
      JobSubmission.countDocuments(filter),
    ]);
    return { items: rows.map(toSubmission), pagination: buildPagination(query.page, query.limit, total) };
  },

  async getSubmission(id: string) {
    const row = await JobSubmission.findById(id).lean<SubmissionLean>();
    if (!row) throw ApiError.notFound('Submission');
    const payload = row.payload;
    const previous = row.previousPayload;
    const [history, records] = await Promise.all([
      AuditLog.find({ 'resource.type': 'JobSubmission', 'resource.id': id, action: /^submission\./ })
        .select('actor.kind actor.id action createdAt changes.after.reviewNotes changes.after.status').sort({ createdAt: -1, _id: -1 }).limit(50)
        .lean<{ actor: { kind: string; id: Types.ObjectId | null }; action: string; createdAt: Date; changes?: { after?: { status?: string; reviewNotes?: string | null } } }[]>(),
      Promise.all([
        Category.find({ _id: { $in: [payload.category, previous?.category].filter(Boolean) } }).select('name').lean(),
        Location.find({ _id: { $in: [...(payload.locations ?? []), ...(previous?.locations ?? [])] } }).select('name').lean(),
        Skill.find({ _id: { $in: [...(payload.skills ?? []), ...(payload.preferredSkills ?? []), ...(previous?.skills ?? []), ...(previous?.preferredSkills ?? [])] } }).select('name').lean(),
      ]),
    ]);
    const reviewers = await Admin.find({ _id: { $in: [row.reviewedBy, ...history.filter((entry) => entry.actor.kind === 'Admin').map((entry) => entry.actor.id)].filter(Boolean) } })
      .setOptions({ withDeleted: true }).select('name').lean();
    const names = new Map(records.flat().map((entry) => [String(entry._id), entry.name]));
    const staff = new Map(reviewers.map((entry) => [String(entry._id), entry.name]));
    const friendly = (value: SubmissionLean['payload']) => ({
      title: value.title, companyName: value.companyName, description: value.description, jobType: value.jobType,
      workMode: value.workMode, experienceLevel: value.experienceLevel, sector: value.sector ?? null,
      category: value.category ? names.get(String(value.category)) ?? String(value.category) : null,
      locations: (value.locations ?? []).map((id) => names.get(String(id)) ?? String(id)),
      skills: (value.skills ?? []).map((id) => names.get(String(id)) ?? String(id)),
      preferredSkills: (value.preferredSkills ?? []).map((id) => names.get(String(id)) ?? String(id)),
      locationText: value.locationText ?? null, salaryText: value.salaryText ?? null,
      experience: value.experience ?? null, salary: value.salary ?? null, openings: value.openings ?? null,
      educationLevels: value.educationLevels ?? [], batches: value.batches ?? [],
      lastDateToApply: value.lastDateToApply ? new Date(value.lastDateToApply).toISOString() : null,
      applyUrl: value.applyUrl ?? null, applyEmail: value.applyEmail ?? null,
      eligibilityNotes: value.eligibilityNotes ?? null, selectionProcess: value.selectionProcess ?? [],
    });
    const fields = friendly(payload);
    const before = previous ? friendly(previous) : null;
    return {
      ...toSubmission(row), fields,
      reviewer: row.reviewedBy ? staff.get(String(row.reviewedBy)) ?? 'Staff reviewer' : null,
      submittedChanges: before ? (Object.keys(fields) as (keyof typeof fields)[])
        .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(fields[key]))
        .map((key) => ({ field: key, before: before[key], after: fields[key] })) : [],
      history: history.map((entry) => ({
        action: entry.action, at: entry.createdAt.toISOString(),
        actor: entry.actor.kind === 'Admin' ? staff.get(String(entry.actor.id)) ?? 'Staff reviewer' : entry.actor.kind,
        reason: entry.changes?.after?.reviewNotes ?? null, status: entry.changes?.after?.status ?? null,
      })),
    };
  },

  /** Claims a single version of a submission and records the reviewer decision with it. */
  async decide(id: string, input: AdminSubmissionDecisionInput, actor: StaffActor, context?: RequestContextLite) {
    const current = await JobSubmission.findById(id).lean<SubmissionLean>();
    if (!current) throw ApiError.notFound('Submission');
    const transitions = {
      start_review: 'under_review', approve: 'approved', reject: 'rejected', request_changes: 'changes_requested',
    } as const;
    const status = transitions[input.decision];
    const eligible = input.decision === 'start_review' ? ['submitted', 'pending'].includes(current.status)
      : OPEN_STATUSES.includes(current.status) || (input.decision === 'request_changes' && current.status === 'approved' && !current.job);
    if (input.decision === 'request_changes' && (current.submittedBy.kind !== 'Employer' || !current.submittedBy.id || !current.company)) {
      throw ApiError.conflict('Requests for changes require an employer submission linked to a company workspace.');
    }
    if (!eligible || (input.expectedUpdatedAt && Date.parse(input.expectedUpdatedAt) !== current.updatedAt?.getTime())) {
      throw ApiError.conflict(SUBMISSION_DECIDED_MESSAGE);
    }

    const reviewNotes = input.decision === 'reject' ? input.reason : input.decision === 'request_changes' ? input.note : null;
    const reviewedAt = new Date();
    await JobSubmission.db.transaction(async (session) => {
      const set: Record<string, unknown> = { status, reviewNotes, reviewedAt, reviewedBy: actor.id };
      if (input.decision === 'approve') {
        const companyId = current.company ?? input.companyId;
        if (!companyId) throw ApiError.badRequest('Choose the company this job belongs to before approving it.');
        if (!(await Company.exists({ _id: companyId }).session(session))) throw ApiError.notFound('Company');
        assertSubmissionDeadline(current.payload);
        set.company = companyId;
      }
      if (input.decision === 'request_changes') set.previousPayload = current.payload;
      const claimed = await JobSubmission.updateOne({ _id: id, status: current.status, updatedAt: current.updatedAt ?? null }, { $set: set }, { session });
      if (!claimed.matchedCount) throw ApiError.conflict(SUBMISSION_DECIDED_MESSAGE);
      await recordAudit({
        actor: { kind: 'Admin', id: actor.id, email: actor.email, role: actor.roleSlug },
        action: 'submission.' + input.decision, resource: { type: 'JobSubmission', id },
        changes: { before: { status: current.status }, after: { status, reviewNotes } }, context,
      }, session);
    });
    if (status === 'rejected' || status === 'changes_requested') {
      await notifySubmitter(current, status, reviewNotes, reviewedAt.toISOString()).catch((error) => {
        logger.error({ error, submissionId: id }, 'Could not enqueue submission decision notification');
      });
    }
    return this.getSubmission(id);
  },

  /** Only the publishing action can turn an approved submission into a public Job. */
  async publish(id: string, actor: StaffActor, context?: RequestContextLite, expectedUpdatedAt?: string) {
    const sub = await JobSubmission.db.transaction(async (session) => {
      const current = await JobSubmission.findById(id).session(session).lean<SubmissionLean>();
      if (!current) throw ApiError.notFound('Submission');
      if (current.status !== 'approved' || current.job) throw ApiError.conflict('Only an approved, unpublished submission can be published.');
      if (expectedUpdatedAt && Date.parse(expectedUpdatedAt) !== current.updatedAt?.getTime()) throw ApiError.conflict(SUBMISSION_DECIDED_MESSAGE);
      const company = current.company ? await Company.findById(current.company).session(session).select('name').lean() : null;
      if (!company) throw ApiError.conflict('The approved company is unavailable. Request changes to review this submission again.');
      const payload = current.payload;
      const deadline = assertSubmissionDeadline(payload);
      if (!payload.applyUrl && !payload.applyEmail) throw ApiError.badRequest('The submission needs an application URL or email.');
      const job = await new Job({
        title: payload.title, slug: newJobSlug(payload.title, company.name), company: company._id, companyName: company.name,
        jobType: payload.jobType, workMode: payload.workMode, experienceLevel: payload.experienceLevel, sector: payload.sector ?? 'private',
        description: payload.description, applyMethod: payload.applyUrl ? 'external' : 'email',
        applyUrl: payload.applyUrl ?? null, applyEmail: payload.applyEmail ?? null, lastDateToApply: deadline,
        status: 'published', postedAt: new Date(), source: 'submission', submission: current._id,
        createdBy: { kind: 'Admin', id: actor.id },
        category: payload.category ?? null, locations: payload.locations ?? [], skills: payload.skills ?? [],
        preferredSkills: payload.preferredSkills ?? [], educationLevels: payload.educationLevels ?? [], batches: payload.batches ?? [],
        experience: payload.experience ?? { min: 0, max: null }, salary: payload.salary ?? undefined, openings: payload.openings ?? null,
        searchText: await searchTextFor({
          title: payload.title, companyName: company.name, category: payload.category ?? null, skills: payload.skills ?? [],
          locations: payload.locations ?? [], tags: [], jobSectorKey: payload.sector,
        }),
      }).save({ session });
      const claimed = await JobSubmission.updateOne({ _id: id, status: 'approved', job: null }, { $set: { job: job._id, status: 'published' } }, { session });
      if (!claimed.matchedCount) throw ApiError.conflict(SUBMISSION_DECIDED_MESSAGE);
      await recordAudit({
        actor: { kind: 'Admin', id: actor.id, email: actor.email, role: actor.roleSlug },
        action: 'submission.publish', resource: { type: 'JobSubmission', id },
        changes: { before: { status: 'approved' }, after: { status: 'published', jobId: String(job._id) } }, context,
      }, session);
      return current;
    });
    await notifySubmitter(sub, 'published', null, 'published').catch((error) => {
      logger.error({ error, submissionId: id }, 'Could not enqueue submission publication notification');
    });
    return this.getSubmission(id);
  },

  // ---------- company verification ----------

  async listCompanyVerifications(status: 'requested' | 'approved' | 'rejected' | 'none', page: number, limit: number, canSeeContact: boolean) {
    const filter = { 'verification.status': status };
    const [rows, total] = await Promise.all([
      Company.find(filter)
        .sort({ 'verification.requestedAt': 1, _id: 1 })
        .skip(skipFor(page, limit))
        .limit(limit)
        .select('name slug website verification isVerified')
        .lean(),
      Company.countDocuments(filter),
    ]);
    const reviewerIds = rows.flatMap((row) => row.verification?.reviewedBy ? [row.verification.reviewedBy] : []);
    const reviewers = reviewerIds.length ? await Admin.find({ _id: { $in: reviewerIds } }).setOptions({ withDeleted: true }).select('name').lean() : [];
    const names = new Map(reviewers.map((reviewer) => [String(reviewer._id), reviewer.name]));
    return {
      items: rows.map((c) => ({
        id: String(c._id),
        name: c.name,
        slug: c.slug,
        website: c.verification?.requestedWebsite ?? c.website ?? null,
        isVerified: Boolean(c.isVerified),
        status: c.verification?.status ?? 'none',
        officialEmail: canSeeContact ? c.verification?.officialEmail ?? null : maskEmail(c.verification?.officialEmail),
        officialPhone: canSeeContact ? c.verification?.officialPhone ?? null : null,
        requestedAt: c.verification?.requestedAt?.toISOString() ?? null,
        requestNote: status === 'requested' || c.verification?.decisionNote !== undefined ? c.verification?.note ?? null : null,
        note: status === 'requested' ? null : c.verification?.decisionNote !== undefined
          ? c.verification.decisionNote : c.verification?.note ?? null,
        reviewedAt: c.verification?.reviewedAt?.toISOString() ?? null,
        reviewer: c.verification?.reviewedBy ? names.get(String(c.verification.reviewedBy)) ?? 'Staff reviewer' : null,
      })),
      pagination: buildPagination(page, limit, total),
    };
  },

  /**
   * Staff decision on a company's identity check. Approving marks the company verified, which lets its listings show
   * a verified badge. Rejecting keeps it unverified and records the reason. Nothing else about the company changes.
   */
  async decideCompanyVerification(companyId: string, decision: 'approve' | 'reject', note: string | null, actor: StaffActor, context?: RequestContextLite, requestedAt?: string | null) {
    const status = decision === 'approve' ? 'approved' : 'rejected';
    const isVerified = decision === 'approve';
    await Company.db.transaction(async (session) => {
      const company = await Company.findById(companyId).session(session).select('verification isVerified').lean();
      if (!company) throw ApiError.notFound('Company');
      if (company.verification?.status !== 'requested' ||
        (requestedAt !== undefined && requestedAt !== (company.verification.requestedAt?.toISOString() ?? null))) {
        throw ApiError.conflict('The verification request changed. Reload the queue before deciding.');
      }
      const result = await Company.updateOne({ _id: companyId, 'verification.status': 'requested',
        'verification.requestedAt': company.verification.requestedAt ?? null }, { $set: {
        'verification.status': status, 'verification.reviewedBy': actor.id,
        'verification.reviewedAt': new Date(), 'verification.decisionNote': note, isVerified,
        ...(isVerified && company.verification.requestedWebsite && { website: company.verification.requestedWebsite }),
      } }, { session });
      if (!result.matchedCount) throw ApiError.conflict('The verification request was already decided.');
      await recordAudit({
        actor: { kind: 'Admin', id: actor.id, email: actor.email, role: actor.roleSlug },
        action: decision === 'approve' ? 'company.verify' : 'company.verification_reject',
        resource: { type: 'Company', id: companyId },
        changes: { before: { status: 'requested', isVerified: company.isVerified }, after: { status, isVerified } },
        metadata: { note }, context,
      }, session);
    });
    return { id: companyId, status, isVerified };
  },

  // ---------- reports ----------

  async reportSummary(query: Pick<AdminReportListQuery, 'targetType' | 'scope'>) {
    const counts = await Report.aggregate<{ _id: string; count: number }>([
      { $match: reportTargets(query) }, { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);
    return Object.fromEntries(counts.map(row => [row._id, row.count]));
  },
  async moderators() {
    const perms = await Permission.distinct('_id', { key: { $in: ['report:update','report:manage','*:manage'] } });
    const roles = await Role.distinct('_id', { permissions: { $in: perms.map(String) } });
    const members = await Admin.find({ status: 'active', role: { $in: roles.map(String) } }).select('name').sort({ name: 1 }).lean();
    return members.map(m => ({ id: String(m._id), name: m.name }));
  },
  async listReports(query: AdminReportListQuery) {
    const filter: Record<string, unknown> = reportTargets(query);
    if (query.status?.length) filter.status = { $in: query.status };
    if (query.reason) filter.reason = query.reason;
    const [rows, total] = await Promise.all([
      Report.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .populate({ path: 'target', select: 'title name slug status' })
        .lean<ReportLean[]>(),
      Report.countDocuments(filter),
    ]);
    const reviewerIds = rows.flatMap((row) => (row.history ?? []).flatMap((entry) => entry.actor ? [entry.actor] : []));
    const reviewers = reviewerIds.length ? await Admin.find({ _id: { $in: reviewerIds } }).setOptions({ withDeleted: true }).select('name').lean() : [];
    const names = new Map(reviewers.map((reviewer) => [String(reviewer._id), reviewer.name]));
    return { items: rows.map((row) => toReport(row, names)), pagination: buildPagination(query.page, query.limit, total) };
  },

  /**
   * Triage a report. Resolving or dismissing needs a note. Closing the reported listing is a separate, explicit step
   * that also needs permission to update jobs, and it runs before the report changes, so a failure changes nothing.
   */
  async triage(id: string, input: AdminReportTriageInput, actor: StaffActor, context?: RequestContextLite) {
    const report = await Report.findById(id).select('target targetType status assignee updatedAt').lean();
    if (!report) throw ApiError.notFound('Report');
    if (input.expectedUpdatedAt && Date.parse(input.expectedUpdatedAt) !== report.updatedAt?.getTime()) {
      throw ApiError.conflict('The report changed. Reload it before applying a decision.');
    }
    if (input.status === report.status && !input.internalNote && !input.correction && (!input.assignee || input.assignee === String(report.assignee))) {
      throw ApiError.conflict('This report already has the selected status and assignment.');
    }
    const terminal = input.status === 'resolved' || input.status === 'dismissed';
    const at = new Date();
    const entry = { actor: actor.id, at, status: input.status, note: input.resolutionNote || input.internalNote || input.correction || null,
      action: input.archiveArticle ? 'article_archived' : input.closeListing ? 'listing_closed' : input.correction ? 'correction_requested' : input.assignee ? 'assigned' : input.internalNote ? 'note' : 'status' };
    await Report.db.transaction(async session => {
      const set: Record<string, unknown> = { status: input.status, resolvedBy: terminal ? actor.id : null,
        resolvedAt: terminal ? at : null, resolutionNote: terminal ? input.resolutionNote : null };
      if (input.assignee) {
        const member = await Admin.findOne({ _id: input.assignee, status: 'active' }).session(session)
          .populate({ path: 'role', populate: { path: 'permissions', select: 'key' } })
          .lean<{ name: string; role: { permissions: { key: string }[] } }>();
        if (!member?.role?.permissions.some(p => ['*:manage','report:manage','report:update'].includes(p.key))) throw ApiError.badRequest('Choose an active moderator.');
        set.assignee = input.assignee;
        set.assigneeName = member.name;
        entry.note = 'Assigned to ' + member.name;
      }
      const claimed = await Report.updateOne({ _id: id, status: { $eq: report.status, $in: ['open','investigating'] }, updatedAt: report.updatedAt }, {
        $set: set, $push: { history: { $each: [entry], $slice: -100 } },
      }, { session });
      if (!claimed.matchedCount) throw ApiError.conflict('This report was already decided.');
      if (input.closeListing) {
        if (report.targetType !== 'Job' || !terminal) throw ApiError.badRequest('Resolve the job report before closing the listing.');
        const closed = await Job.updateOne({ _id: report.target, status: 'published' }, { $set: { status: 'closed', publishAt: null } }, { session });
        if (!closed.matchedCount) throw ApiError.conflict('This listing is no longer published.');
      }
      if (input.archiveArticle) {
        if (report.targetType !== 'Article' || input.status !== 'resolved') throw ApiError.badRequest('Resolve the article report to archive it.');
        const archived = await Article.updateOne({ _id: report.target, status: 'published' }, { $set: { status: 'archived' } }, { session });
        if (!archived.matchedCount) throw ApiError.conflict('This article is no longer published.');
      }
      if (input.correction) {
        const job = report.targetType === 'Job' ? await Job.findById(report.target).select('company createdBy').session(session).lean() : null;
        const company = job?.company || (report.targetType === 'Company' ? report.target : null);
        const owner = company ? await CompanyMember.findOne({ company, role: 'owner', removedAt: null }).session(session).lean() : null;
        const author = report.targetType === 'Article' ? (await Article.findById(report.target).select('author').session(session).lean())?.author
          : job?.createdBy?.kind === 'Admin' ? job.createdBy.id : null;
        const recipient = owner?.employer || author;
        if (!recipient) throw ApiError.conflict('This record has no active company owner or staff author to contact.');
        await Notification.create([{ recipient, recipientModel: owner ? 'Employer' : 'Admin', type: 'system', title: 'Correction requested',
          message: input.correction, data: { targetType: report.targetType, targetId: String(report.target) } }], { session });
      }
    });
    const updated = await Report.findById(id).populate({ path: 'target', select: 'title name slug status' }).lean<ReportLean>();
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: 'report.update',
      resource: { type: 'Report', id },
      changes: {
        before: { status: report.status },
        after: { status: input.status, resolutionNote: input.resolutionNote ?? null, closedListing: Boolean(input.closeListing), articleArchived: Boolean(input.archiveArticle), action: entry.action, assignee: input.assignee },
      },
      context,
    });
    return toReport(updated!);
  },
};

interface ReportLean {
  assigneeName?: string;
  history?: { actor?: Types.ObjectId | null; at: Date; action: string; status: string; note?: string }[];
  _id: Types.ObjectId;
  targetType: string;
  target: { _id: Types.ObjectId; title?: string; name?: string; slug?: string; status?: string } | null;
  reason: string;
  details?: string | null;
  status: string;
  resolutionNote?: string | null;
  reporter: { kind: string; id?: Types.ObjectId | null; email?: string | null };
  createdAt: Date;
  updatedAt?: Date;
  resolvedAt?: Date | null;
}

function toReport(r: ReportLean, names?: ReadonlyMap<string, string>) {
  return {
    id: String(r._id),
    targetType: r.targetType,
    target: r.target
      ? { id: String(r.target._id), title: r.target.title ?? r.target.name ?? null, slug: r.target.slug ?? null, status: r.target.status ?? null }
      : null,
    assigneeName: r.assigneeName ?? null,
    history: (r.history ?? []).map((h) => ({ at: h.at, action: h.action, status: h.status, note: h.note ?? null,
      reviewer: h.actor ? names?.get(String(h.actor)) ?? 'Staff reviewer' : null })),
    reason: r.reason,
    details: r.details ?? null,
    status: r.status,
    resolutionNote: r.resolutionNote ?? null,
    reporter: {
      kind: r.reporter.kind,
      userId: null,
      emailMasked: maskEmail(r.reporter.email),
    },
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt ?? r.createdAt).toISOString(),
    resolvedAt: r.resolvedAt ? new Date(r.resolvedAt).toISOString() : null,
  };
}
