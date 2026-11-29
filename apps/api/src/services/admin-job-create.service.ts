import type { AdminJobCreateOutput } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { Category, Company, Job, Location, Skill } from '../models';
import { ApiError } from '../utils/api-error';
import { newJobSlug } from '../utils/strings';
import { recordAudit } from './audit.service';
import { buildSearchText } from './job-search-text';
import { dedupeKeysForJob } from './import/job-keys';
import { startOfTodayIST } from '../repositories/job.repository';
import type { RequestContextLite, StaffActor } from './admin-jobs.service';

/**
 * Manual job creation by an administrator. The job is recorded with source "admin", is never staff-verified by default,
 * and is checked for duplicates before it is saved. A listing can be saved as a draft, scheduled, or published now.
 */
export async function createJobManually(input: AdminJobCreateOutput, actor: StaffActor, context?: RequestContextLite) {
  const company = await Company.findById(input.companyId).select('name').lean<{ name: string } | null>();
  if (!company) throw ApiError.badRequest('The company does not exist.');
  if (input.categoryId && !(await Category.exists({ _id: input.categoryId }))) throw ApiError.badRequest('The category does not exist.');
  const locationDocs = input.locationIds.length
    ? await Location.find({ _id: { $in: input.locationIds } }).select('_id').lean<{ _id: Types.ObjectId }[]>()
    : [];
  const skillDocs = input.skillIds.length ? await Skill.find({ _id: { $in: input.skillIds } }).select('_id').lean<{ _id: Types.ObjectId }[]>() : [];

  const lastDate = input.lastDateToApply ? new Date(input.lastDateToApply) : null;
  if (lastDate && lastDate < startOfTodayIST() && input.publishNow) {
    throw ApiError.conflict('The application deadline has already passed, so the listing cannot be published now. Set a future deadline or save it as a draft.');
  }
  const publishAt = input.publishAt ? new Date(input.publishAt) : null;
  // Published now, or a draft (which the scheduler publishes when publishAt arrives).
  const status = input.publishNow ? 'published' : 'draft';

  const keys = await dedupeKeysForJob({
    companyName: company.name,
    title: input.title,
    applyUrl: input.applyUrl,
    locations: locationDocs.map((l) => l._id),
  });
  const matches = await findByKeys(keys);
  if (matches.length) {
    throw new ApiError(409, 'CONFLICT', 'A listing that looks the same already exists. Open it, or change the title, link or company if this is a different role.', matches.map((m) => ({ path: 'title', message: `Possible duplicate: ${m.title} (${m.reason})` })));
  }

  const locationNames = await Location.find({ _id: { $in: locationDocs.map((l) => l._id) } }).select('name').lean<{ name: string }[]>();
  const skillNames = await Skill.find({ _id: { $in: skillDocs.map((s) => s._id) } }).select('name').lean<{ name: string }[]>();
  const job = await Job.create({
    title: input.title,
    slug: newJobSlug(input.title, company.name),
    company: input.companyId,
    companyName: company.name,
    category: input.categoryId,
    locations: locationDocs.map((l) => l._id),
    skills: skillDocs.map((s) => s._id),
    jobType: input.jobType,
    workMode: input.workMode,
    experienceLevel: input.experienceLevel,
    sector: input.sector,
    description: input.description,
    applyMethod: input.applyUrl ? 'external' : 'email',
    applyUrl: input.applyUrl,
    applyEmail: input.applyEmail,
    lastDateToApply: lastDate,
    status,
    postedAt: status === 'published' ? new Date() : null,
    publishAt: status === 'draft' ? publishAt : null,
    source: 'admin',
    createdBy: { kind: 'Admin', id: actor.id },
    attribution: {
      verification: 'unverified',
      verifiedBy: null,
      verifiedAt: null,
      sourceId: null,
      sourceName: 'Admin entry',
      sourceIdentifier: null,
      sourceUrl: null,
      importedAt: null,
      lastSeenInSourceAt: null,
      editedBy: actor.id,
      applicationUrlStatus: 'unchecked',
      applicationUrlCheckedAt: null,
      applicationUrlFailures: 0,
    },
    dedupe: keys,
    searchText: buildSearchText({
      title: input.title,
      companyName: company.name,
      categoryName: null,
      skillNames: skillNames.map((s) => s.name),
      locationNames: locationNames.map((l) => l.name),
      tags: [],
    }),
  });
  await recordAudit({
    actor: { kind: 'Admin', id: actor.id, email: actor.email },
    action: 'job.create',
    resource: { type: 'Job', id: job._id },
    changes: { after: { title: job.title, status, verification: 'unverified' } },
    context,
  });
  return { id: String(job._id), slug: job.slug, status: job.status, verification: 'unverified' as const };
}

/** Live listings that share the same apply link, or the same company, title and city. */
async function findByKeys(keys: { companyKey: string; titleKey: string; locationKey: string; urlKey: string | null }) {
  const live = { status: { $nin: ['archived'] } };
  const or: Record<string, unknown>[] = [{ 'dedupe.companyKey': keys.companyKey, 'dedupe.titleKey': keys.titleKey, 'dedupe.locationKey': keys.locationKey }];
  if (keys.urlKey) or.push({ 'dedupe.urlKey': keys.urlKey });
  const rows = await Job.find({ ...live, $or: or }).select('title dedupe').limit(5).lean<{ title: string; _id: Types.ObjectId; dedupe: { urlKey: string | null } }[]>();
  return rows.map((r) => ({ title: r.title, reason: keys.urlKey && r.dedupe?.urlKey === keys.urlKey ? 'same application link' : 'same company, title and city' }));
}
