import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { seedDatabase } from '../src/db/seed';
import { Job } from '../src/models';
import { buildSearchText } from '../src/services/job-search-text';
import { buildJobFilter, combineFilter, type FilterResolvers } from '../src/services/job-filter';
import { jobListQuerySchema } from '@jobsetu/shared';
import type { JobListItemDTO, JobFacets } from '@jobsetu/shared';

const app = createApp();
const DAY_MS = 24 * 60 * 60 * 1000;
const FACTOR: Record<string, number> = { year: 1, month: 12, hour: 2080, one_time: 1 };

// ---------- helpers ----------

/** Reads every page of a query (limit 50) and returns the items plus the meta from the first page. */
async function listAll(qs: string) {
  const items: JobListItemDTO[] = [];
  let page = 1;
  let first: { pagination: { total: number }; facets?: JobFacets } | undefined;
  for (;;) {
    const res = await request(app).get(`/api/v1/jobs?${qs}&limit=50&page=${page}`).expect(200);
    if (!first) first = res.body.meta;
    items.push(...res.body.data);
    if (!res.body.meta.pagination.hasNextPage) break;
    page += 1;
  }
  return { items, total: first!.pagination.total, facets: first!.facets! };
}

/** Annualised maximum rupees, the same rule the API uses for salary filters. */
function annualMax(job: JobListItemDTO): number | null {
  const s = job.salary;
  if (!s.isDisclosed) return null;
  const amount = s.max ?? s.min;
  return amount === null ? null : amount * (FACTOR[s.period] ?? 1);
}
function annualMin(job: JobListItemDTO): number | null {
  const s = job.salary;
  if (!s.isDisclosed) return null;
  const amount = s.min ?? s.max;
  return amount === null ? null : amount * (FACTOR[s.period] ?? 1);
}

/** Names a job can be found by: title, company, category, locations and skills. */
function textOf(job: JobListItemDTO): string {
  return [job.title, job.company.name, job.category?.name ?? '', ...job.locations.map((l) => l.name), ...job.skills.map((s) => s.name)]
    .join(' ')
    .toLowerCase();
}

const catalog = async () => {
  const [locations, categories] = await Promise.all([
    request(app).get('/api/v1/locations').expect(200),
    request(app).get('/api/v1/categories').expect(200),
  ]);
  return { locations: locations.body.data as { slug: string; state: string | null }[], categories: categories.body.data as { slug: string; openJobs: number }[] };
};

beforeAll(async () => {
  await seedDatabase({ reset: true });
  // Give the most-viewed sort real numbers to order by.
  const some = await Job.find({ status: 'published' }).select('_id').limit(3).lean<{ _id: unknown }[]>();
  await Promise.all(some.map((j, i) => Job.updateOne({ _id: j._id }, { $set: { 'stats.views': (i + 1) * 100 } })));
});

// ---------- 1. Pure builder: edge cases without a database ----------

const emptyResolvers: FilterResolvers = {
  categoryIds: async () => [],
  companyIds: async () => [],
  skillIds: async () => [],
  locationIds: async () => [],
  locationIdsByState: async () => [],
  companyIdsByIndustry: async () => [],
  verifiedCompanyIds: async () => [],
};

