import {
  JOB_SECTOR_LABELS,
  JOB_TRANSITIONS,
  type AdminJobBulkInput,
  type AdminJobListQuery,
  type AdminJobStatusInput,
  type AdminJobUpdateInput,
  type JobAdminAction,
  type JobStatus,
} from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { Category, Company, Job, Location, Skill } from '../models';
import { closingSoonJobFilter, jobDeadlinePassed } from '../repositories/job.repository';
import { ApiError } from '../utils/api-error';
import { env } from '../config/env';
import { buildPagination, skipFor } from '../utils/pagination';
import { toCsv } from '../utils/csv';
import { escapeRegex, newJobSlug } from '../utils/strings';
import { buildSearchText } from './job-search-text';
import { dedupeKeysForJob } from './import/job-keys';
import { recordAudit, type AuditEntry } from './audit.service';
import { assertJobSlugAvailable, recordSlugChange } from './seo/redirects';

export interface StaffActor {
  id: string;
  email: string;
  roleSlug?: string | null;
  perms: string[];
}

export interface RequestContextLite {
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

const SORT_FIELDS = {
  updated: 'updatedAt',
  created: 'createdAt',
  postedAt: 'postedAt',
  deadline: 'lastDateToApply',
  views: 'stats.views',
  title: 'title',
} as const;

const CSV_LIMIT = 5000;

/** Fields a copy must not inherit: identity, timestamps, deletion, counters, publication and the submission link. */
const COPY_OMIT = new Set(['_id', 'slug', 'createdAt', 'updatedAt', 'deletedAt', 'deletedBy', 'stats', 'postedAt', 'publishAt', 'submission', 'status', '__v']);

interface JobCopySource {
  title: string;
  companyName: string;
  category?: Types.ObjectId | null;
  skills?: Types.ObjectId[];
  locations?: Types.ObjectId[];
  tags?: string[];
  sector?: string;
  [field: string]: unknown;
}

interface JobSource {
  _id: Types.ObjectId;
  slug: string;
  title: string;
  companyName: string;
  company: Types.ObjectId;
  status: JobStatus;
  source: string;
  isFeatured: boolean;
  isUrgent: boolean;
  attribution?: { verification?: string; sourceIdentifier?: string | null };
  postedAt: Date | null;
  publishAt?: Date | null;
  lastDateToApply: Date | null;
  stats: { views: number; applyClicks: number; saves: number };
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminJobRow {
  id: string;
  slug: string;
  title: string;
  companyId: string;
  companyName: string;
  status: JobStatus;
  source: string;
  importSessionId: string | null;
  isFeatured: boolean;
  isUrgent: boolean;
  verified: boolean;
  postedAt: string | null;
  publishAt: string | null;
  lastDateToApply: string | null;
  views: number;
  applyClicks: number;
  updatedAt: string;
}

const toRow = (j: JobSource): AdminJobRow => ({
  id: String(j._id),
  slug: j.slug,
  title: j.title,
  companyId: String(j.company),
  companyName: j.companyName,
  status: j.status,
  source: j.source,
  importSessionId: /^universal-ai:([a-f0-9]{24})$/.exec(j.attribution?.sourceIdentifier ?? '')?.[1] ?? null,
  isFeatured: j.isFeatured,
  isUrgent: j.isUrgent,
  verified: j.attribution?.verification === 'staff_verified',
  postedAt: j.postedAt ? new Date(j.postedAt).toISOString() : null,
  publishAt: j.publishAt ? new Date(j.publishAt).toISOString() : null,
  lastDateToApply: j.lastDateToApply ? new Date(j.lastDateToApply).toISOString() : null,
  views: j.stats?.views ?? 0,
  applyClicks: j.stats?.applyClicks ?? 0,
  updatedAt: new Date(j.updatedAt).toISOString(),
});

/** Keeps the keyword index in step with the record. Mirrors the seed, so admin edits never drop skills or places. */
export async function searchTextFor(job: {
  title: string;
  companyName: string;
  category?: Types.ObjectId | null;
  skills?: Types.ObjectId[];
  locations?: Types.ObjectId[];
  tags?: string[];
  jobSectorKey?: string;
}): Promise<string> {
  const [category, skills, locations] = await Promise.all([
    job.category ? Category.findById(job.category).select('name').lean<{ name: string }>() : null,
    Skill.find({ _id: { $in: job.skills ?? [] } }).select('name').lean<{ name: string }[]>(),
    Location.find({ _id: { $in: job.locations ?? [] } }).select('name').lean<{ name: string }[]>(),
  ]);
  return buildSearchText({
    title: job.title,
    companyName: job.companyName,
    categoryName: category?.name ?? null,
    skillNames: skills.map((s) => s.name),
    locationNames: locations.map((l) => l.name),
    tags: job.tags ?? [],
    sectorLabel: job.jobSectorKey ? (JOB_SECTOR_LABELS as Record<string, string>)[job.jobSectorKey] : undefined,
  });
}

function filterFrom(query: AdminJobListQuery): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (query.status?.length) filter.status = { $in: query.status };
  if (query.company) filter.company = query.company;
  if (query.featured !== undefined) filter.isFeatured = query.featured;
  if (query.queue === 'scheduled') {
    filter.status = { $in: ['draft', 'approved'] };
    filter.publishAt = { $type: 'date' };
  }
  if (query.queue === 'closing_soon') {
    Object.assign(filter, closingSoonJobFilter());
  }
  if (query.source === 'ai') filter['attribution.sourceIdentifier'] = /^universal-ai:/;
  else if (query.source) filter.source = query.source;
  if (query.q) {
    const re = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ title: re }, { companyName: re }, { slug: re }];
  }
  return filter;
}

