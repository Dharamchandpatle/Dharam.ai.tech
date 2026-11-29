import type { JobListQuery } from '@jobsetu/shared';
import type { FilterQuery, Types } from 'mongoose';
import type { IJob } from '../models';
import { publicJobFilter, startOfTodayIST } from '../repositories/job.repository';

export type JobFilter = FilterQuery<IJob>;

const DAY_MS = 24 * 60 * 60 * 1000;
const POSTED_WITHIN_DAYS = { '1d': 1, '3d': 3, '7d': 7, '30d': 30 } as const;
const DEADLINE_WITHIN_DAYS = { '3d': 3, '7d': 7, '14d': 14, '30d': 30 } as const;
/** Upper bound for open-ended ranges. Real experience is ≤ 50 years and real pay ≤ ₹10 crore. */
const RUPEE_CEILING = 100_000_000;
const YEARS_CEILING = 50;

/**
 * Filter groups that the facet engine counts. Each one can be left out when counting its own options, so an
 * unselected option still shows how many jobs it would add. Other clauses (ranges, dates) always apply.
 */
export const FACET_DIMENSIONS = [
  'category',
  'industry',
  'location',
  'state',
  'company',
  'skill',
  'education',
  'batch',
  'jobType',
  'workMode',
  'experienceLevel',
  'sector',
  'verified',
  'featured',
  'drive',
] as const;
export type FacetDimension = (typeof FACET_DIMENSIONS)[number];

/** Taxonomy lookups the builder needs. Injected so the builder stays pure and unit-testable. */
export interface FilterResolvers {
  categoryIds(slugs: string[]): Promise<Types.ObjectId[]>;
  companyIds(slugs: string[]): Promise<Types.ObjectId[]>;
  skillIds(slugs: string[]): Promise<Types.ObjectId[]>;
  locationIds(slugs: string[]): Promise<Types.ObjectId[]>;
  /** Every location in the given state slugs (`state=karnataka` → all Karnataka cities). */
  locationIdsByState(stateSlugs: string[]): Promise<Types.ObjectId[]>;
  /** Every company whose industry slugifies to one of the given slugs. */
  companyIdsByIndustry(industrySlugs: string[]): Promise<Types.ObjectId[]>;
  verifiedCompanyIds(): Promise<Types.ObjectId[]>;
}

export interface BuiltJobFilter {
  /** Always applies: published, not past deadline, plus the keyword text match when `q` is set. */
  base: JobFilter;
  /** Every clause keyed by dimension (facet groups) or by name (ranges and dates). */
  clauses: Partial<Record<FacetDimension | 'experience' | 'salary' | 'stipend' | 'posted' | 'deadline', JobFilter>>;
  /** Whether the query asks for listings that must have a deadline (deadline sort). */
  requiresDeadline: boolean;
}

/** Overlap rule for ranges: a listing matches when its own range touches the requested one. */
function experienceClause(min: number | undefined, max: number | undefined): JobFilter | undefined {
  if (min === undefined && max === undefined) return undefined;
  const lo = min ?? 0;
  const hi = max ?? YEARS_CEILING;
  // A listing with `experience.max: null` is open-ended ("10+ years") and overlaps any requested range above its min.
  return {
    'experience.min': { $lte: hi },
    $or: [{ 'experience.max': null }, { 'experience.max': { $gte: lo } }],
  };
}

function withUndisclosed(matching: JobFilter, include: boolean): JobFilter {
  if (!include) return matching;
  return { $or: [matching, { 'salary.isDisclosed': { $ne: true } }] };
}

function annualSalaryClause(min: number | undefined, max: number | undefined, includeUndisclosed: boolean): JobFilter | undefined {
  if (min === undefined && max === undefined) return undefined;
  const matching: JobFilter = {
    'salary.isDisclosed': true,
    'salary.annualMax': { $gte: min ?? 0 },
    'salary.annualMin': { $lte: max ?? RUPEE_CEILING },
  };
  return withUndisclosed(matching, includeUndisclosed);
}