describe('filter builder (pure)', () => {
  const parse = (q: Record<string, string>) => {
    return jobListQuerySchema.parse(q);
  };

  it('an unknown slug yields an empty id list, which matches nothing', async () => {
    const built = await buildJobFilter(parse({ category: 'no-such-category' }), emptyResolvers);
    expect(built.clauses.category).toEqual({ category: { $in: [] } });
  });

  it('keyword search adds a text clause to the base filter, not to a facet', async () => {
    const built = await buildJobFilter(parse({ q: 'react' }), emptyResolvers);
    expect(built.base.$text).toEqual({ $search: 'react' });
    expect(built.clauses.category).toBeUndefined();
  });

  it('a listing with no education requirement stays in every education filter', async () => {
    const built = await buildJobFilter(parse({ education: 'postgraduate' }), emptyResolvers);
    const combined = JSON.stringify(combineFilter(built));
    expect(combined).toContain('"educationLevels":{"$size":0}');
  });

  it('excluding a facet removes only its own clause', async () => {
    const built = await buildJobFilter(parse({ jobType: 'internship', workMode: 'remote' }), emptyResolvers);
    const withoutJobType = JSON.stringify(combineFilter(built, 'jobType'));
    expect(withoutJobType).not.toContain('"jobType"');
    expect(withoutJobType).toContain('"workMode"');
  });

  it('rejects impossible ranges before they reach the database', () => {
    expect(jobListQuerySchema.safeParse({ expMin: '5', expMax: '2' }).success).toBe(false);
    expect(jobListQuerySchema.safeParse({ salaryMin: '900000', salaryMax: '300000' }).success).toBe(false);
    expect(jobListQuerySchema.safeParse({ stipendMin: '50000', stipendMax: '10000' }).success).toBe(false);
  });

  it('builds search text from every named field, lowercased and without duplicates', () => {
    const text = buildSearchText({
      title: 'Python Developer Intern',
      companyName: 'Deccan Logistics',
      categoryName: 'Software Development',
      skillNames: ['Python', 'python', 'Django'],
      locationNames: ['Chennai', 'Remote'],
      tags: ['internship'],
    });
    expect(text.split(' ')).toEqual(expect.arrayContaining(['python', 'django', 'chennai', 'remote', 'internship']));
    expect(text.split(' ').filter((w) => w === 'python')).toHaveLength(1);
  });
});

// ---------- 2. Filters return only matching listings ----------

describe('filters (every result satisfies the filter)', () => {
  it('experience level and job type', async () => {
    const fresh = await listAll('experienceLevel=fresher');
    expect(fresh.items.length).toBeGreaterThan(0);
    expect(fresh.items.every((j) => j.experienceLevel === 'fresher')).toBe(true);

    const interns = await listAll('jobType=internship');
    expect(interns.items.every((j) => j.jobType === 'internship')).toBe(true);
  });

  it('multi-select matches ANY value and duplicates in the list change nothing', async () => {
    const both = await listAll('workMode=remote,hybrid');
    expect(both.items.every((j) => j.workMode === 'remote' || j.workMode === 'hybrid')).toBe(true);
    const deduped = await request(app).get('/api/v1/jobs?jobType=internship,internship&limit=1').expect(200);
    const single = await request(app).get('/api/v1/jobs?jobType=internship&limit=1').expect(200);
    expect(deduped.body.meta.pagination.total).toBe(single.body.meta.pagination.total);
  });

  it('sector, category, skill, company, verified, featured and drive', async () => {
    const gov = await listAll('sector=government,psu');
    expect(gov.items.every((j) => j.sector === 'government' || j.sector === 'psu')).toBe(true);

    const cat = await listAll('category=software-development');
    expect(cat.items.every((j) => j.category?.slug === 'software-development')).toBe(true);

    const skill = await listAll('skill=aws');
    expect(skill.items.every((j) => j.skills.some((s) => s.slug === 'aws'))).toBe(true);

    const company = await listAll('company=deccan-logistics');
    expect(company.items.every((j) => j.company.slug === 'deccan-logistics')).toBe(true);

    const verified = await listAll('verified=true');
    expect(verified.items.every((j) => j.company.isVerified)).toBe(true);

    const featured = await listAll('featured=true');
    expect(featured.items.every((j) => j.isFeatured)).toBe(true);

    const drive = await listAll('drive=true');
    expect(drive.items.every((j) => j.isRecruitmentDrive)).toBe(true);
  });

  it('location and state: a state matches every city in it', async () => {
    const { locations } = await catalog();
    const karnataka = locations.filter((l) => l.state === 'Karnataka').map((l) => l.slug);
    expect(karnataka.length).toBeGreaterThan(0);

    const state = await listAll('state=karnataka');
    expect(state.items.length).toBeGreaterThan(0);
    expect(state.items.every((j) => j.locations.some((l) => karnataka.includes(l.slug)))).toBe(true);

    const city = await listAll('location=bengaluru');
    expect(city.items.every((j) => j.locations.some((l) => l.slug === 'bengaluru'))).toBe(true);
  });

  it('batch year and education qualification', async () => {
    const year = 2026;
    const batch = await listAll(`batch=${year}`);
    expect(batch.items.every((j) => j.batches.includes(year))).toBe(true);

    const pg = await listAll('education=postgraduate');
    expect(pg.items.every((j) => j.educationLevels.length === 0 || j.educationLevels.includes('postgraduate'))).toBe(true);
  });

  it('experience range overlaps the listing range (open-ended ranges included)', async () => {
    const r = await listAll('expMin=2&expMax=5');
    expect(r.items.length).toBeGreaterThan(0);
    for (const j of r.items) {
      expect(j.experience.min).toBeLessThanOrEqual(5);
      expect(j.experience.max === null || j.experience.max >= 2).toBe(true);
    }
  });

  it('keyword search matches title, skills and company names', async () => {
    const react = await listAll('q=react');
    expect(react.items.length).toBeGreaterThan(0);
    expect(react.items.every((j) => textOf(j).includes('react'))).toBe(true);

    const aws = await listAll('q=aws');
    expect(aws.items.every((j) => textOf(j).includes('aws'))).toBe(true);
  });

  it('posted date window and closing-within window', async () => {
    const now = Date.now();
    const recent = await listAll('postedWithin=3d');
    expect(recent.items.every((j) => Date.parse(j.postedAt) >= now - 3 * DAY_MS - 60_000)).toBe(true);

    const closing = await listAll('deadlineWithin=14d');
    expect(closing.items.length).toBeGreaterThan(0);
    // One day of tolerance: the deadline is compared against the start of the IST day.
    expect(closing.items.every((j) => j.lastDateToApply !== null && Date.parse(j.lastDateToApply) <= now + 15 * DAY_MS)).toBe(true);
  });
});

