import type {
  JobDetailDTO,
  JobEventSource,
  JobListItemDTO,
  JobListQuery,
  JobReportInput,
  JobsPaginatedMeta,
  RelatedJobsDTO,
} from '@jobsetu/shared';
import { logger } from '../config/logger';
import { Article, Company, Report } from '../models';
import { jobRepository, detailJobFilter, publicJobFilter, type JobFilter, type JobSortSpec } from '../repositories/job.repository';
import { jobEventRepository } from '../repositories/job-event.repository';
import { Types } from 'mongoose';
import { taxonomyRepository } from '../repositories/taxonomy.repository';
import { ApiError } from '../utils/api-error';
import { buildPagination, skipFor } from '../utils/pagination';
import { toJobDetail, toJobListItem, type PopulatedJob } from './mappers';
import { historyService } from './saved-job.service';
import { buildJobFilter, combineFilter, type FilterResolvers } from './job-filter';
import { computeFacets } from './job-facets';

/** Taxonomy lookups for the filter builder. Unknown slugs resolve to nothing, so they match nothing. */
export const resolvers: FilterResolvers = {
  categoryIds: (slugs) => taxonomyRepository.categoryIds(slugs),
  companyIds: (slugs) => taxonomyRepository.companyIds(slugs),
  skillIds: (slugs) => taxonomyRepository.skillIds(slugs),
  locationIds: (slugs) => taxonomyRepository.locationIds(slugs),
  locationIdsByState: (slugs) => taxonomyRepository.locationIdsByState(slugs),
  companyIdsByIndustry: (slugs) => taxonomyRepository.companyIdsByIndustry(slugs),
  verifiedCompanyIds: () => taxonomyRepository.verifiedCompanyIds(),
};

/**
 * Sort order for each option. Every order ends in a unique id, so pages never overlap or skip.
 * Views read the counter at stats.views, which is where the detail endpoint increments it.
 */
function buildSort(query: JobListQuery): { sort: JobSortSpec; withScore: boolean } {
  const sort = query.sort ?? (query.q ? 'relevance' : 'recent');
  switch (sort) {
    case 'relevance':
      return query.q
        ? { sort: { score: { $meta: 'textScore' }, postedAt: -1, _id: -1 }, withScore: true }
        : { sort: { isFeatured: -1, postedAt: -1, _id: -1 }, withScore: false };
    case 'salary_desc':
      return { sort: { 'salary.annualMax': -1, postedAt: -1, _id: -1 }, withScore: false };
    case 'deadline':
      return { sort: { lastDateToApply: 1, postedAt: -1, _id: -1 }, withScore: false };
    case 'views':
      return { sort: { 'stats.views': -1, postedAt: -1, _id: -1 }, withScore: false };
    case 'updated':
      return { sort: { updatedAt: -1, _id: -1 }, withScore: false };
    case 'recent':
    default:
      return { sort: { postedAt: -1, _id: -1 }, withScore: false };
  }
}