function monthlyStipendClause(min: number | undefined, max: number | undefined, includeUndisclosed: boolean): JobFilter | undefined {
  if (min === undefined && max === undefined) return undefined;
  const matching: JobFilter = {
    'salary.period': 'month',
    'salary.isDisclosed': true,
    'salary.max': { $gte: min ?? 0 },
    'salary.min': { $lte: max ?? RUPEE_CEILING },
  };
  return withUndisclosed(matching, includeUndisclosed);
}

/**
 * Turns a validated query into MongoDB clauses. Multi-select lists match ANY value. Unknown slugs resolve to an
 * empty id list, which matches nothing: a filter the user asked for is never silently dropped.
 */
export async function buildJobFilter(query: JobListQuery, resolvers: FilterResolvers, now = new Date()): Promise<BuiltJobFilter> {
  const base: JobFilter = publicJobFilter(now);
  if (query.q) base.$text = { $search: query.q };

  const clauses: BuiltJobFilter['clauses'] = {};
  const inList = (field: string, values: (string | number)[]) => ({ [field]: { $in: values } }) as JobFilter;

  if (query.category?.length) clauses.category = { category: { $in: await resolvers.categoryIds(query.category) } };
  if (query.industry?.length) clauses.industry = { company: { $in: await resolvers.companyIdsByIndustry(query.industry) } };
  if (query.location?.length) clauses.location = { locations: { $in: await resolvers.locationIds(query.location) } };
  if (query.state?.length) clauses.state = { locations: { $in: await resolvers.locationIdsByState(query.state) } };
  if (query.company?.length) clauses.company = { company: { $in: await resolvers.companyIds(query.company) } };
  if (query.skill?.length) clauses.skill = { skills: { $in: await resolvers.skillIds(query.skill) } };

  if (query.education?.length) {
    // A listing that states no education requirement is included, because it does not exclude the candidate.
    clauses.education = {
      $or: [
        { educationLevels: { $in: query.education } },
        { educationLevels: { $size: 0 } },
        { educationLevels: { $exists: false } },
      ],
    };
  }
  if (query.batch?.length) clauses.batch = inList('batches', query.batch);
  if (query.jobType?.length) clauses.jobType = inList('jobType', query.jobType);
  if (query.workMode?.length) clauses.workMode = inList('workMode', query.workMode);
  if (query.experienceLevel?.length) clauses.experienceLevel = inList('experienceLevel', query.experienceLevel);
  if (query.sector?.length) clauses.sector = inList('sector', query.sector);

  if (query.verified) clauses.verified = { company: { $in: await resolvers.verifiedCompanyIds() } };
  if (query.featured) clauses.featured = { isFeatured: true };
  if (query.drive) clauses.drive = { isRecruitmentDrive: true };

  const experience = experienceClause(query.expMin, query.expMax);
  if (experience) clauses.experience = experience;

  const includeUndisclosed = Boolean(query.includeUndisclosed);
  const salary = annualSalaryClause(query.salaryMin, query.salaryMax, includeUndisclosed);
  if (salary) clauses.salary = salary;
  const stipend = monthlyStipendClause(query.stipendMin, query.stipendMax, includeUndisclosed);
  if (stipend) clauses.stipend = stipend;

  if (query.postedWithin) {
    clauses.posted = { postedAt: { $gte: new Date(now.getTime() - POSTED_WITHIN_DAYS[query.postedWithin] * DAY_MS) } };
  }
  if (query.deadlineWithin) {
    // The base filter already removes passed deadlines. Null deadlines fail `$lte`, so "closing within N" excludes them.
    const until = startOfTodayIST(now).getTime() + DEADLINE_WITHIN_DAYS[query.deadlineWithin] * DAY_MS;
    clauses.deadline = { lastDateToApply: { $lte: new Date(until) } };
  }

  return { base, clauses, requiresDeadline: query.sort === 'deadline' };
}

/** The list query: base AND every clause, plus the deadline requirement for the closing-soon sort. */
export function combineFilter(built: BuiltJobFilter, exclude?: FacetDimension): JobFilter {
  const parts: JobFilter[] = [built.base];
  for (const [key, clause] of Object.entries(built.clauses)) {
    if (clause && key !== exclude) parts.push(clause);
  }
  if (built.requiresDeadline) parts.push({ lastDateToApply: { $ne: null } });
  return parts.length === 1 ? parts[0]! : { $and: parts };
}
