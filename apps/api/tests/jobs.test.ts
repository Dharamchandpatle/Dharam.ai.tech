import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { seedDatabase } from '../src/db/seed';
import { JOBS } from '../src/db/seed-data';
import { Job } from '../src/models';
import { jobService } from '../src/services/job.service';

const app = createApp();
const OPEN_JOBS = JOBS.filter((j) => j.deadlineInDays === null || j.deadlineInDays >= 0).length;

beforeAll(async () => {
  await seedDatabase({ reset: true });
});

describe('GET /api/v1/jobs', () => {
  it('lists only published, non-expired jobs with pagination meta', async () => {
    const res = await request(app).get('/api/v1/jobs?limit=5').expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(5);
    expect(res.body.meta.pagination).toMatchObject({
      page: 1,
      limit: 5,
      total: OPEN_JOBS,
      hasNextPage: true,
      hasPrevPage: false,
    });
    const job = res.body.data[0];
    expect(job).toHaveProperty('company.slug');
    expect(job).not.toHaveProperty('createdBy');
    expect(job).not.toHaveProperty('stats');
    expect(res.body.data.map((j: { title: string }) => j.title)).not.toContain('Retail Store Associate');
  });

  it('sorts newest first by default', async () => {
    const res = await request(app).get('/api/v1/jobs?limit=50').expect(200);
    const dates = res.body.data.map((j: { postedAt: string }) => Date.parse(j.postedAt));
    expect(dates).toEqual([...dates].sort((a, b) => b - a));
  });

  it.each([
    ['jobType=internship', (j: { jobType: string }) => j.jobType === 'internship'],
    ['workMode=remote', (j: { workMode: string }) => j.workMode === 'remote'],
    ['sector=government,psu', (j: { sector: string }) => ['government', 'psu'].includes(j.sector)],
    ['experienceLevel=fresher', (j: { experienceLevel: string }) => j.experienceLevel === 'fresher'],
    ['category=design', (j: { category: { slug: string } }) => j.category.slug === 'design'],
    ['location=pune', (j: { locations: { slug: string }[] }) => j.locations.some((l) => l.slug === 'pune')],
    ['drive=true', (j: { isRecruitmentDrive: boolean }) => j.isRecruitmentDrive],
    ['featured=true', (j: { isFeatured: boolean }) => j.isFeatured],
  ])('filters by %s', async (qs, predicate) => {
    const res = await request(app).get(`/api/v1/jobs?${qs}&limit=50`).expect(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data.every(predicate)).toBe(true);
  });

  it('filters by graduation batch', async () => {
    const year = new Date().getFullYear();
    const res = await request(app).get(`/api/v1/jobs?batch=${year}&limit=50`).expect(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data.every((j: { batches: number[] }) => j.batches.includes(year))).toBe(true);
  });

  it('compares salaries on an annual basis (monthly stipends included)', async () => {
    const res = await request(app).get('/api/v1/jobs?salaryMin=2000000&sort=salary_desc&limit=50').expect(200);
    const titles = res.body.data.map((j: { title: string }) => j.title);
    expect(titles[0]).toBe('Engineering Manager');
    // ₹1,40,000/month = ₹16.8 L/yr → below the 20 L threshold.
    expect(titles).not.toContain('Assistant Engineer (Electrical)');
  });

  it('sorts by most viewed (views desc), powering the homepage "Most viewed" list', async () => {
    const res = await request(app).get('/api/v1/jobs?sort=views&limit=50').expect(200);
    expect(res.body.success).toBe(true);
    const slugs = res.body.data.map((j: { slug: string }) => j.slug);
    const viewed = await Job.find({ slug: { $in: slugs } }).select('slug stats.views').lean<{ slug: string; stats: { views: number } }[]>();
    const views = new Map(viewed.map((j) => [j.slug, j.stats?.views ?? 0]));
    const ordered = slugs.map((s: string) => views.get(s) ?? 0);
    expect(ordered).toEqual([...ordered].sort((a: number, b: number) => b - a));
  });

  it('supports full-text search ranked by relevance', async () => {
    const res = await request(app).get('/api/v1/jobs?q=react').expect(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data[0].title).toMatch(/react|mern/i);
  });

  it('returns an empty page for unknown taxonomy slugs instead of ignoring the filter', async () => {
    const res = await request(app).get('/api/v1/jobs?category=does-not-exist').expect(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta.pagination.total).toBe(0);
  });

  it('rejects invalid query parameters with 422 and field details', async () => {
    const res = await request(app).get('/api/v1/jobs?limit=500&jobType=astronaut').expect(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = res.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['limit', 'jobType.0']));
  });
});

