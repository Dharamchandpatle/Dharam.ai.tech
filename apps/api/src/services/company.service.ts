import type {
  CompanyCreateInput,
  CompanyDetailDTO,
  CompanyDirectoryFacets,
  CompanyDirectoryQuery,
  CompanyDuplicateCandidateDTO,
  CompanyUpdateInput,
  JobListQuery,
  PaginationMeta,
} from '@jobsetu/shared';
import { jobListQuerySchema } from '@jobsetu/shared';
import type { QueryFilter, Types } from 'mongoose';
import { Company, Job, type ICompany } from '../models';
import { companyRepository } from '../repositories/company.repository';
import { jobRepository, publicJobFilter, startOfTodayIST } from '../repositories/job.repository';
import { ApiError } from '../utils/api-error';
import { companyNameKey, websiteHost } from '../utils/company-identity';
import { buildPagination, skipFor } from '../utils/pagination';
import { escapeRegex, slugify } from '../utils/strings';
import { recordSlugChange } from './seo/redirects';
import { recordAudit, type AuditEntry } from './audit.service';
import { buildJobFilter, combineFilter } from './job-filter';
import { computeFacets } from './job-facets';
import { resolvers } from './job.service';
import { toCompany } from './mappers';
import { withRequestLeases } from './request-lease.service';

const DAY_MS = 24 * 60 * 60 * 1000;
type Actor = AuditEntry['actor'];
type Context = AuditEntry['context'];

/** The job-side part of a directory query, in the shape the job filter builder reads. */
function jobQueryFrom(q: CompanyDirectoryQuery): JobListQuery {
  return jobListQuerySchema.parse({
    category: q.category,
    location: q.location,
    batch: q.batch,
    jobType: q.jobType,
    salaryMin: q.salaryMin,
    salaryMax: q.salaryMax,
    limit: 1,
  });
}

/** True when the directory is narrowed by job-side filters, so only companies with matching listings can appear. */
function jobFiltersApplied(q: CompanyDirectoryQuery): boolean {
  return Boolean(
    q.category?.length || q.location?.length || q.batch?.length || q.jobType?.length || q.salaryMin !== undefined || q.salaryMax !== undefined,
  );
}

/** Counts per value, labelled with the value itself. Used for company-side facets. */
function tally(values: (string | null | undefined)[]): { value: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].map(([value, count]) => ({ value, label: value, count }));
}