export const jobService = {
  /**
   * One request returns the page, its total and the facet counts. All three come from the same filter, so the
   * counts and the total always agree.
   */
  async list(query: JobListQuery): Promise<{ items: JobListItemDTO[]; pagination: JobsPaginatedMeta["pagination"]; facets: JobsPaginatedMeta["facets"] }> {
    const now = new Date();
    const built = await buildJobFilter(query, resolvers, now);
    const filter = combineFilter(built);
    const { sort, withScore } = buildSort(query);
    const skip = skipFor(query.page, query.limit);
    const [docs, total, facets] = await Promise.all([
      jobRepository.findMany(filter, sort, skip, query.limit, withScore),
      jobRepository.count(filter),
      computeFacets(built),
    ]);
    return {
      items: (docs as unknown as PopulatedJob[]).map(toJobListItem),
      pagination: buildPagination(query.page, query.limit, total),
      facets,
    };
  },

  /**
   * Full listing by its unique slug. Expired and closed listings stay reachable, with their status, so a link
   * shared last month explains why the job is gone instead of showing a generic 404.
   */
  async getBySlug(slug: string, viewerUserId?: string, source: JobEventSource = 'direct', countView = true): Promise<JobDetailDTO> {
    const doc = (await jobRepository.findOneDetailed(detailJobFilter(slug))) as unknown as PopulatedJob | null;
    if (!doc) throw ApiError.notFound('Job');

    const companyOpenJobs = await jobRepository.count({ ...publicJobFilter(), company: doc.company._id.toString() });

    if (countView) jobRepository
      .incrementStat(doc._id as never, 'views')
      .catch((err: unknown) => logger.warn({ err, slug }, 'Failed to record job view'));
    if (countView) jobEventRepository
      .record(doc._id as never, 'view', source)
      .catch((err: unknown) => logger.warn({ err, slug }, 'Failed to record job view event'));
    if (viewerUserId) {
      historyService
        .record(viewerUserId, { _id: doc._id as never, slug: doc.slug, title: doc.title, companyName: doc.companyName })
        .catch((err: unknown) => logger.warn({ err, slug }, 'Failed to record recently viewed'));
    }

    return toJobDetail(doc, companyOpenJobs);
  },

  /** Records an apply button click and returns the configured destination. */
  async registerApplyClick(slug: string, source: JobEventSource = 'direct') {
    const job = await jobRepository.findOneForApply({ ...publicJobFilter(), slug });
    if (!job) {
      const exists = await jobRepository.findOneForApply(detailJobFilter(slug));
      if (exists) throw ApiError.conflict('This job is no longer accepting applications.');
      throw ApiError.notFound('Job');
    }
    await jobRepository.incrementStat(job._id, 'applyClicks');
    await jobEventRepository
      .record(job._id, 'apply_click', source)
      .catch((err: unknown) => logger.warn({ err, slug }, 'Failed to record apply click event'));
    return {
      applyMethod: job.applyMethod,
      applyUrl: job.applyMethod === 'external' ? (job.applyUrl ?? null) : null,
      applyEmail: job.applyMethod === 'email' ? (job.applyEmail ?? null) : null,
    };
  },

  async externalApplyDestination(slug: string, source: JobEventSource) {
    const job = await jobRepository.findOneForApply({ ...publicJobFilter(), slug });
    if (job?.applyMethod !== 'external' || !job.applyUrl) throw ApiError.notFound('Application link');
    const destination = URL.canParse(job.applyUrl) ? new URL(job.applyUrl) : null;
    if (!destination || destination.protocol !== 'https:' || destination.username || destination.password) {
      throw ApiError.notFound('Application link');
    }
    await jobEventRepository.record(job._id, 'external_redirect', source)
      .catch((err: unknown) => logger.warn({ err, slug }, 'Failed to record external application redirect'));
    return destination.href;
  },

  /**
   * Files a report against a listing that anyone can see, including expired and closed ones, since those are the
   * listings people most often need to flag. The report goes to the moderation queue. It does not hide the listing.
   */
  async report(slug: string, input: JobReportInput, viewerUserId?: string, targetType: 'Job' | 'Company' | 'Article' = 'Job'): Promise<void> {
    const job = targetType === 'Company' ? await Company.exists({ slug }) : targetType === 'Article' ? await Article.exists({ slug, status: 'published', publishedAt: { $lte: new Date() } }) : await jobRepository.findOneForApply(detailJobFilter(slug));
    if (!job) throw ApiError.notFound(targetType);
    await Report.create({
      targetType,
      target: job._id,
      reason: input.reason,
      details: input.details || null,
      reporter: viewerUserId
        ? { kind: 'User', id: new Types.ObjectId(viewerUserId), email: null }
        : { kind: 'Guest', id: null, email: input.reporterEmail || null },
    });
  },

  /** Share and copy-link actions reported by the client. Only visible listings can be shared. */
  async recordShare(slug: string, type: 'share' | 'copy_link', source: JobEventSource) {
    const job = await jobRepository.findOneForApply(detailJobFilter(slug));
    if (!job) throw ApiError.notFound('Job');
    await jobEventRepository.record(job._id as Types.ObjectId, type, source);
  },

  /**
   * Related openings in four groups: same company, same category, same location, and similar skills. Each job appears
   * in one group only, so a listing never repeats across the sections.
   */
  async related(slug: string): Promise<RelatedJobsDTO> {
    const base = (await jobRepository.findOneDetailed(detailJobFilter(slug))) as unknown as PopulatedJob | null;
    if (!base) throw ApiError.notFound('Job');
    const seen: Types.ObjectId[] = [base._id as Types.ObjectId];
    const take = async (clause: JobFilter): Promise<JobListItemDTO[]> => {
      const docs = (await jobRepository.findMany(
        { ...publicJobFilter(), ...clause, _id: { $nin: seen } },
        { postedAt: -1, _id: -1 },
        0,
        4,
        false,
      )) as unknown as PopulatedJob[];
      docs.forEach((d) => seen.push(d._id as Types.ObjectId));
      return docs.map(toJobListItem);
    };
    const locationIds = (base.locations ?? []).map((l) => l._id.toString());
    const skillIds = (base.skills ?? []).map((s) => s._id.toString());
    const sameCompany = await take({ company: base.company._id.toString() });
    const sameCategory = base.category ? await take({ category: base.category._id.toString() }) : [];
    const sameLocation = locationIds.length ? await take({ locations: { $in: locationIds } }) : [];
    const similarSkills = skillIds.length ? await take({ skills: { $in: skillIds } }) : [];
    return { sameCompany, sameCategory, sameLocation, similarSkills };
  },

  /** Same category or overlapping skills, newest first. */
  async similar(slug: string, limit = 6): Promise<JobListItemDTO[]> {
    const base = await jobRepository.findOneDetailed({ ...publicJobFilter(), slug });
    if (!base) throw ApiError.notFound('Job');
    const or: JobFilter[] = [];
    if (base.category) or.push({ category: String((base.category as { _id: unknown })._id) });
    const skillIds = ((base.skills ?? []) as { _id: unknown }[]).map((s) => String(s._id));
    if (skillIds.length) or.push({ skills: { $in: skillIds } });
    if (!or.length) return [];
    const docs = await jobRepository.findMany(
      { ...publicJobFilter(), _id: { $ne: base._id }, $or: or },
      { postedAt: -1, _id: -1 },
      0,
      limit,
      false,
    );
    return (docs as unknown as PopulatedJob[]).map(toJobListItem);
  },

  expireOverdue: () => jobRepository.expireOverdue(),
};
