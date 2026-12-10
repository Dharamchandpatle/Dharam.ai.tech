import type {
  AdminReportTriageInput,
  AdminReportListQuery,
  AdminSubmissionDecisionInput,
  AdminSubmissionListQuery,
  JobStatus,
} from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { Permission, Role, Admin, Article, CompanyMember, Notification, Company, Employer, Job, JobSubmission, Report, type IJobSubmission } from '../models';
import { startOfTodayIST } from '../repositories/job.repository';
import { ApiError } from '../utils/api-error';
import { buildPagination, skipFor } from '../utils/pagination';
import { escapeRegex, newJobSlug } from '../utils/strings';
import { recordAudit } from './audit.service';
import { searchTextFor, type RequestContextLite, type StaffActor } from './admin-jobs.service';
import { enqueue } from './notifications/delivery.service';
import { mailTemplates } from './mail/templates';

/** Tells the employer who submitted a listing what happened to it. Job-seeker and guest submissions are not emailed here. */
export async function notifySubmitter(sub: { _id: Types.ObjectId; submittedBy: { kind: string; id?: Types.ObjectId | null }; payload: { title: string } }, event: 'published' | 'rejected' | 'changes_requested', note: string | null) {
  if (sub.submittedBy.kind !== 'Employer' || !sub.submittedBy.id) return;
  const employer = await Employer.findById(sub.submittedBy.id).select('email name').lean<{ email: string; name: string }>();
  if (!employer) return;
  // The address is used only to build the message; the queue looks the recipient up again when it sends.
  const msg = mailTemplates.submissionDecision(employer.email, employer.name, sub.payload.title, event, note);
  await enqueue({
    key: `submission:${String(sub._id)}:${event}`,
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
  };
  reviewNotes?: string | null;
  reviewedAt?: Date | null;
  job?: Types.ObjectId | null;
  createdAt: Date;
}

const toSubmission = (s: SubmissionLean) => ({
  id: String(s._id),
  status: s.status === 'pending' ? 'submitted' : s.status,
  submittedAt: new Date(s.createdAt).toISOString(),
  companyId: s.company ? String(s.company) : null,
  contact: { name: s.contact.name, email: s.contact.email, phone: s.contact.phone ?? null },
  payload: {
    title: s.payload.title,
    companyName: s.payload.companyName,
    description: s.payload.description,
    jobType: s.payload.jobType,
    workMode: s.payload.workMode,
    experienceLevel: s.payload.experienceLevel,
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
    return toSubmission(row);
  },

  /**
   * Approve, reject or request changes. Only a pending submission can be decided, and the decision is claimed with a
   * conditional update, so two reviewers cannot both approve the same submission.
   */
  async decide(id: string, input: AdminSubmissionDecisionInput, actor: StaffActor, context?: RequestContextLite) {
    const current = await JobSubmission.findById(id).lean<SubmissionLean>();
    if (!current) throw ApiError.notFound('Submission');
    if (!OPEN_STATUSES.includes(current.status)) throw ApiError.conflict(SUBMISSION_DECIDED_MESSAGE);

    if (input.decision === 'approve') return this.approve(current, input.companyId, actor, context);

    const status = input.decision === 'reject' ? 'rejected' : 'changes_requested';
    const note = input.decision === 'reject' ? input.reason : input.note;
    const sub = current;
    const claimed = await JobSubmission.findOneAndUpdate(
      { _id: id, status: { $in: OPEN_STATUSES } },
      { $set: { status, reviewNotes: note, reviewedBy: actor.id, reviewedAt: new Date() } },
      { new: true },
    ).lean<SubmissionLean>();
    if (!claimed) throw ApiError.conflict(SUBMISSION_DECIDED_MESSAGE);
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: input.decision === 'reject' ? 'submission.reject' : 'submission.request_changes',
      resource: { type: 'JobSubmission', id },
      changes: { before: { status: current.status }, after: { status, reviewNotes: note } },
      context,
    });
    await notifySubmitter(sub, status === 'rejected' ? 'rejected' : 'changes_requested', note);
    return toSubmission(claimed);
  },

  /** Turns an approved submission into a live job. If the job cannot be created, the claim is released. */
  async approve(sub: SubmissionLean, companyIdInput: string | undefined, actor: StaffActor, context?: RequestContextLite) {
    const companyId = sub.company ? String(sub.company) : companyIdInput;
    if (!companyId) throw ApiError.badRequest('Choose the company this job belongs to before approving it.');
    const company = await Company.findById(companyId).select('name').lean<{ name: string }>();
    if (!company) throw ApiError.notFound('Company');

    const deadline = sub.payload.lastDateToApply ? new Date(sub.payload.lastDateToApply) : null;
    if (deadline && deadline < startOfTodayIST()) {
      throw ApiError.conflict('The last date to apply has already passed. Ask the submitter for a new date instead of approving.');
    }

    const claimed = await JobSubmission.findOneAndUpdate(
      { _id: sub._id, status: { $in: OPEN_STATUSES } },
      { $set: { status: 'approved', company: companyId, reviewedBy: actor.id, reviewedAt: new Date() } },
      { new: true },
    );
    if (!claimed) throw ApiError.conflict(SUBMISSION_DECIDED_MESSAGE);

    const p = sub.payload;
    let job;
    try {
      job = await new Job({
        title: p.title,
        slug: newJobSlug(p.title, company.name),
        company: companyId,
        companyName: company.name,
        jobType: p.jobType,
        workMode: p.workMode,
        experienceLevel: p.experienceLevel,
        sector: p.sector ?? 'private',
        description: p.description,
        applyMethod: p.applyUrl ? 'external' : 'email',
        applyUrl: p.applyUrl ?? null,
        applyEmail: p.applyEmail ?? null,
        lastDateToApply: deadline,
        status: 'published' as JobStatus,
        postedAt: new Date(),
        source: 'submission',
        submission: sub._id,
        createdBy: { kind: 'Admin', id: actor.id },
        // Structured fields come from the employer's form, so the live listing matches what was reviewed.
        category: p.category ?? null,
        locations: p.locations ?? [],
        skills: p.skills ?? [],
        preferredSkills: p.preferredSkills ?? [],
        educationLevels: p.educationLevels ?? [],
        batches: p.batches ?? [],
        experience: p.experience ?? { min: 0, max: null },
        salary: p.salary ?? undefined,
        openings: p.openings ?? null,
        searchText: await searchTextFor({
          title: p.title,
          companyName: company.name,
          category: p.category ?? null,
          skills: p.skills ?? [],
          locations: p.locations ?? [],
          tags: [],
          jobSectorKey: p.sector ?? undefined,
        }),
      }).save();
    } catch (err) {
      // Release the claim so the submission can be reviewed again once the problem is fixed.
      await JobSubmission.updateOne(
        { _id: sub._id },
        { $set: { status: sub.status, reviewedBy: null, reviewedAt: null, company: sub.company ?? null } },
      );
      throw err;
    }

    // Approved and live: the submission now points at its listing and is marked published.
    await JobSubmission.updateOne({ _id: sub._id }, { $set: { job: job._id, status: 'published' } });
    await notifySubmitter(sub, 'published', null);
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: 'submission.approve',
      resource: { type: 'JobSubmission', id: String(sub._id) },
      changes: { before: { status: sub.status }, after: { status: 'published', jobId: String(job._id) } },
      context,
    });
    const row = await JobSubmission.findById(sub._id).lean<SubmissionLean>();
    return toSubmission(row!);
  },

  // ---------- company verification ----------

  async listCompanyVerifications(status: 'requested' | 'approved' | 'rejected' | 'none', page: number, limit: number) {
    const filter = { 'verification.status': status };
    const [rows, total] = await Promise.all([
      Company.find(filter)
        .sort({ 'verification.requestedAt': 1 })
        .skip(skipFor(page, limit))
        .limit(limit)
        .select('name slug website verification isVerified')
        .lean<{ _id: Types.ObjectId; name: string; slug: string; website: string | null; isVerified: boolean; verification: { status: string; officialEmail: string | null; officialPhone: string | null; requestedAt: Date | null; note: string | null } }[]>(),
      Company.countDocuments(filter),
    ]);
    return {
      items: rows.map((c) => ({
        id: String(c._id),
        name: c.name,
        slug: c.slug,
        website: c.website ?? null,
        isVerified: Boolean(c.isVerified),
        status: c.verification.status,
        officialEmail: c.verification.officialEmail,
        officialPhone: c.verification.officialPhone,
        requestedAt: c.verification.requestedAt ? new Date(c.verification.requestedAt).toISOString() : null,
        note: c.verification.note,
      })),
      pagination: buildPagination(page, limit, total),
    };
  },

  /**
   * Staff decision on a company's identity check. Approving marks the company verified, which lets its listings show
   * a verified badge. Rejecting keeps it unverified and records the reason. Nothing else about the company changes.
   */
  async decideCompanyVerification(companyId: string, decision: 'approve' | 'reject', note: string | null, actor: StaffActor, context?: RequestContextLite) {
    const company = await Company.findById(companyId).select('verification isVerified name');
    if (!company) throw ApiError.notFound('Company');
    if (company.verification?.status !== 'requested') throw ApiError.conflict('This company has no verification request waiting for a decision.');
    const before = { status: company.verification.status, isVerified: company.isVerified };
    company.set('verification.status', decision === 'approve' ? 'approved' : 'rejected');
    company.set('verification.reviewedBy', actor.id);
    company.set('verification.reviewedAt', new Date());
    if (note) company.set('verification.note', note);
    company.set('isVerified', decision === 'approve');
    await company.save();
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: decision === 'approve' ? 'company.verify' : 'company.verification_reject',
      resource: { type: 'Company', id: company._id },
      changes: { before, after: { status: decision === 'approve' ? 'approved' : 'rejected', isVerified: decision === 'approve' } },
      metadata: { note: note ?? null },
      context,
    });
    return { id: companyId, status: decision === 'approve' ? 'approved' : 'rejected', isVerified: decision === 'approve' };
  },

  // ---------- reports ----------

  async reportSummary() {
    const counts = await Report.aggregate<{ _id: string; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]);
    return Object.fromEntries(counts.map(row => [row._id, row.count]));
  },
  async moderators() {
    const perms = await Permission.distinct('_id', { key: { $in: ['report:update','report:manage','*:manage'] } });
    const roles = await Role.distinct('_id', { permissions: { $in: perms.map(String) } });
    const members = await Admin.find({ status: 'active', role: { $in: roles.map(String) } }).select('name').sort({ name: 1 }).lean();
    return members.map(m => ({ id: String(m._id), name: m.name }));
  },
  async listReports(query: AdminReportListQuery) {
    const filter: Record<string, unknown> = {};
    if (query.status?.length) filter.status = { $in: query.status };
    if (query.targetType) filter.targetType = query.targetType;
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
    return { items: rows.map(toReport), pagination: buildPagination(query.page, query.limit, total) };
  },

  /**
   * Triage a report. Resolving or dismissing needs a note. Closing the reported listing is a separate, explicit step
   * that also needs permission to update jobs, and it runs before the report changes, so a failure changes nothing.
   */
  async triage(id: string, input: AdminReportTriageInput, actor: StaffActor, context?: RequestContextLite) {
    const report = await Report.findById(id).select('target targetType status').lean();
    if (!report) throw ApiError.notFound('Report');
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
        if (!member?.role.permissions.some(p => ['*:manage','report:manage','report:update'].includes(p.key))) throw ApiError.badRequest('Choose an active moderator.');
        set.assignee = input.assignee;
        set.assigneeName = member.name;
        entry.note = 'Assigned to ' + member.name;
      }
      const claimed = await Report.updateOne({ _id: id, status: { $in: ['open','investigating'] } }, {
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
  history?: { at: Date; action: string; status: string; note?: string }[];
  _id: Types.ObjectId;
  targetType: string;
  target: { _id: Types.ObjectId; title?: string; name?: string; slug?: string; status?: string } | null;
  reason: string;
  details?: string | null;
  status: string;
  resolutionNote?: string | null;
  reporter: { kind: string; id?: Types.ObjectId | null; email?: string | null };
  createdAt: Date;
  resolvedAt?: Date | null;
}

function toReport(r: ReportLean) {
  return {
    id: String(r._id),
    targetType: r.targetType,
    target: r.target
      ? { id: String(r.target._id), title: r.target.title ?? r.target.name ?? null, slug: r.target.slug ?? null, status: r.target.status ?? null }
      : null,
    assigneeName: r.assigneeName ?? null,
    history: (r.history ?? []).map(h => ({ at: h.at, action: h.action, status: h.status, note: h.note ?? null })),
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
    resolvedAt: r.resolvedAt ? new Date(r.resolvedAt).toISOString() : null,
  };
}
