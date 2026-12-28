import type { StagedStatus } from '@jobsetu/shared';
import type { ClientSession, Types } from 'mongoose';
import { jobDeadlinePassed } from '../../repositories/job.repository';
import { buildSearchText } from '../job-search-text';
import { Company, Job, JobSource, Location, Skill, StagedJob } from '../../models';
import { ApiError } from '../../utils/api-error';
import { escapeRegex, newJobSlug, slugify } from '../../utils/strings';
import { recordAudit } from '../audit.service';
import { dedupeKeysOf } from './duplicates';
import type { Candidate } from './validate';

/**
 * Review and approval of staged candidates. Approval is the only way an imported listing becomes a Job, and it always
 * records who approved it. An imported job is never marked staff-verified here: that is a separate decision.
 */

export interface StaffActor {
  id: string;
  email: string;
}

export interface ApproveOptions {
  duplicateDecision?: 'create' | 'skip';
  companyId?: string;
  publishAt?: string | null;
}

interface StagedRow {
  _id: Types.ObjectId;
  sourceKey: string;
  source: Types.ObjectId | null;
  sourceName: string;
  sourceIdentifier: string;
  fields: Candidate;
  issues: { severity: 'error' | 'warning' }[];
  duplicateOf: { job: Types.ObjectId; reason: string }[];
  status: StagedStatus;
  sourceUrl: string | null;
  lastSeenAt: Date;
  createdAt: Date;
  job?: Types.ObjectId | null;
}

/** Finds the platform company a candidate names. Matching is by exact name, ignoring case. Anything else needs a choice. */
async function companyFor(candidate: Candidate, companyId?: string): Promise<{ id: Types.ObjectId; name: string }> {
  if (companyId) {
    const c = await Company.findById(companyId).select('name').lean<{ _id: Types.ObjectId; name: string } | null>();
    if (!c) throw ApiError.notFound('Company');
    return { id: c._id, name: c.name };
  }
  const match = await Company.findOne({ name: new RegExp(`^${escapeRegex(candidate.companyName)}$`, 'i') })
    .select('name')
    .lean<{ _id: Types.ObjectId; name: string } | null>();
  if (!match) {
    throw ApiError.conflict(`No company named “${candidate.companyName}” exists on DharamAiTech. Choose the company for this listing, or create it first. Imports never create companies silently.`);
  }
  return { id: match._id, name: match.name };
}

async function skillsFor(names: string[]) {
  if (names.length === 0) return [];
  const slugs = names.map((n) => slugify(n)).filter(Boolean);
  const found = await Skill.find({ slug: { $in: slugs }, isActive: true }).select('_id').lean<{ _id: Types.ObjectId }[]>();
  return found.map((s) => s._id);
}

async function locationFor(city: string): Promise<Types.ObjectId[]> {
  if (!city) return [];
  const loc = await Location.findOne({ name: new RegExp(`^${escapeRegex(city)}$`, 'i') }).select('_id').lean<{ _id: Types.ObjectId } | null>();
  return loc ? [loc._id] : [];
}

/**
 * Creates the live (or scheduled) job for an approved candidate. Attribution records the source, the source's own identifier,
 * the link back to the official page, when it was imported, when the source last listed it, and who approved it.
 */
