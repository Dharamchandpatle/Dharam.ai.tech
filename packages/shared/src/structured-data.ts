import { BRAND } from './constants/brand';
import type { CompanyDetailDTO, JobDetailDTO } from './types/dto';

/** Schema.org employment types for each DharamAiTech job type. Apprenticeships have no exact match, so they are "OTHER". */
const EMPLOYMENT_TYPE: Record<JobDetailDTO['jobType'], string> = {
  full_time: 'FULL_TIME',
  part_time: 'PART_TIME',
  contract: 'CONTRACTOR',
  freelance: 'CONTRACTOR',
  internship: 'INTERN',
  apprenticeship: 'OTHER',
};

const UNIT: Record<string, string> = { year: 'YEAR', month: 'MONTH', hour: 'HOUR' };

/**
 * JobPosting markup from confirmed listing data only. Salary appears only when the employer disclosed it, the
 * deadline only when one is stated, and location only from listed cities. Nothing is inferred to fill a gap.
 */
export function jobPostingJsonLd(job: JobDetailDTO, url: string, mediaUrl = (path: string) => new URL(path, url).href): Record<string, unknown> {
  const salaryUnit = UNIT[job.salary.period];
  const baseSalary =
    job.salary.isDisclosed && salaryUnit && (job.salary.min !== null || job.salary.max !== null)
      ? {
          '@type': 'MonetaryAmount',
          currency: job.salary.currency,
          value: {
            '@type': 'QuantitativeValue',
            ...(job.salary.min !== null ? { minValue: job.salary.min } : {}),
            ...(job.salary.max !== null ? { maxValue: job.salary.max } : {}),
            unitText: salaryUnit,
          },
        }
      : undefined;

  return {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: job.description,
    datePosted: job.postedAt,
    ...(job.lastDateToApply ? { validThrough: job.lastDateToApply } : {}),
    employmentType: EMPLOYMENT_TYPE[job.jobType],
    hiringOrganization: {
      '@type': 'Organization',
      name: job.company.name,
      ...(job.company.website ? { sameAs: job.company.website } : {}),
      ...(job.company.logoUrl ? { logo: mediaUrl(job.company.logoUrl) } : {}),
    },
    ...(job.locations.length
      ? {
          jobLocation: job.locations.map((l) => ({
            '@type': 'Place',
            address: { '@type': 'PostalAddress', addressLocality: l.name, ...(l.country ? { addressCountry: l.country === 'India' ? 'IN' : l.country } : {}) },
          })),
        }
      : {}),
    ...(job.workMode === 'remote' ? { jobLocationType: 'TELECOMMUTE' } : {}),
    ...(baseSalary ? { baseSalary } : {}),
    identifier: { '@type': 'PropertyValue', name: BRAND.name, value: job.id },
    url,
  };
}

/** Organization markup for a company profile. Only fields the company has published. */
export function organizationJsonLd(company: CompanyDetailDTO, url: string, mediaUrl = (path: string) => new URL(path, url).href): Record<string, unknown> {
  const sameAs = [company.website, company.socialLinks.linkedin, company.socialLinks.twitter].filter((u): u is string => Boolean(u));
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: company.name,
    url,
    ...(company.logoUrl ? { logo: mediaUrl(company.logoUrl) } : {}),
    ...(company.description ? { description: company.description } : {}),
    ...(company.headquarters ? { address: { '@type': 'PostalAddress', addressLocality: company.headquarters } } : {}),
    ...(company.foundedYear ? { foundingDate: String(company.foundedYear) } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

export function breadcrumbJsonLd(items: { name: string; url: string }[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.name, item: item.url })),
  };
}

/**
 * Article markup for a published article. Only fields the article has: no author is invented, because the public
 * article record does not carry one. The publisher is the platform itself.
 */
export function articleJsonLd(article: { title: string; excerpt: string | null; publishedAt: string; coverImageUrl: string | null; authorName?: string | null }, url: string, mediaUrl = (path: string) => new URL(path, url).href): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    ...(article.authorName ? { author: { '@type': 'Person', name: article.authorName } } : {}),
    ...(article.excerpt ? { description: article.excerpt } : {}),
    ...(article.coverImageUrl ? { image: [mediaUrl(article.coverImageUrl)] } : {}),
    datePublished: article.publishedAt,
    mainEntityOfPage: url,
    publisher: { '@type': 'Organization', name: BRAND.name },
  };
}