// ---------- 3. Salary, stipend and undisclosed compensation ----------

describe('salary and stipend ranges', () => {
  it('annual salary filter uses overlap and only disclosed pay by default', async () => {
    const r = await listAll('salaryMin=600000');
    expect(r.items.length).toBeGreaterThan(0);
    for (const j of r.items) {
      expect(j.salary.isDisclosed).toBe(true);
      expect(annualMax(j)!).toBeGreaterThanOrEqual(600000);
    }
  });

  it('upper bound: a listing matches when its pay starts below the requested maximum', async () => {
    const r = await listAll('salaryMax=500000');
    for (const j of r.items) {
      expect(j.salary.isDisclosed).toBe(true);
      expect(annualMin(j)!).toBeLessThanOrEqual(500000);
    }
  });

  it('undisclosed pay is excluded by default and included when asked for', async () => {
    const strict = await listAll('salaryMin=1');
    expect(strict.items.every((j) => j.salary.isDisclosed)).toBe(true);

    const loose = await listAll('salaryMin=1&includeUndisclosed=true');
    expect(loose.total).toBeGreaterThanOrEqual(strict.total);
    expect(loose.items.some((j) => !j.salary.isDisclosed)).toBe(true);
  });

  it('monthly stipend filter only matches monthly, disclosed pay', async () => {
    const r = await listAll('stipendMin=10000&stipendMax=30000');
    expect(r.items.length).toBeGreaterThan(0);
    for (const j of r.items) {
      expect(j.salary.period).toBe('month');
      expect(j.salary.isDisclosed).toBe(true);
      expect(j.salary.max!).toBeGreaterThanOrEqual(10000);
      expect(j.salary.min!).toBeLessThanOrEqual(30000);
    }
  });

  it('a boundary value is inclusive: exactly ₹6 LPA matches a ₹6 LPA minimum', async () => {
    const all = await listAll('salaryMin=0');
    const boundary = all.items.map(annualMax).filter((v): v is number => v !== null);
    const target = Math.min(...boundary);
    const hit = await listAll(`salaryMin=${target}`);
    expect(hit.items.some((j) => annualMax(j) === target)).toBe(true);
  });
});

// ---------- 4. Sorting ----------