describe('job detail, apply and similar', () => {
  it('returns full detail by slug and records a view', async () => {
    const job = await Job.findOne({ title: 'Junior Clerk' }).lean();
    const res = await request(app).get(`/api/v1/jobs/${job!.slug}`).expect(200);
    expect(res.body.data).toMatchObject({
      title: 'Junior Clerk',
      sector: 'government',
      government: { totalVacancies: 850 },
      company: { slug: 'demo-state-public-service-board' },
    });
    expect(res.body.data.company.openJobs).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 50));
    const after = await Job.findById(job!._id).lean();
    expect(after!.stats.views).toBe(1);
  });

  it('keeps expired jobs reachable with an expired status and no apply link; 404s unknown slugs', async () => {
    const expired = await Job.findOne({ title: 'Retail Store Associate' }).lean();
    const detail = await request(app).get(`/api/v1/jobs/${expired!.slug}`).expect(200);
    expect(detail.body.data.lifecycle.isExpired).toBe(true);
    expect(detail.body.data.lifecycle.canApply).toBe(false);
    // Expired listings do not accept apply clicks, and the response says so instead of pretending.
    await request(app).post(`/api/v1/jobs/${expired!.slug}/apply`).expect(409);
    const res = await request(app).get('/api/v1/jobs/no-such-job').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('POST /apply counts the click and returns the destination', async () => {
    const job = await Job.findOne({ title: 'Staff Nurse' }).lean();
    const res = await request(app).post(`/api/v1/jobs/${job!.slug}/apply`).expect(200);
    expect(res.body.data).toEqual({
      applyMethod: 'email',
      applyUrl: null,
      applyEmail: 'careers@lotus-health-foundation.example.com',
    });
    const after = await Job.findById(job!._id).lean();
    expect(after!.stats.applyClicks).toBe(1);
  });

  it('suggests similar jobs excluding the job itself', async () => {
    const job = await Job.findOne({ title: 'Frontend Developer (React)' }).lean();
    const res = await request(app).get(`/api/v1/jobs/${job!.slug}/similar`).expect(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data.map((j: { slug: string }) => j.slug)).not.toContain(job!.slug);
  });
});

describe('catalog endpoints', () => {
  it('lists categories with open-job counts', async () => {
    const res = await request(app).get('/api/v1/categories').expect(200);
    const software = res.body.data.find((c: { slug: string }) => c.slug === 'software-development');
    expect(software.openJobs).toBe(JOBS.filter((j) => j.category === 'software-development').length);
  });

  it('lists locations with counts, popular first', async () => {
    const res = await request(app).get('/api/v1/locations').expect(200);
    expect(res.body.data[0].isPopular).toBe(true);
    const remote = res.body.data.find((l: { slug: string }) => l.slug === 'remote');
    expect(remote.openJobs).toBeGreaterThan(0);
  });

  it('lists and searches companies', async () => {
    const all = await request(app).get('/api/v1/companies').expect(200);
    expect(all.body.meta.pagination.total).toBe(10);
    const search = await request(app).get('/api/v1/companies?q=kaveri').expect(200);
    expect(search.body.data).toHaveLength(1);
    expect(search.body.data[0].openJobs).toBeGreaterThan(0);
    // Regex metacharacters are escaped, not executed.
    await request(app).get('/api/v1/companies?q=(.*)').expect(200);
  });

  it('returns a company by slug', async () => {
    const res = await request(app).get('/api/v1/companies/indus-cloud-systems').expect(200);
    expect(res.body.data).toMatchObject({ name: 'Indus Cloud Systems', type: 'mnc', isVerified: true });
  });

  it('returns platform stats', async () => {
    const res = await request(app).get('/api/v1/meta/stats').expect(200);
    expect(res.body.data.openJobs).toBe(OPEN_JOBS);
    expect(res.body.data.internships).toBeGreaterThan(0);
    expect(res.body.data.governmentJobs).toBeGreaterThan(0);
  });
});

describe('expiry task', () => {
  it('marks overdue published jobs as expired', async () => {
    const changed = await jobService.expireOverdue();
    expect(changed).toBe(1);
    const job = await Job.findOne({ title: 'Retail Store Associate' }).lean();
    expect(job!.status).toBe('expired');
    expect(await jobService.expireOverdue()).toBe(0);
  });
});