export async function createJobFromStaged(staged: StagedRow, company: { id: Types.ObjectId; name: string }, opts: { actor: StaffActor; publishAt: Date | null; sourceDefaults?: { sector?: string }; now?: Date; sector?: string; session?: ClientSession }) {
  const c = staged.fields;
  const now = opts.now ?? new Date();
  const scheduled = opts.publishAt !== null && opts.publishAt > now;
  const status = scheduled ? 'draft' : 'published';
  const [skills, locations] = await Promise.all([skillsFor(c.skills), locationFor(c.city)]);
  const sourceName = staged.sourceName;
  const job = new Job({
    title: c.title,
    slug: newJobSlug(c.title, company.name),
    company: company.id,
    companyName: company.name,
    category: null,
    locations,
    skills,
    jobType: c.jobType,
    workMode: c.workMode,
    experienceLevel: c.experienceLevel,
    sector: (opts.sector ?? opts.sourceDefaults?.sector ?? 'private') as never,
    experience: { min: c.experienceMin ?? 0, max: c.experienceMax },
    salary: { min: c.salaryMin, max: c.salaryMax, currency: 'INR', period: 'year', isDisclosed: c.salaryDisclosed },
    description: c.description,
    qualifications: c.qualifications ? [c.qualifications] : [],
    batches: c.batch ? [c.batch] : [],
    openings: c.openings,
    applyMethod: c.applyUrl ? 'external' : 'email',
    applyUrl: c.applyUrl,
    applyEmail: c.applyEmail,
    lastDateToApply: c.deadline ? new Date(c.deadline) : null,
    deadlineHasTime: Boolean(c.deadline),
    status,
    postedAt: status === 'published' ? now : null,
    publishAt: scheduled ? opts.publishAt : null,
    source: 'import',
    createdBy: { kind: 'Admin', id: opts.actor.id },
    attribution: {
      verification: 'unverified',
      verifiedBy: null,
      verifiedAt: null,
      sourceId: staged.source,
      sourceName,
      sourceIdentifier: staged.sourceIdentifier,
      sourceUrl: staged.sourceUrl ?? c.applyUrl,
      importedAt: staged.createdAt,
      lastSeenInSourceAt: staged.lastSeenAt,
      editedBy: opts.actor.id,
      applicationUrlStatus: 'unchecked',
      applicationUrlCheckedAt: null,
      applicationUrlFailures: 0,
    },
    dedupe: dedupeKeysOf(c),
    searchText: buildSearchText({
      title: c.title,
      companyName: company.name,
      categoryName: null,
      skillNames: c.skills,
      locationNames: c.city ? [c.city] : [],
      tags: [],
    }),
  });
  await job.save({ session: opts.session });
  return job;
}