describe('sorting', () => {
  it('newest first', async () => {
    const r = await listAll('sort=recent');
    const dates = r.items.map((j) => Date.parse(j.postedAt));
    expect(dates).toEqual([...dates].sort((a, b) => b - a));
  });

  it('closing soon: nearest deadline first, and listings without a deadline are left out', async () => {
    const r = await listAll('sort=deadline');
    expect(r.items.every((j) => j.lastDateToApply !== null)).toBe(true);
    const dates = r.items.map((j) => Date.parse(j.lastDateToApply!));
    expect(dates).toEqual([...dates].sort((a, b) => a - b));
  });

  it('highest salary: descending, with undisclosed pay last', async () => {
    const r = await listAll('sort=salary_desc');
    const values = r.items.map(annualMax);
    const firstUndisclosed = values.findIndex((v) => v === null);
    const disclosed = firstUndisclosed === -1 ? values : values.slice(0, firstUndisclosed);
    expect(values.slice(firstUndisclosed === -1 ? values.length : firstUndisclosed).every((v) => v === null)).toBe(true);
    expect(disclosed as number[]).toEqual([...(disclosed as number[])].sort((a, b) => b - a));
  });

  it('most viewed: the job with the most views comes first', async () => {
    const top = await Job.findOne({ status: 'published' }).sort({ 'stats.views': -1 }).select('slug').lean<{ slug: string }>();
    const r = await request(app).get('/api/v1/jobs?sort=views&limit=1').expect(200);
    expect(r.body.data[0].slug).toBe(top!.slug);
  });

  it('recently updated and relevance both answer without error', async () => {
    await request(app).get('/api/v1/jobs?sort=updated&limit=5').expect(200);
    await request(app).get('/api/v1/jobs?sort=relevance&q=python&limit=5').expect(200);
  });
});

// ---------- 5. Pagination ----------

describe('pagination', () => {
  it('pages are disjoint, complete and report consistent totals', async () => {
    const first = await request(app).get('/api/v1/jobs?limit=10&page=1').expect(200);
    const second = await request(app).get('/api/v1/jobs?limit=10&page=2').expect(200);
    const ids1 = first.body.data.map((j: JobListItemDTO) => j.id);
    const ids2 = second.body.data.map((j: JobListItemDTO) => j.id);
    expect(ids1.filter((id: string) => ids2.includes(id))).toEqual([]);

    const total = first.body.meta.pagination.total;
    expect(first.body.meta.pagination.totalPages).toBe(Math.max(1, Math.ceil(total / 10)));
    expect(first.body.meta.pagination.hasNextPage).toBe(total > 10);
  });

  it('walking every page with the smallest page size returns each job exactly once', async () => {
    const seen = new Set<string>();
    let count = 0;
    let page = 1;
    for (;;) {
      const res = await request(app).get(`/api/v1/jobs?limit=2&page=${page}`).expect(200);
      for (const j of res.body.data as JobListItemDTO[]) {
        expect(seen.has(j.id)).toBe(false);
        seen.add(j.id);
        count += 1;
      }
      if (!res.body.meta.pagination.hasNextPage) break;
      page += 1;
    }
    expect(count).toBe(seen.size);
    const total = (await request(app).get('/api/v1/jobs?limit=2').expect(200)).body.meta.pagination.total;
    expect(count).toBe(total);
  });

  it('a page past the end is empty and reports no next page', async () => {
    const res = await request(app).get('/api/v1/jobs?page=999&limit=10').expect(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta.pagination.hasNextPage).toBe(false);
    expect(res.body.meta.pagination.hasPrevPage).toBe(true);
  });

  it('rejects page sizes and page numbers outside the allowed range', async () => {
    await request(app).get('/api/v1/jobs?limit=51').expect(422);
    await request(app).get('/api/v1/jobs?limit=0').expect(422);
    await request(app).get('/api/v1/jobs?page=0').expect(422);
  });
});

// ---------- 6. Facet counts match the real records ----------

