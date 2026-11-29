import {
  EDUCATION_LEVEL_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  JOB_SECTOR_LABELS,
  JOB_TYPE_LABELS,
  WORK_MODE_LABELS,
  type FacetOption,
  type JobFacetKey,
  type JobFacets,
} from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { jobRepository, type GroupRow } from '../repositories/job.repository';
import { taxonomyRepository } from '../repositories/taxonomy.repository';
import { slugify } from '../utils/strings';
import { combineFilter, type BuiltJobFilter, type FacetDimension } from './job-filter';

/** How many options each group returns. Long lists (companies, skills) keep the most-used choices. */
const LIMITS: Record<JobFacetKey | 'verified', number> = {
  jobType: 10,
  workMode: 5,
  experienceLevel: 5,
  sector: 8,
  education: 8,
  batch: 10,
  category: 40,
  skill: 60,
  company: 50,
  location: 60,
  state: 40,
  industry: 40,
  verified: 1,
};

const byCountThenLabel = (a: FacetOption, b: FacetOption) => b.count - a.count || a.label.localeCompare(b.label);

/** Enum groups: the value is the enum string, the label comes from the shared label map. */
function enumOptions(rows: GroupRow[], labels: Record<string, string>, limit: number): FacetOption[] {
  return rows
    .map((r) => ({ value: String(r.key), label: labels[String(r.key)] ?? String(r.key), count: r.ids.length }))
    .sort(byCountThenLabel)
    .slice(0, limit);
}

/** Reference groups (category, skill, location, company): value is the slug, label is the display name. */
function refOptions(
  rows: GroupRow[],
  names: Map<string, { name: string; slug: string }>,
  limit: number,
): FacetOption[] {
  return rows
    .map((r) => {
      const ref = names.get(String(r.key));
      return ref ? { value: ref.slug, label: ref.name, count: r.ids.length } : null;
    })
    .filter((o): o is FacetOption => o !== null)
    .sort(byCountThenLabel)
    .slice(0, limit);
}

/**
 * Counts every filter group against the real matching jobs. Each group is counted with its own filter removed, so an
 * option that is not selected shows how many jobs it would add. Derived groups (state, industry) are unions of the
 * job ids in their member cities or companies, so a job in two Karnataka cities counts once for Karnataka.
 */
export async function computeFacets(built: BuiltJobFilter): Promise<JobFacets> {
  const group = (dim: FacetDimension, field: string, unwind = false) =>
    jobRepository.groupIds(combineFilter(built, dim), field, unwind);

  const verifiedIds = await taxonomyRepository.verifiedCompanyIds();

  const [
    jobType,
    workMode,
    experienceLevel,
    sector,
    education,
    batch,
    category,
    skill,
    company,
    location,
    locationsForState,
    companyForIndustry,
    featuredCount,
    driveCount,
    verifiedCount,
  ] = await Promise.all([
    group('jobType', 'jobType'),
    group('workMode', 'workMode'),
    group('experienceLevel', 'experienceLevel'),
    group('sector', 'sector'),
    group('education', 'educationLevels', true),
    group('batch', 'batches', true),
    group('category', 'category'),
    group('skill', 'skills', true),
    group('company', 'company'),
    group('location', 'locations', true),
    group('state', 'locations', true),
    group('industry', 'company'),
    jobRepository.count({ $and: [combineFilter(built, 'featured'), { isFeatured: true }] }),
    jobRepository.count({ $and: [combineFilter(built, 'drive'), { isRecruitmentDrive: true }] }),
    // Verified count: this group's companies are all verified, so the filter is the verified-company set itself.
    verifiedIds.length
      ? jobRepository.count({ $and: [combineFilter(built, 'verified'), { company: { $in: verifiedIds } }] })
      : Promise.resolve(0),
  ]);

  // Resolve names once for every referenced id, so each group labels from the same map.
  const categoryNames = await taxonomyRepository.namesById('category', category.map((r) => r.key as Types.ObjectId));
  const skillNames = await taxonomyRepository.namesById('skill', skill.map((r) => r.key as Types.ObjectId));
  const locationIds = [...location, ...locationsForState].map((r) => r.key as Types.ObjectId);
  const locationNames = await taxonomyRepository.namesById('location', locationIds);
  const companyIds = [...company, ...companyForIndustry].map((r) => r.key as Types.ObjectId);
  const companyNames = await taxonomyRepository.namesById('company', companyIds);

  // State: union of the job ids across each state's cities.
  const stateSets = new Map<string, { name: string; slug: string; ids: Set<string> }>();
  for (const row of locationsForState) {
    const info = locationNames.get(String(row.key));
    if (!info?.state) continue;
    const slug = slugify(info.state);
    const entry = stateSets.get(slug) ?? { name: info.state, slug, ids: new Set<string>() };
    row.ids.forEach((id) => entry.ids.add(String(id)));
    stateSets.set(slug, entry);
  }
  const states: FacetOption[] = [...stateSets.values()]
    .map((s) => ({ value: s.slug, label: s.name, count: s.ids.size }))
    .sort(byCountThenLabel)
    .slice(0, LIMITS.state);

  // Industry: union of the job ids across companies in each industry.
  const industrySets = new Map<string, { name: string; ids: Set<string> }>();
  for (const row of companyForIndustry) {
    const info = companyNames.get(String(row.key));
    if (!info?.industry) continue;
    const slug = slugify(info.industry);
    const entry = industrySets.get(slug) ?? { name: info.industry, ids: new Set<string>() };
    row.ids.forEach((id) => entry.ids.add(String(id)));
    industrySets.set(slug, entry);
  }
  const industries: FacetOption[] = [...industrySets.entries()]
    .map(([slug, s]) => ({ value: slug, label: s.name, count: s.ids.size }))
    .sort(byCountThenLabel)
    .slice(0, LIMITS.industry);

  const options: Record<JobFacetKey, FacetOption[]> = {
    category: refOptions(category, categoryNames, LIMITS.category),
    industry: industries,
    location: refOptions(location, locationNames, LIMITS.location),
    state: states,
    company: refOptions(company, companyNames, LIMITS.company),
    skill: refOptions(skill, skillNames, LIMITS.skill),
    education: enumOptions(education, EDUCATION_LEVEL_LABELS, LIMITS.education),
    batch: batch
      .map((r) => ({ value: String(r.key), label: String(r.key), count: r.ids.length }))
      .sort((a, b) => Number(b.value) - Number(a.value))
      .slice(0, LIMITS.batch),
    jobType: enumOptions(jobType, JOB_TYPE_LABELS, LIMITS.jobType),
    workMode: enumOptions(workMode, WORK_MODE_LABELS, LIMITS.workMode),
    experienceLevel: enumOptions(experienceLevel, EXPERIENCE_LEVEL_LABELS, LIMITS.experienceLevel),
    sector: enumOptions(sector, JOB_SECTOR_LABELS, LIMITS.sector),
  };

  return {
    options,
    verified: verifiedCount,
    featured: featuredCount,
    drive: driveCount,
  };
}