export const stagingService = {
  async approve(stagedId: string, opts: ApproveOptions, actor: StaffActor, context?: Record<string, unknown>) {
    const s = await StagedJob.findById(stagedId).lean<StagedRow | null>();
    if (!s) throw ApiError.notFound('Staged listing');
    if (s.status === 'invalid') throw ApiError.conflict('This record has errors and cannot be approved. Fix the source row and import again.');
    if (!['needs_review', 'duplicate_review'].includes(s.status)) throw ApiError.conflict(`This record is already ${s.status}.`);

    if (opts.duplicateDecision === 'skip' && !s.duplicateOf.length) throw ApiError.badRequest('Only a duplicate listing can be skipped.');
    if (s.duplicateOf.length > 0) {
      if (!opts.duplicateDecision) throw ApiError.conflict('This listing may already exist. Choose “create” to publish it anyway, or “skip” if it is the same job.');
      const sameSource = s.duplicateOf.some((d) => d.reason === 'already_imported');
      if (opts.duplicateDecision === 'create' && sameSource) {
        throw ApiError.conflict('This exact source record was already imported. Skip it, or update the existing job.');
      }
      if (opts.duplicateDecision === 'skip') {
        const skip = await StagedJob.updateOne({ _id: s._id, status: s.status },  { $set: { status: 'rejected', reviewedBy: actor.id, reviewedAt: new Date(), reviewNote: 'Skipped as a duplicate of an existing job.' } });
        if (!skip.matchedCount) throw ApiError.conflict('The staged listing changed.');
        await recordAudit({ actor: { kind: 'Admin', id: actor.id, email: actor.email }, action: 'import.skip_duplicate', resource: { type: 'StagedJob', id: s._id }, changes: { after: { status: 'rejected' } }, metadata: { duplicateOf: s.duplicateOf.map((d) => String(d.job)) }, context: context as never });
        return { status: 'rejected' as const };
      }
    }

    const company = await companyFor(s.fields, opts.companyId);
    const sourceDoc = s.source ? await JobSource.findById(s.source).select('publishPolicy defaults').lean<{ publishPolicy: string; defaults?: { sector?: string } } | null>() : null;
    const publishAt = opts.publishAt ? new Date(opts.publishAt) : null;
    const policyScheduled = sourceDoc?.publishPolicy === 'scheduled';
    if (policyScheduled && !publishAt) throw ApiError.badRequest('This source publishes on a scheduled date. Give the publish date.');
    if (publishAt && publishAt <= new Date()) throw ApiError.badRequest('Choose a future publication time.');
    if (s.fields.deadline && jobDeadlinePassed(new Date(s.fields.deadline), true, publishAt ?? new Date())) {
      throw ApiError.badRequest('The deadline must be after the publication time.');
    }
    const job = await StagedJob.db.transaction(async session => {
      const claimed = await StagedJob.updateOne({ _id: s._id, status: s.status, lastSeenAt: s.lastSeenAt }, { $set: { status: 'approved' } }, { session });
      if (!claimed.matchedCount) throw ApiError.conflict('The staged listing changed. Refresh and review it again.');
      const result = await createJobFromStaged(s, company, { actor, publishAt, sourceDefaults: sourceDoc?.defaults, session });
      await StagedJob.updateOne({ _id: s._id }, { $set: { status: result.status === 'published' ? 'published' : 'approved',
        job: result._id, reviewedBy: actor.id, reviewedAt: new Date() } }, { session });
      return result;
    });
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: 'import.approve',
      resource: { type: 'Job', id: job._id },
      changes: { after: { status: job.status, verification: 'unverified', source: s.sourceName } },
      metadata: { stagedId: String(s._id), sourceIdentifier: s.sourceIdentifier },
      context: context as never,
    });
    return { status: job.status === 'published' ? ('published' as const) : ('approved' as const), jobId: String(job._id) };
  },

  async reject(stagedId: string, reason: string, actor: StaffActor, context?: Record<string, unknown>) {
    const s = await StagedJob.findById(stagedId).select('status sourceIdentifier').lean<{ status: StagedStatus; sourceIdentifier: string } | null>();
    if (!s) throw ApiError.notFound('Staged listing');
    if (['approved', 'published'].includes(s.status)) throw ApiError.conflict('An approved listing cannot be rejected here. Close the live job instead.');
    const changed = await StagedJob.updateOne({ _id: stagedId, status: s.status },  { $set: { status: 'rejected', reviewedBy: actor.id, reviewedAt: new Date(), reviewNote: reason } });
    if (!changed.matchedCount) throw ApiError.conflict('The staged listing changed.');
    await recordAudit({ actor: { kind: 'Admin', id: actor.id, email: actor.email }, action: 'import.reject', resource: { type: 'StagedJob', id: stagedId }, changes: { after: { status: 'rejected' } }, metadata: { reason }, context: context as never });
    return { status: 'rejected' as const };
  },

  /** One result per id. A single failure never stops the rest of the batch. */
  async bulk(ids: string[], action: 'approve' | 'reject', reason: string | undefined, actor: StaffActor, context?: Record<string, unknown>) {
    const approved: string[] = [];
    const rejected: string[] = [];
    const failed: { id: string; reason: string }[] = [];
    for (const id of ids) {
      try {
        if (action === 'approve') {
          const r = await this.approve(id, {}, actor, context);
          if (r.status === 'rejected') rejected.push(id);
          else approved.push(id);
        } else {
          await this.reject(id, reason ?? 'Rejected in bulk review.', actor, context);
          rejected.push(id);
        }
      } catch (err) {
        failed.push({ id, reason: err instanceof ApiError ? err.message : 'This record could not be processed.' });
      }
    }
    return { approved, rejected, failed };
  },
};
