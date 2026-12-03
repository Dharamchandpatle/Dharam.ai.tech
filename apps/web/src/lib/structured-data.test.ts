import type { JobDetailDTO } from '@jobsetu/shared';
import { describe, expect, it } from 'vitest';
import { jobPostingJsonLd } from './structured-data';
import { snippet } from '../hooks/use-seo';

/** A complete job as the API returns it. Tests override only the fields they check. */
function job(overrides: Partial<JobDetailDTO> = {}): JobDetailDTO {
  return {
    id: 'job-1',
    slug: 'data-analyst-1',
    title: 'Data Analyst',
    description: 'Analyse data and report on it.',
    postedAt: '2026-11-01T00:00:00.000Z',
    lastDateToApply: null,
    jobType: 'full_time',
    workMode: 'onsite',
    company: { name: 'Harbor Analytics', website: null, logoUrl: null },
    locations: [{ name: 'Bengaluru', country: 'India' }],
    salary: { isDisclosed: false, min: null, max: null, currency: 'INR', period: 'year' },
    ...overrides,
  } as unknown as JobDetailDTO;
}

const URL_ = 'https://jobsetu.example/jobs/data-analyst-1';

describe('JobPosting structured data', () => {
  it('uses only confirmed fields for a plain listing', () => {
    const ld = jobPostingJsonLd(job(), URL_);
    expect(ld['@type']).toBe('JobPosting');
    expect(ld.title).toBe('Data Analyst');
    expect(ld.datePosted).toBe('2026-11-01T00:00:00.000Z');
    expect(ld.employmentType).toBe('FULL_TIME');
    expect((ld.hiringOrganization as { name: string }).name).toBe('Harbor Analytics');
    expect(ld.jobLocation).toEqual([{ '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: 'Bengaluru', addressCountry: 'IN' } }]);
  });

  it('never invents a salary when the employer did not disclose one', () => {
    const ld = jobPostingJsonLd(job({ salary: { isDisclosed: false, min: 500000, max: 900000, currency: 'INR', period: 'year' } as never }), URL_);
    expect(ld.baseSalary).toBeUndefined();
  });

  it('includes a disclosed salary with its unit', () => {
    const ld = jobPostingJsonLd(job({ salary: { isDisclosed: true, min: 500000, max: 900000, currency: 'INR', period: 'year' } as never }), URL_);
    expect(ld.baseSalary).toMatchObject({ '@type': 'MonetaryAmount', currency: 'INR', value: { minValue: 500000, maxValue: 900000, unitText: 'YEAR' } });
  });

  it('adds validThrough only when the listing states a deadline', () => {
    expect(jobPostingJsonLd(job(), URL_)).not.toHaveProperty('validThrough');
    const dated = jobPostingJsonLd(job({ lastDateToApply: '2027-01-31T00:00:00.000Z' } as never), URL_);
    expect(dated.validThrough).toBe('2027-01-31T00:00:00.000Z');
  });

  it('maps remote roles to TELECOMMUTE and leaves the location list out when none is listed', () => {
    const remote = jobPostingJsonLd(job({ workMode: 'remote', locations: [] } as never), URL_);
    expect(remote.jobLocationType).toBe('TELECOMMUTE');
    expect(remote).not.toHaveProperty('jobLocation');
  });

  it('maps apprenticeships to OTHER, since schema.org has no closer type', () => {
    expect(jobPostingJsonLd(job({ jobType: 'apprenticeship' } as never), URL_).employmentType).toBe('OTHER');
  });
});

describe('snippet (meta descriptions)', () => {
  it('collapses whitespace and returns short text unchanged', () => {
    expect(snippet('  Hello \n  world  ')).toBe('Hello world');
  });

  it('cuts long text at a word boundary with an ellipsis, never above the limit', () => {
    const out = snippet('alpha beta gamma delta epsilon zeta eta theta', 20)!;
    expect(out.endsWith('…')).toBe(true);
    expect(out.length).toBeLessThanOrEqual(20);
    expect(out).toBe('alpha beta gamma…');
  });

  it('returns null for empty input', () => {
    expect(snippet(null)).toBeNull();
    expect(snippet('')).toBeNull();
  });
});
