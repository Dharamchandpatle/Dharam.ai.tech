import type {
  CategoryDTO,
  CompanyDTO,
  CompanySummaryDTO,
  JobDetailDTO,
  JobListItemDTO,
  LocationDTO,
} from '@jobsetu/shared';
import type { ICategory, ICompany, IJob, ILocation, ISkill } from '../models';
import { lifecycleOf } from './job-lifecycle';

/**
 * Lean documents → public DTOs. Mapping explicitly (rather than `toJSON`) guarantees internal
 * fields (createdBy, stats, soft-delete flags, submission refs) never leak to the client.
 */

type WithId<T> = T & { _id: { toString(): string } };
type LeanCompany = WithId<ICompany>;
type LeanRef<T> = WithId<T> | null | undefined;

export type PopulatedJob = WithId<
  Omit<IJob, 'company' | 'category' | 'locations' | 'skills'> & {
    company: LeanCompany;
    category: LeanRef<ICategory>;
    locations: WithId<ILocation>[];
    skills: WithId<ISkill>[];
  }
>;

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

export function toCompanySummary(c: LeanCompany): CompanySummaryDTO {
  return {
    id: c._id.toString(),
    name: c.name,
    slug: c.slug,
    logoUrl: c.logo?.url ?? null,
    type: c.type,
    isVerified: Boolean(c.isVerified),
  };
}

export function toCompany(c: LeanCompany, openJobs = 0): CompanyDTO {
  return {
    ...toCompanySummary(c),
    isFeatured: Boolean(c.isFeatured),
    website: c.website ?? null,
    description: c.description ?? null,
    industry: c.industry ?? null,
    size: (c.size as CompanyDTO['size']) ?? null,
    headquarters: c.headquarters ?? null,
    foundedYear: c.foundedYear ?? null,
    openJobs,
    careersUrl: c.careersUrl ?? null,
    coverUrl: c.cover?.url ?? null,
    officeLocations: c.officeLocations ?? [],
    seo: c.seo ? { metaTitle: c.seo.metaTitle ?? null, metaDescription: c.seo.metaDescription ?? null } : null,
  };
}

export function toCategory(c: WithId<ICategory>, openJobs = 0): CategoryDTO {
  return {
    id: c._id.toString(),
    name: c.name,
    slug: c.slug,
    description: c.description ?? null,
    icon: c.icon ?? null,
    openJobs,
  };
}

export function toLocation(l: WithId<ILocation>, openJobs = 0): LocationDTO {
  return {
    id: l._id.toString(),
    name: l.name,
    slug: l.slug,
    state: l.state ?? null,
    type: l.type,
    isPopular: Boolean(l.isPopular),
    openJobs,
  };
}

export function toJobListItem(j: PopulatedJob): JobListItemDTO {
  return {
    id: j._id.toString(),
    slug: j.slug,
    title: j.title,
    company: toCompanySummary(j.company),
    category: j.category
      ? { id: j.category._id.toString(), name: j.category.name, slug: j.category.slug }
      : null,
    locations: (j.locations ?? []).map((l) => ({ id: l._id.toString(), name: l.name, slug: l.slug, country: l.country, type: l.type })),
    jobType: j.jobType,
    workMode: j.workMode,
    experienceLevel: j.experienceLevel,
    experience: { min: j.experience?.min ?? 0, max: j.experience?.max ?? null },
    sector: j.sector,
    salary: {
      min: j.salary?.isDisclosed ? (j.salary.min ?? null) : null,
      max: j.salary?.isDisclosed ? (j.salary.max ?? null) : null,
      currency: j.salary?.currency ?? 'INR',
      period: j.salary?.period ?? 'year',
      isDisclosed: Boolean(j.salary?.isDisclosed),
    },
    skills: (j.skills ?? []).map((s) => ({ id: s._id.toString(), name: s.name, slug: s.slug })),
    batches: j.batches ?? [],
    educationLevels: j.educationLevels ?? [],
    isFeatured: Boolean(j.isFeatured),
    isUrgent: Boolean(j.isUrgent),
    isRecruitmentDrive: Boolean(j.isRecruitmentDrive),
    postedAt: iso(j.postedAt ?? j.createdAt) as string,
    lastDateToApply: iso(j.lastDateToApply),
  };
}

export function toJobDetail(j: PopulatedJob, companyOpenJobs: number): JobDetailDTO {
  const g = j.government;
  return {
    ...toJobListItem(j),
    status: j.status,
    lifecycle: lifecycleOf({ status: j.status, postedAt: j.postedAt, lastDateToApply: j.lastDateToApply, company: j.company }),
    preferredSkills: ((j as unknown as { preferredSkills?: { _id: { toString(): string }; name: string; slug: string }[] }).preferredSkills ?? []).map(
      (s) => ({ id: s._id.toString(), name: s.name, slug: s.slug }),
    ),
    company: toCompany(j.company, companyOpenJobs),
    description: j.description,
    responsibilities: j.responsibilities ?? [],
    requirements: j.requirements ?? [],
    benefits: j.benefits ?? [],
    qualifications: j.qualifications ?? [],
    applyMethod: j.applyMethod,
    applyUrl: j.applyMethod === 'external' ? (j.applyUrl ?? null) : null,
    applyEmail: j.applyMethod === 'email' ? (j.applyEmail ?? null) : null,
    openings: j.openings ?? null,
    government: g
      ? {
          department: g.department ?? null,
          advertisementNumber: g.advertisementNumber ?? null,
          totalVacancies: g.totalVacancies ?? null,
          applicationFee: g.applicationFee ?? null,
          ageLimit: g.ageLimit ?? null,
          selectionProcess: g.selectionProcess ?? [],
          officialNotificationUrl: g.officialNotificationUrl ?? null,
        }
      : null,
    drive: j.isRecruitmentDrive
      ? { date: iso(j.drive?.date), venue: j.drive?.venue ?? null }
      : null,
    tags: j.tags ?? [],
    views: j.stats?.views ?? 0,
    seo: j.seo ? { metaTitle: j.seo.metaTitle ?? null, metaDescription: j.seo.metaDescription ?? null, socialImage: j.seo.socialImage ?? null } : null,
    officialSourceUrl: j.attribution?.sourceUrl ?? null,
  };
}