function sortFrom(query: AdminJobListQuery): Record<string, 1 | -1> {
  const dir = query.dir === 'asc' ? 1 : -1;
  return { [SORT_FIELDS[query.sort]]: dir, _id: dir };
}

/** Writes one audit entry for a job change, with the fields that changed. */
async function auditJob(
  actor: StaffActor,
  action: string,
  id: Types.ObjectId | string,
  changes: { before: unknown; after: unknown },
  context?: RequestContextLite,
) {
  const entry: AuditEntry = {
    actor: { kind: 'Admin', id: actor.id, email: actor.email },
    action,
    resource: { type: 'Job', id },
    changes,
    context: context ?? undefined,
  };
  await recordAudit(entry);
}

function assertTransition(action: JobAdminAction, status: JobStatus) {
  const rule = JOB_TRANSITIONS[action];
  if (!rule.from.includes(status)) {
    throw ApiError.conflict(`Cannot ${action} a job that is ${status.replace('_', ' ')}.`);
  }
}

export const adminJobsService = {
  async list(query: AdminJobListQuery) {
    const filter = filterFrom(query);
    const [rows, total] = await Promise.all([
      Job.find(filter)
        .sort(sortFrom(query))
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .select('slug title companyName company status source isFeatured isUrgent attribution.verification attribution.sourceIdentifier postedAt publishAt lastDateToApply stats createdAt updatedAt')
        .lean<JobSource[]>(),
      Job.countDocuments(filter),
    ]);
    return { items: rows.map(toRow), pagination: buildPagination(query.page, query.limit, total) };
  },

  async exportCsv(query: AdminJobListQuery): Promise<{ csv: string; rows: number; truncated: boolean }> {
    const filter = filterFrom(query);
    const rows = await Job.find(filter)
      .sort(sortFrom(query))
      .limit(CSV_LIMIT + 1)
      .select('slug title companyName company status source isFeatured isUrgent postedAt lastDateToApply stats createdAt updatedAt')
      .lean<JobSource[]>();
    const truncated = rows.length > CSV_LIMIT;
    const data = rows.slice(0, CSV_LIMIT).map(toRow);
    const headers = ['id', 'slug', 'title', 'company', 'status', 'source', 'featured', 'posted_at', 'last_date_to_apply', 'views', 'apply_clicks', 'updated_at'];
    const csvRows = data.map((r) => [r.id, r.slug, r.title, r.companyName, r.status, r.source, r.isFeatured, r.postedAt, r.lastDateToApply, r.views, r.applyClicks, r.updatedAt]);
    return { csv: toCsv(headers, csvRows), rows: data.length, truncated };
  },

  async get(id: string) {
    const doc = await Job.findById(id);
    if (!doc) throw ApiError.notFound('Job');
    const [category, skills, locations] = await Promise.all([
      doc.category ? Category.findById(doc.category).select('name slug').lean<{ name: string; slug: string }>() : null,
      Skill.find({ _id: { $in: doc.skills } }).select('name slug').lean<{ name: string; slug: string }[]>(),
      Location.find({ _id: { $in: doc.locations } }).select('name slug state country').lean<{ name: string; slug: string }[]>(),
    ]);
    return {
      ...toRow(doc.toObject() as unknown as JobSource),
      description: doc.description,
      jobType: doc.jobType,
      workMode: doc.workMode,
      experienceLevel: doc.experienceLevel,
      sector: doc.sector,
      applyMethod: doc.applyMethod,
      applyUrl: doc.applyUrl ?? null,
      applyEmail: doc.applyEmail ?? null,
      openings: doc.openings ?? null,
      category: category ?? null,
      skills,
      locations,
      categoryId: doc.category ? String(doc.category) : null,
      locationIds: doc.locations.map(String),
      skillIds: doc.skills.map(String),
      deadlineHasTime: doc.deadlineHasTime,
      batches: doc.batches,
      salary: doc.salary,
      experience: doc.experience,
      educationLevels: doc.educationLevels,
      responsibilities: doc.responsibilities,
      requirements: doc.requirements,
      qualifications: doc.qualifications,
      benefits: doc.benefits,
      government: doc.government,
      seo: doc.seo,
      officialSourceUrl: doc.attribution?.sourceUrl ?? null,
      submission: doc.submission ? String(doc.submission) : null,
    };
  },

  async update(id: string, input: AdminJobUpdateInput, actor: StaffActor, context?: RequestContextLite) {
    const doc = await Job.findById(id);
    if (!doc) throw ApiError.notFound('Job');
    const oldSlug = doc.slug;
    if (input.slug) assertJobSlugAvailable(input.slug);
    if (input.categoryId && input.categoryId !== String(doc.category) && !(await Category.exists({ _id: input.categoryId, isActive: true }))) {
      throw ApiError.badRequest('Choose an active job category.');
    }
    const company = input.companyId && input.companyId !== String(doc.company)
      ? await Company.findById(input.companyId).select('name').lean() : null;
    if (input.companyId && input.companyId !== String(doc.company) && !company) throw ApiError.badRequest('Choose an available company.');
    const locationIds = input.locationIds && [...new Set(input.locationIds.map((value) => value.toLowerCase()))];
    const skillIds = input.skillIds && [...new Set(input.skillIds.map((value) => value.toLowerCase()))];
    const existingLocations = new Set(doc.locations.map(String));
    const existingSkills = new Set(doc.skills.map(String));
    const newLocations = locationIds?.filter((value) => !existingLocations.has(value)) ?? [];
    const newSkills = skillIds?.filter((value) => !existingSkills.has(value)) ?? [];
    const [locations, skills] = await Promise.all([
      newLocations.length ? Location.countDocuments({ _id: { $in: newLocations } }) : 0,
      newSkills.length ? Skill.countDocuments({ _id: { $in: newSkills }, isActive: { $ne: false } }) : 0,
    ]);
    if (locations !== newLocations.length || skills !== newSkills.length) throw ApiError.badRequest('Choose available locations and skills.');
    const referenceFields: Record<string, string> = { companyId: 'company', categoryId: 'category', locationIds: 'locations', skillIds: 'skills' };
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(input)) {
      const field = key === 'officialSourceUrl' ? 'attribution.sourceUrl' : referenceFields[key] ?? key;
      const value = key === 'lastDateToApply' && raw ? new Date(raw as string)
        : key === 'locationIds' ? locationIds : key === 'skillIds' ? skillIds : raw;
      const current: unknown = doc.get(field);
      const currentComparable = current instanceof Date ? current.toISOString() : current ?? null;
      const nextComparable = value instanceof Date ? value.toISOString() : value ?? null;
      if (JSON.stringify(currentComparable) === JSON.stringify(nextComparable)) continue;
      before[key] = currentComparable;
      after[key] = nextComparable;
      doc.set(field, value);
    }
    if (Object.keys(after).length === 0) return this.get(id);
    const reviewed = doc.status === 'approved' && (env.REQUIRE_STAFF_JOB_REVIEW || doc.attribution?.sourceIdentifier?.startsWith('universal-ai:'));
    doc.$where = { status: doc.status, updatedAt: doc.updatedAt };
    if (reviewed) {
      before.status = doc.status;
      before.publishAt = doc.publishAt;
      doc.status = 'draft';
      doc.publishAt = null;
      after.status = doc.status;
      after.publishAt = null;
    }
    if (company) doc.companyName = company.name;
    if ('lastDateToApply' in after) {
      doc.deadlineHasTime = Boolean(doc.lastDateToApply);
      if (doc.publishAt && jobDeadlinePassed(doc.lastDateToApply, doc.deadlineHasTime, doc.publishAt)) {
        throw ApiError.conflict('The deadline must be after the scheduled publishing time.');
      }
    }
    doc.searchText = await searchTextFor({ ...doc.toObject(), jobSectorKey: doc.sector });
    // Editor information and duplicate keys follow every edit, so the keys never describe an older version of the listing.
    doc.set('attribution.editedBy', actor.id);
    doc.set('dedupe', await dedupeKeysForJob({ companyName: doc.companyName, title: doc.title, applyUrl: doc.applyUrl, locations: doc.locations as never }));
    try {
      await doc.save();
    } catch (error) {
      if (error instanceof Error && error.name === 'DocumentNotFoundError') throw ApiError.conflict('The job changed. Reload it before saving edits.');
      throw error;
    }
    if (oldSlug !== doc.slug) await recordSlugChange('job', oldSlug, doc.slug);
    await auditJob(actor, 'job.update', doc._id, { before, after }, context);
    return this.get(id);
  },

  /** Runs one lifecycle action. The permission for the action is checked by the controller before this runs. */
  async applyAction(id: string, { action, reason, publishAt }: AdminJobStatusInput, actor: StaffActor, context?: RequestContextLite) {
    const doc = await Job.findById(id);
    if (!doc) throw ApiError.notFound('Job');
    assertTransition(action, doc.status);
    const requiresReview = env.REQUIRE_STAFF_JOB_REVIEW || doc.attribution?.sourceIdentifier?.startsWith('universal-ai:');
    if (requiresReview && (action === 'publish' || action === 'schedule') && (doc.status === 'draft' || doc.status === 'pending_review')) {
      throw ApiError.conflict('Complete job review before publication.');
    }
    if (action === 'cancel_schedule' && !doc.publishAt) throw ApiError.conflict('This job has no scheduled publishing time.');
    const now = new Date();
    const scheduledAt = action === 'schedule' && publishAt ? new Date(publishAt) : null;
    if (scheduledAt && scheduledAt <= now) throw ApiError.conflict('Choose a future publishing time.');
    if (action === 'publish' && jobDeadlinePassed(doc.lastDateToApply, doc.deadlineHasTime, now)) {
      throw ApiError.conflict('The application deadline has passed. Set a future deadline or clear it before publishing.');
    }
    if (scheduledAt && jobDeadlinePassed(doc.lastDateToApply, doc.deadlineHasTime, scheduledAt)) {
      throw ApiError.conflict('The job would have expired by its publishing time.');
    }
    if (action === 'publish' || action === 'schedule') {
      if (!(doc.applyMethod === 'email' ? doc.applyEmail : doc.applyUrl)) throw ApiError.conflict('Add an application method before publishing.');
      if (!(await Company.exists({ _id: doc.company }))) throw ApiError.conflict('Restore the associated company before publishing.');
    }
    const status = JOB_TRANSITIONS[action].to ?? doc.status;
    const change = await Job.updateOne({ _id: doc._id, status: doc.status, updatedAt: doc.updatedAt }, {
      $set: {
        status, publishAt: scheduledAt,
        ...(action === 'publish' && !doc.postedAt && { postedAt: now }),
        ...(action === 'archive' && { archivedAt: now }),
        ...(action === 'restore' && { archivedAt: null }),
      },
    }, { runValidators: true });
    if (!change.matchedCount) throw ApiError.conflict('The job changed while you were working. Refresh and try again.');
    await auditJob(actor, `job.${action}`, doc._id, {
      before: { status: doc.status, ...(doc.publishAt && { publishAt: doc.publishAt }) },
      after: { status, ...((doc.publishAt || scheduledAt) && { publishAt: scheduledAt }), ...(action === 'reject' && { reason }) },
    }, context);
    return this.get(id);
  },

  /** Applies one action to many jobs. Each job succeeds or fails on its own, and the result lists both. */
  async bulk(input: AdminJobBulkInput, actor: StaffActor, context?: RequestContextLite) {
    const updated: string[] = [];
    const failed: { id: string; reason: string }[] = [];
    for (const id of new Set(input.ids)) {
      try {
        if (input.action === 'assign_category') {
          await this.update(id, { categoryId: input.categoryId }, actor, context);
        } else if (input.action === 'update_deadline') {
          await this.update(id, { lastDateToApply: input.lastDateToApply }, actor, context);
        } else {
          await this.applyAction(id, { action: input.action }, actor, context);
        }
        updated.push(id);
      } catch (err) {
        failed.push({ id, reason: err instanceof ApiError ? err.message : 'This job could not be updated.' });
      }
    }
    return { updated, failed };
  },

  async setFeatured(id: string, featured: boolean, actor: StaffActor, context?: RequestContextLite) {
    const doc = await Job.findById(id);
    if (!doc) throw ApiError.notFound('Job');
    if (doc.isFeatured === featured) return this.get(id);
    const before = doc.isFeatured;
    doc.isFeatured = featured;
    await doc.save();
    await auditJob(actor, 'job.feature', doc._id, { before: { featured: before }, after: { featured } }, context);
    return this.get(id);
  },

  /** Copies a job as an unpublished draft with a new slug and cleared counters. Nothing goes live from a copy. */
  async duplicate(id: string, actor: StaffActor, context?: RequestContextLite) {
    const src = await Job.findById(id).lean<JobCopySource>();
    if (!src) throw ApiError.notFound('Job');
    const title = `Copy of ${src.title}`.slice(0, 150);
    const fields = Object.fromEntries(Object.entries(src).filter(([key]) => !COPY_OMIT.has(key)));
    const copy = await Job.create({
      ...fields,
      title,
      slug: newJobSlug(title, src.companyName),
      status: 'draft',
      postedAt: null,
      source: 'admin',
      submission: null,
      isFeatured: false,
      stats: { views: 0, applyClicks: 0, saves: 0 },
      createdBy: { kind: 'Admin', id: actor.id },
      searchText: await searchTextFor({ ...src, title, jobSectorKey: src.sector }),
    });
    await auditJob(actor, 'job.duplicate', copy._id, { before: { sourceId: String(id) }, after: { status: 'draft' } }, context);
    return this.get(String(copy._id));
  },
};
