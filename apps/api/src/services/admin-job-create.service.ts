import type { AdminJobCreateOutput } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { Category, Company, Job, Location, Skill } from '../models';
import { ApiError } from '../utils/api-error';
import { newJobSlug } from '../utils/strings';
import { recordAudit } from './audit.service';
import { buildSearchText } from './job-search-text';
import { withRequestLeases } from './request-lease.service';
import { dedupeKeysForJob } from './import/job-keys';
import { jobDeadlinePassed } from '../repositories/job.repository';
import type { RequestContextLite, StaffActor } from './admin-jobs.service';
import { assertJobSlugAvailable } from './seo/redirects';
import { env } from '../config/env';

/**
 * Manual job creation by an administrator. The job is recorded with source "admin", is never staff-verified by default,
 * and is checked for duplicates before it is saved. A listing can be saved as a draft, scheduled, or published now.
 */
export async function createJobManually(input: AdminJobCreateOutput, actor: StaffActor, context?: RequestContextLite,
  imported?: { id: Types.ObjectId; sessionId: string }) {
  if ((env.REQUIRE_STAFF_JOB_REVIEW || imported) && (input.publishNow || input.publishAt)) throw ApiError.conflict('Save the job as a draft and complete review before publication.');
  const company = await Company.findById(input.companyId).select('name').lean<{ name: string } | null>();
  if (!company) throw ApiError.badRequest('The company does not exist.');
  const slug = input.slug ?? newJobSlug(input.title, company.name);
  assertJobSlugAvailable(slug);
  const category = input.categoryId ? await Category.findOne({ _id: input.categoryId, isActive: true }).select('name').lean() : null;
  if (input.categoryId && !category) throw ApiError.badRequest('Choose an active job category.');
  const locationDocs = input.locationIds.length
    ? await Location.find({ _id: { $in: input.locationIds } }).select('_id').lean<{ _id: Types.ObjectId }[]>()
    : [];
  const skillDocs = input.skillIds.length ? await Skill.find({ _id: { $in: input.skillIds }, isActive: { $ne: false } }).select('_id').lean<{ _id: Types.ObjectId }[]>() : [];
  if (locationDocs.length !== new Set(input.locationIds).size || skillDocs.length !== new Set(input.skillIds).size) {
    throw ApiError.badRequest('Choose available locations and skills.');
  }

  const lastDate = input.lastDateToApply ? new Date(input.lastDateToApply) : null;
  if (input.publishNow && jobDeadlinePassed(lastDate, true)) {
    throw ApiError.conflict('The application deadline has already passed, so the listing cannot be published now. Set a future deadline or save it as a draft.');
  }
  const publishAt = input.publishAt ? new Date(input.publishAt) : null;
  if (publishAt && (input.publishNow || publishAt <= new Date())) throw ApiError.conflict('Choose a future publishing time or publish now.');
  if (publishAt && jobDeadlinePassed(lastDate, true, publishAt)) throw ApiError.conflict('The job would have expired by its publishing time.');
  if ((publishAt || input.publishNow) && !input.applyUrl && !input.applyEmail) throw ApiError.badRequest('Add an application URL or email before publishing.');
  // Published now, or a draft (which the scheduler publishes when publishAt arrives).
  const status = input.publishNow ? 'published' : 'draft';

  const keys = await dedupeKeysForJob({
    companyName: company.name,
    title: input.title,
    applyUrl: input.applyUrl,
    locations: locationDocs.map((l) => l._id),
  });
  return withRequestLeases('admin.job.create', [
    ['listing', keys.companyKey, keys.titleKey, keys.locationKey], ['slug', slug],
    ...(keys.urlKey ? [['application', keys.urlKey]] : []),
  ], async () => {
    const matches = await findByKeys(keys);
    if (matches.length) {
      throw new ApiError(409, 'CONFLICT', 'A listing that looks the same already exists. Open it, or change the title, link or company if this is a different role.', matches.map((m) => ({ path: 'title', message: `Possible duplicate: ${m.title} (${m.reason})` })));
    }

    const locationNames = await Location.find({ _id: { $in: locationDocs.map((l) => l._id) } }).select('name').lean<{ name: string }[]>();
    const skillNames = await Skill.find({ _id: { $in: skillDocs.map((s) => s._id) } }).select('name').lean<{ name: string }[]>();
    const job = await Job.create({
      ...(imported && { _id: imported.id }),
      title: input.title,
      slug,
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
      experience: input.experience, salary: input.salary, openings: input.openings, batches: input.batches,
      educationLevels: input.educationLevels, responsibilities: input.responsibilities, requirements: input.requirements,
      qualifications: input.qualifications, benefits: input.benefits, seo: input.seo,
      government: input.government,
      applyMethod: input.applyUrl ? 'external' : 'email',
      applyUrl: input.applyUrl,
      applyEmail: input.applyEmail,
      lastDateToApply: lastDate,
      deadlineHasTime: Boolean(lastDate),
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
        sourceIdentifier: imported ? 'universal-ai:' + imported.sessionId : null,
        sourceUrl: input.officialSourceUrl ?? null,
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
        categoryName: category?.name ?? null,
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
  }, 'A matching job is already being saved. Wait before trying again.');
}

/** Live listings that share the same apply link, or the same company, title and city. */
async function findByKeys(keys: { companyKey: string; titleKey: string; locationKey: string; urlKey: string | null }) {
  const live = { status: { $nin: ['archived'] as const } };
  const or: Record<string, unknown>[] = [{ 'dedupe.companyKey': keys.companyKey, 'dedupe.titleKey': keys.titleKey, 'dedupe.locationKey': keys.locationKey }];
  if (keys.urlKey) or.push({ 'dedupe.urlKey': keys.urlKey });
  const rows = await Job.find({ ...live, $or: or }).select('title dedupe').limit(5).lean<{ title: string; _id: Types.ObjectId; dedupe: { urlKey: string | null } }[]>();
  return rows.map((r) => ({ title: r.title, reason: keys.urlKey && r.dedupe?.urlKey === keys.urlKey ? 'same application link' : 'same company, title and city' }));
}