export const companyService = {
  /**
   * Company directory. When job filters are set, a company appears only if it has open listings matching them, and its
   * job count is the count under those same filters. Without job filters, counts cover all open listings.
   */
  async directory(query: CompanyDirectoryQuery) {
    const now = new Date();
    const built = await buildJobFilter(jobQueryFrom(query), resolvers, now);
    const openGroups = await jobRepository.groupIds(combineFilter(built), 'company', false);
    const openBy = new Map(openGroups.map((g) => [String(g.key), g.ids.length]));

    const filter: QueryFilter<ICompany> = {};
    if (query.q) filter.name = { $regex: escapeRegex(query.q), $options: 'i' };
    if (query.type) filter.type = query.type;
    if (query.verified) filter.isVerified = true;
    if (query.industry?.length) filter._id = { $in: await resolvers.companyIdsByIndustry(query.industry) };
    if (jobFiltersApplied(query) || query.hasOpenJobs) {
      const withOpen = [...openBy.keys()].map((id) => id as unknown as Types.ObjectId);
      const existing = (filter._id as { $in: Types.ObjectId[] } | undefined)?.$in;
      filter._id = { $in: existing ? existing.filter((id) => openBy.has(String(id))) : withOpen };
    }

    const companies = await companyRepository.findAllMatching(filter);
    const rows = companies
      .map((c) => ({ company: c, openJobs: openBy.get(String(c._id)) ?? 0 }))
      .filter((r) => !query.hasOpenJobs || r.openJobs > 0);

    // Name order by default when no job filter is set, so the list is stable; open-job order otherwise.
    const byName = query.sort === 'name' || (!query.sort && !jobFiltersApplied(query) && !query.hasOpenJobs);
    const featured = query.sort === 'featured';
    rows.sort((a, b) => (featured ? Number(Boolean(b.company.isFeatured)) - Number(Boolean(a.company.isFeatured)) : 0) ||
      (byName ? 0 : b.openJobs - a.openJobs) || a.company.name.localeCompare(b.company.name));

    const offset = skipFor(query.page, query.limit);
    const page = rows.slice(offset, offset + query.limit);
    const pagination: PaginationMeta = buildPagination(query.page, query.limit, rows.length);

    const jobFacets = await computeFacets(built);
    const industryLabels = new Map(rows.filter((r) => r.company.industry).map((r) => [slugify(r.company.industry!), r.company.industry!]));
    const facets: CompanyDirectoryFacets = {
      industries: tally(rows.map((r) => (r.company.industry ? slugify(r.company.industry) : null))).map((o) => ({
        value: o.value,
        label: industryLabels.get(o.value) ?? o.value,
        count: o.count,
      })),
      types: tally(rows.map((r) => r.company.type)),
      categories: jobFacets.options.category,
      locations: jobFacets.options.location,
      batches: jobFacets.options.batch,
    };

    return {
      items: page.map((r) => toCompany(r.company as never, r.openJobs)),
      pagination,
      facets,
    };
  },

  /** Company profile with hiring figures, all taken from its open listings. Nothing here is estimated. */
  async detail(slug: string): Promise<CompanyDetailDTO> {
    const company = await companyRepository.findBySlug(slug);
    if (!company) throw ApiError.notFound('Company');
    const now = new Date();
    const built = await buildJobFilter(jobListQuerySchema.parse({ company: slug, limit: 1 }), resolvers, now);
    const filter = combineFilter(built);
    const today = startOfTodayIST(now);
    const [openJobs, newThisWeek, closingSoon, walkInDrives, salary, facets] = await Promise.all([
      jobRepository.count(filter),
      jobRepository.count({ $and: [filter, { postedAt: { $gte: new Date(now.getTime() - 7 * DAY_MS) } }] }),
      jobRepository.count({ $and: [filter, { lastDateToApply: { $gte: today, $lte: new Date(today.getTime() + 7 * DAY_MS) } }] }),
      jobRepository.count({ $and: [filter, { isRecruitmentDrive: true }] }),
      jobRepository.salaryRange(filter),
      computeFacets(built),
    ]);
    const social = company.socialLinks ?? {};
    return {
      ...toCompany(company as never, openJobs),
      socialLinks: { linkedin: social.linkedin ?? null, twitter: social.twitter ?? null,
        ...(social.officialProfile && { officialProfile: social.officialProfile }) },
      stats: {
        openJobs,
        newThisWeek,
        closingSoon,
        walkInDrives,
        salaryDisclosedCount: salary.disclosed,
        salaryMinAnnual: salary.min,
        salaryMaxAnnual: salary.max,
      },
      locations: facets.options.location,
      categories: facets.options.category,
      jobTypes: facets.options.jobType,
      batches: facets.options.batch,
    };
  },

  /** Possible duplicates of a name or website. Keys are compared and reported; records are never merged automatically. */
  async findDuplicates(input: { name: string; website?: string | null }, excludeId?: string): Promise<CompanyDuplicateCandidateDTO[]> {
    const key = companyNameKey(input.name);
    const host = websiteHost(input.website);
    const all = await companyRepository.findAllBasics();
    const out: CompanyDuplicateCandidateDTO[] = [];
    for (const c of all) {
      if (excludeId && String(c._id) === excludeId) continue;
      const sameName = key.length > 0 && companyNameKey(c.name) === key;
      const sameSite = host !== null && websiteHost(c.website ?? null) === host;
      if (sameName || sameSite) {
        out.push({ id: String(c._id), name: c.name, slug: c.slug, website: c.website ?? null, reason: sameName ? 'same-name' : 'same-website' });
      }
    }
    return out;
  },

  /** Admin: active companies with their open-listing counts, filtered by name. */
  async adminList(q: string | undefined, page: number, limit: number, verified?: boolean, featured?: boolean, archived = false) {
    const filter: QueryFilter<ICompany> = q ? { name: { $regex: escapeRegex(q), $options: 'i' } } : {};
    filter.isDeleted = archived;
    if (verified !== undefined) filter.isVerified = verified;
    if (featured !== undefined) filter.isFeatured = featured ? true : { $ne: true };
    const { rows, total } = await companyRepository.findAdminPage(filter, skipFor(page, limit), limit);
    const ids = rows.map((row) => row._id);
    const [counts, history] = rows.length ? await Promise.all([
      jobRepository.countOpenBy('company', undefined, { company: { $in: ids } }),
      Job.aggregate<{ _id: Types.ObjectId; count: number }>([
        { $match: { company: { $in: ids }, postedAt: { $type: 'date' } } },
        { $group: { _id: '$company', count: { $sum: 1 } } },
      ]),
    ]) : [new Map<string, number>(), []];
    const publishedCounts = new Map(history.map((row) => [String(row._id), row.count]));
    return {
      items: rows.map((c) => ({ ...toCompany(c as never, counts.get(String(c._id)) ?? 0), archived: c.isDeleted, historicalJobs: publishedCounts.get(String(c._id)) ?? 0 })),
      pagination: buildPagination(page, limit, total),
    };
  },

  async adminGet(id: string) {
    const c = await companyRepository.findById(id);
    if (!c) throw ApiError.notFound('Company');
    const openJobs = await jobRepository.count({ ...publicJobFilter(), company: c._id });
    return { ...toCompany(c.toObject() as never, openJobs), socialLinks: c.socialLinks ?? {} };
  },

  /** Admin: create. Stops on possible duplicates unless the caller confirms they are different companies. */
  async create(input: CompanyCreateInput, actor: Actor, context: Context, id?: Types.ObjectId) {
    const slug = input.slug ?? slugify(input.name);
    const host = websiteHost(input.website);
    return withRequestLeases('admin.company.create', [
      ['name', companyNameKey(input.name) || input.name.toLowerCase()], ['slug', slug],
      ...(host ? [['website', host]] : []),
    ], async () => {
      const duplicates = await this.findDuplicates({ name: input.name, website: input.website ?? null });
      if (duplicates.length && !input.confirmNotDuplicate) {
        throw new ApiError(
          409,
          'CONFLICT',
          'A company with this name or website may already exist.',
          duplicates.map((d) => ({ path: 'name', message: `Possible duplicate: ${d.name} (${d.reason === 'same-name' ? 'same name' : 'same website'})` })),
        );
      }
      if (await companyRepository.findBySlug(slug)) throw ApiError.conflict('A company with this URL slug already exists.');
      const { confirmNotDuplicate: _confirmed, logoUrl, coverUrl, ...rest } = input;
      const doc = await companyRepository.create({
        ...(id && { _id: id }),
        ...rest,
        slug,
        logo: logoUrl ? { url: logoUrl, publicId: `external:${slug}` } : null,
        cover: coverUrl ? { url: coverUrl, publicId: `cover:${slug}` } : null,
      } as Partial<ICompany>);
      await recordAudit({ actor, action: 'company.create', resource: { type: 'Company', id: doc._id }, changes: { after: { ...rest, slug, logoUrl, coverUrl } }, context });
      return toCompany(doc.toObject() as never, 0);
    }, 'A matching company is already being saved. Wait before trying again.');
  },

  /** Admin: partial update. Verification changes are authorised by the route, not here. */
  async update(id: string, input: CompanyUpdateInput, actor: Actor, context: Context) {
    const doc = await companyRepository.findById(id);
    if (!doc) throw ApiError.notFound('Company');
    const before = doc.toObject() as unknown as Record<string, unknown>;
    if (input.name !== undefined || input.website !== undefined) {
      const dup = await this.findDuplicates({ name: input.name ?? doc.name, website: input.website ?? doc.website ?? null }, id);
      if (dup.length && !input.confirmNotDuplicate) {
        throw new ApiError(409, 'CONFLICT', 'Another company has this name or website.', dup.map((d) => ({ path: 'name', message: `Possible duplicate: ${d.name}` })));
      }
    }
    const { confirmNotDuplicate: _confirmed, logoUrl, coverUrl, socialLinks, ...rest } = input;
    Object.assign(doc, rest);
    if (socialLinks !== undefined) doc.set('socialLinks', { ...(doc.toObject().socialLinks ?? {}), ...socialLinks });
    if (logoUrl !== undefined) doc.logo = logoUrl ? { url: logoUrl, publicId: `external:${doc.slug}` } : null;
    if (coverUrl !== undefined) doc.cover = coverUrl ? { url: coverUrl, publicId: `cover:${doc.slug}` } : null;
    await doc.save();
    // A changed slug keeps the old address working through a permanent redirect.
    const previousSlug = String(before.slug ?? '');
    if (previousSlug && previousSlug !== doc.slug) await recordSlugChange('company', previousSlug, doc.slug);

    const after = doc.toObject() as unknown as Record<string, unknown>;
    const changed = [...Object.keys(rest), ...(logoUrl !== undefined ? ['logo'] : []), ...(coverUrl !== undefined ? ['cover'] : []),
      ...(socialLinks !== undefined ? ['socialLinks'] : [])].filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    await recordAudit({
      actor,
      action: 'company.update',
      resource: { type: 'Company', id: doc._id },
      changes: {
        before: Object.fromEntries(changed.map((k) => [k, before[k]])),
        after: Object.fromEntries(changed.map((k) => [k, after[k]])),
      },
      context,
    });
    const openJobs = await jobRepository.count({ ...publicJobFilter(), company: doc._id });
    return toCompany(doc.toObject() as never, openJobs);
  },

  /** Admin: soft delete. Refused while the company has open listings, so no live job loses its employer. */
  async remove(id: string, actor: Actor, context: Context) {
    const doc = await companyRepository.findById(id);
    if (!doc) throw ApiError.notFound('Company');
    const open = await jobRepository.count({ company: doc._id, $or: [publicJobFilter(), { publishAt: { $type: 'date' } }] });
    if (open > 0) throw ApiError.conflict(`This company has ${open} open or scheduled job${open === 1 ? '' : 's'}. Close, unschedule or move them before archiving.`);
    await doc.softDelete(actor.id ?? null);
    await recordAudit({ actor, action: 'company.delete', resource: { type: 'Company', id: doc._id }, context });
  },

  async restore(id: string, actor: Actor, context: Context) {
    const doc = await Company.findOne({ _id: id, isDeleted: true });
    if (!doc) throw ApiError.notFound('Archived company');
    if (await Company.exists({ slug: doc.slug })) throw ApiError.conflict('An active company already uses this profile URL.');
    await doc.restore();
    await recordAudit({ actor, action: 'company.restore', resource: { type: 'Company', id: doc._id }, context });
    return this.adminGet(id);
  },
};