describe('facet counts', () => {
  it('each option count equals the number of listings that match that option alone', async () => {
    const all = await listAll('');
    const { facets } = all;
    const checks: [string, string, string][] = [
      ['jobType', 'internship', 'jobType=internship'],
      ['workMode', 'remote', 'workMode=remote'],
      ['experienceLevel', 'fresher', 'experienceLevel=fresher'],
      ['sector', 'government', 'sector=government'],
    ];
    for (const [key, value, qs] of checks) {
      const option = facets.options[key as keyof JobFacets['options']].find((o) => o.value === value);
      expect(option, `${key}=${value} present`).toBeDefined();
      const listed = await listAll(qs);
      expect(option!.count).toBe(listed.total);
    }
  });

  it('a facet ignores its own filter but respects the others', async () => {
    const under = await listAll('jobType=internship');
    const remoteWithinInternships = await listAll('jobType=internship&workMode=remote');
    const workMode = under.facets.options.workMode.find((o) => o.value === 'remote');
    expect(workMode!.count).toBe(remoteWithinInternships.total);

    // The job type facet still shows the other types, because its own filter is excluded from its count.
    const allFullTime = await listAll('jobType=full_time');
    const fullTimeOption = under.facets.options.jobType.find((o) => o.value === 'full_time');
    expect(fullTimeOption!.count).toBe(allFullTime.total);
  });

  it('state, industry and boolean counts match their filters', async () => {
    const all = await listAll('');
    const karnataka = all.facets.options.state.find((o) => o.value === 'karnataka');
    expect(karnataka!.count).toBe((await listAll('state=karnataka')).total);

    const industry = all.facets.options.industry[0];
    expect(industry).toBeDefined();
    expect(industry!.count).toBe((await listAll(`industry=${industry!.value}`)).total);

    expect(all.facets.verified).toBe((await listAll('verified=true')).total);
    expect(all.facets.featured).toBe((await listAll('featured=true')).total);
    expect(all.facets.drive).toBe((await listAll('drive=true')).total);
  });

  it('a facet count never exceeds the number of listings it describes', async () => {
    const all = await listAll('');
    for (const options of Object.values(all.facets.options)) {
      for (const o of options) expect(o.count).toBeLessThanOrEqual(all.total);
    }
  });
});

// ---------- 7. Edge cases ----------

describe('edge cases', () => {
  it('an unknown category returns an empty page, not an error', async () => {
    const res = await request(app).get('/api/v1/jobs?category=no-such-category').expect(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta.pagination.total).toBe(0);
  });

  it('an empty keyword is the same as no keyword', async () => {
    const empty = await request(app).get('/api/v1/jobs?q=').expect(200);
    const none = await request(app).get('/api/v1/jobs').expect(200);
    expect(empty.body.meta.pagination.total).toBe(none.body.meta.pagination.total);
  });

  it('special characters in the keyword do not break the query', async () => {
    await request(app).get('/api/v1/jobs?q=' + encodeURIComponent('c++ (.*)')).expect(200);
  });

  it('contradictory but well-formed filters return zero results', async () => {
    const res = await request(app).get('/api/v1/jobs?expMin=40&expMax=45&experienceLevel=fresher').expect(200);
    expect(res.body.meta.pagination.total).toBe(0);
  });

  it('rejects inverted ranges, bad enum values and out-of-range years with field details', async () => {
    const inverted = await request(app).get('/api/v1/jobs?expMin=5&expMax=2').expect(422);
    expect(inverted.body.error.details.map((d: { path: string }) => d.path)).toContain('expMax');

    const salary = await request(app).get('/api/v1/jobs?salaryMin=900000&salaryMax=300000').expect(422);
    expect(salary.body.error.details.map((d: { path: string }) => d.path)).toContain('salaryMax');

    await request(app).get('/api/v1/jobs?education=phd-in-everything').expect(422);
    await request(app).get('/api/v1/jobs?sort=cheapest').expect(422);
    await request(app).get('/api/v1/jobs?batch=1999').expect(422);
  });

  it('deadline window and deadline sort do not contradict each other', async () => {
    const r = await listAll('deadlineWithin=14d&sort=deadline');
    expect(r.items.every((j) => j.lastDateToApply !== null)).toBe(true);
  });

  it('a stale or invalid URL never causes a server error', async () => {
    await request(app).get('/api/v1/jobs?page=abc&limit=xyz').expect(422);
  });
});

// ---------- 8. Keyword suggestions ----------

describe('search suggestions', () => {
  it('returns grouped suggestions from real records', async () => {
    const res = await request(app).get('/api/v1/search/suggestions?q=re').expect(200);
    expect(Array.isArray(res.body.data.jobs)).toBe(true);
    expect(Array.isArray(res.body.data.skills)).toBe(true);
    expect(res.body.data.skills.some((s: { name: string }) => /re/i.test(s.name))).toBe(true);
  });

  it('needs at least two characters', async () => {
    await request(app).get('/api/v1/search/suggestions?q=a').expect(422);
  });
});
