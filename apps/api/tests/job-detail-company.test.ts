import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { syncRbac } from '../src/db/rbac';
import { seedDatabase } from '../src/db/seed';
import { Admin, AuditLog, Company, Job, JobEvent, Role } from '../src/models';
import { hashPassword } from '../src/utils/password';
import { companyNameKey, websiteHost } from '../src/utils/company-identity';
import { lifecycleOf } from '../src/services/job-lifecycle';
import { cookieHeader, cookies, PASSWORD } from './helpers';

const app = createApp();
const DAY_MS = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  await seedDatabase({ reset: true });
  await syncRbac();
  for (const [email, slug] of [
    ['root@detail.example', 'super_admin'],
    ['mod@detail.example', 'moderator'],
  ] as const) {
    const role = await Role.findOne({ slug });
    await Admin.create({ name: slug, email, role: role!._id, passwordHash: await hashPassword(PASSWORD) });
  }
});

async function staffCookie(email: string): Promise<string> {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: PASSWORD, accountType: 'admin' })
    .expect(200);
  return cookieHeader(cookies(res));
}

/** Every page of a listing query, to compare against counts. */
async function totalFor(qs: string): Promise<number> {
  const res = await request(app).get(`/api/v1/jobs?${qs}&limit=1`).expect(200);
  return res.body.meta.pagination.total;
}

async function openJobsOf(companySlug: string) {
  return totalFor(`company=${companySlug}`);
}

// ---------- 1. Lifecycle rules ----------

describe('listing lifecycle', () => {
  const now = new Date();
  const days = (n: number) => new Date(now.getTime() + n * DAY_MS);

  it('marks a listing new only when it was published within seven days', () => {
    expect(lifecycleOf({ status: 'published', postedAt: days(-2), lastDateToApply: null }, now).isNew).toBe(true);
    expect(lifecycleOf({ status: 'published', postedAt: days(-20), lastDateToApply: null }, now).isNew).toBe(false);
    expect(lifecycleOf({ status: 'published', postedAt: null, lastDateToApply: null }, now).isNew).toBe(false);
  });

  it('closing soon needs a deadline within the next seven days', () => {
    expect(lifecycleOf({ status: 'published', postedAt: days(-1), lastDateToApply: days(3) }, now).isClosingSoon).toBe(true);
    expect(lifecycleOf({ status: 'published', postedAt: days(-1), lastDateToApply: days(30) }, now).isClosingSoon).toBe(false);
    // No deadline is not the same as an imminent one.
    expect(lifecycleOf({ status: 'published', postedAt: days(-1), lastDateToApply: null }, now).isClosingSoon).toBe(false);
  });

  it('expired means the status says so or the deadline has passed, and never allows applying', () => {
    const byStatus = lifecycleOf({ status: 'expired', postedAt: days(-40), lastDateToApply: null }, now);
    expect(byStatus.isExpired).toBe(true);
    expect(byStatus.canApply).toBe(false);
    const byDate = lifecycleOf({ status: 'published', postedAt: days(-40), lastDateToApply: days(-3) }, now);
    expect(byDate.isExpired).toBe(true);
    expect(byDate.canApply).toBe(false);
  });

  it('closed listings are flagged and cannot take applications', () => {
    const closed = lifecycleOf({ status: 'closed', postedAt: days(-3), lastDateToApply: days(5) }, now);
    expect(closed.isClosed).toBe(true);
    expect(closed.canApply).toBe(false);
  });

  it('a published listing with a future or missing deadline can be applied to', () => {
    expect(lifecycleOf({ status: 'published', postedAt: days(-10), lastDateToApply: days(10) }, now).canApply).toBe(true);
    expect(lifecycleOf({ status: 'published', postedAt: days(-10), lastDateToApply: null }, now).canApply).toBe(true);
  });
});

// ---------- 2. Job detail, attribution and tracking ----------

describe('job detail', () => {
  it('returns lifecycle, status, company verification and preferred skills', async () => {
    const job = await Job.findOne({ status: 'published', lastDateToApply: { $ne: null } }).lean();
    const res = await request(app).get(`/api/v1/jobs/${job!.slug}`).expect(200);
    expect(res.body.data.status).toBe('published');
    expect(res.body.data.lifecycle).toEqual(
      expect.objectContaining({ canApply: true, isCompanyVerified: expect.any(Boolean), isExpired: false }),
    );
    expect(Array.isArray(res.body.data.preferredSkills)).toBe(true);
  });

  it('records the view with the source the visitor came from', async () => {
    const job = await Job.findOne({ status: 'published' }).lean();
    await request(app).get(`/api/v1/jobs/${job!.slug}?src=category`).expect(200);
    // Event writes are fire-and-forget; give the database a moment.
    await new Promise((r) => setTimeout(r, 150));
    expect(await JobEvent.countDocuments({ job: job!._id, type: 'view', source: 'category' })).toBeGreaterThanOrEqual(1);
  });

  it('rejects an unknown attribution source instead of storing it', async () => {
    const job = await Job.findOne({ status: 'published' }).lean();
    await request(app).get(`/api/v1/jobs/${job!.slug}?src=made-up`).expect(422);
  });
});

describe('outbound apply tracking', () => {
  it('records an apply click with its source, and never says an application was submitted', async () => {
    const job = await Job.findOne({ status: 'published', applyMethod: 'external' }).lean();
    const res = await request(app).post(`/api/v1/jobs/${job!.slug}/apply`).send({ source: 'related' }).expect(200);
    expect(JSON.stringify(res.body)).not.toMatch(/submitted|applied successfully|application received/i);
    await new Promise((r) => setTimeout(r, 150));
    expect(await JobEvent.countDocuments({ job: job!._id, type: 'apply_click', source: 'related' })).toBeGreaterThanOrEqual(1);
  });

  it('404s applying to a job that does not exist', async () => {
    await request(app).post('/api/v1/jobs/no-such-job/apply').expect(404);
  });

  it('accepts share and copy-link events and rejects anything else', async () => {
    const job = await Job.findOne({ status: 'published' }).lean();
    await request(app).post(`/api/v1/jobs/${job!.slug}/events`).send({ type: 'share', source: 'direct' }).expect(202);
    await request(app).post(`/api/v1/jobs/${job!.slug}/events`).send({ type: 'copy_link' }).expect(202);
    await request(app).post(`/api/v1/jobs/${job!.slug}/events`).send({ type: 'apply' }).expect(422);
  });
});

// ---------- 3. Related openings ----------

describe('related openings', () => {
  it('groups are relevant, exclude the job itself, and never repeat a job across groups', async () => {
    const job = await Job.findOne({ status: 'published', category: { $ne: null } }).populate('company').lean();
    const res = await request(app).get(`/api/v1/jobs/${job!.slug}/related`).expect(200);
    const { sameCompany, sameCategory, sameLocation, similarSkills } = res.body.data;
    const all = [...sameCompany, ...sameCategory, ...sameLocation, ...similarSkills].map((j: { id: string }) => j.id);

    expect(all).not.toContain(String(job!._id));
    expect(new Set(all).size).toBe(all.length);
    for (const j of sameCompany) expect(j.company.slug).toBe((job as unknown as { company: { slug: string } }).company.slug);
    for (const j of sameCategory) expect(j.category?.slug).toBeDefined();
    for (const j of sameLocation) expect(j.locations.length).toBeGreaterThan(0);
  });

  it('answers 404 for an unknown job', async () => {
    await request(app).get('/api/v1/jobs/no-such-job/related').expect(404);
  });
});

// ---------- 4. Company directory ----------

describe('company directory', () => {
  it('each company count equals the number of open listings for that company', async () => {
    const res = await request(app).get('/api/v1/companies?limit=50').expect(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    for (const c of res.body.data.slice(0, 4)) {
      expect(c.openJobs).toBe(await openJobsOf(c.slug));
    }
  });

  it('a job filter keeps only companies with matching listings, counted under that filter', async () => {
    const res = await request(app).get('/api/v1/companies?limit=50&category=software-development').expect(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    for (const c of res.body.data) {
      expect(c.openJobs).toBeGreaterThan(0);
      expect(c.openJobs).toBe(await totalFor(`company=${c.slug}&category=software-development`));
    }
  });

  it('a salary range counts only listings that match it', async () => {
    const res = await request(app).get('/api/v1/companies?limit=50&salaryMin=600000').expect(200);
    for (const c of res.body.data) {
      expect(c.openJobs).toBe(await totalFor(`company=${c.slug}&salaryMin=600000`));
    }
  });

  it('hasOpenJobs drops companies with no open listings', async () => {
    const res = await request(app).get('/api/v1/companies?limit=50&hasOpenJobs=true').expect(200);
    expect(res.body.data.every((c: { openJobs: number }) => c.openJobs > 0)).toBe(true);
  });

  it('paginates without repeating or skipping companies', async () => {
    const all = await request(app).get('/api/v1/companies?limit=50').expect(200);
    const seen: string[] = [];
    let page = 1;
    for (;;) {
      const res = await request(app).get(`/api/v1/companies?limit=2&page=${page}`).expect(200);
      seen.push(...res.body.data.map((c: { id: string }) => c.id));
      if (!res.body.meta.pagination.hasNextPage) break;
      page += 1;
    }
    expect(seen.length).toBe(all.body.data.length);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('rejects an inverted salary range', async () => {
    const res = await request(app).get('/api/v1/companies?salaryMin=900000&salaryMax=300000').expect(422);
    expect(res.body.error.details.map((d: { path: string }) => d.path)).toContain('salaryMax');
  });

  it('returns facets for industry, type and job-side categories and locations', async () => {
    const res = await request(app).get('/api/v1/companies?limit=5').expect(200);
    expect(res.body.meta.facets).toEqual(
      expect.objectContaining({ industries: expect.any(Array), types: expect.any(Array), categories: expect.any(Array), locations: expect.any(Array) }),
    );
  });
});

// ---------- 5. Company profile ----------

describe('company profile', () => {
  it('open listings and salary figures come from the company\'s real listings', async () => {
    const slug = (await request(app).get('/api/v1/companies?limit=1').expect(200)).body.data[0].slug;
    const res = await request(app).get(`/api/v1/companies/${slug}`).expect(200);
    const detail = res.body.data;
    expect(detail.stats.openJobs).toBe(await openJobsOf(slug));
    expect(detail.stats.salaryDisclosedCount).toBeLessThanOrEqual(detail.stats.openJobs);
    if (detail.stats.salaryMinAnnual !== null) {
      expect(detail.stats.salaryMinAnnual).toBeLessThanOrEqual(detail.stats.salaryMaxAnnual);
    }
    expect(detail.socialLinks).toEqual({ linkedin: null, twitter: null });
  });

  it('a location count equals the listings in that location for the company', async () => {
    const slug = (await request(app).get('/api/v1/companies?limit=1&hasOpenJobs=true').expect(200)).body.data[0].slug;
    const detail = (await request(app).get(`/api/v1/companies/${slug}`).expect(200)).body.data;
    for (const loc of detail.locations.slice(0, 2)) {
      expect(loc.count).toBe(await totalFor(`company=${slug}&location=${loc.value}`));
    }
  });

  it('404s for an unknown company', async () => {
    await request(app).get('/api/v1/companies/no-such-company').expect(404);
  });
});

// ---------- 6. Duplicate detection ----------

describe('duplicate detection', () => {
  it('treats legal suffixes and punctuation as noise', () => {
    expect(companyNameKey('Deccan Logistics Pvt. Ltd.')).toBe(companyNameKey('deccan logistics'));
    expect(companyNameKey('Acme Technologies')).not.toBe(companyNameKey('Acme Labs'));
  });

  it('compares website hosts without the www prefix', () => {
    expect(websiteHost('https://www.Example.com/careers')).toBe('example.com');
    expect(websiteHost('not a url')).toBeNull();
    expect(websiteHost(null)).toBeNull();
  });

  it('blocks creating a near-duplicate until staff confirm it is a different company', async () => {
    const cookie = await staffCookie('root@detail.example');
    const dup = await request(app)
      .post('/api/v1/admin/companies')
      .set('Cookie', cookie)
      .send({ name: 'Deccan Logistics Pvt Ltd', type: 'private' })
      .expect(409);
    expect(dup.body.error.details[0].message).toMatch(/Possible duplicate: Deccan Logistics/);

    await request(app)
      .post('/api/v1/admin/companies')
      .set('Cookie', cookie)
      .send({ name: 'Deccan Logistics Pvt Ltd', type: 'private', confirmNotDuplicate: true })
      .expect(201);
  });
});

// ---------- 7. Admin company CRUD and authorisation ----------

describe('admin company administration', () => {
  it('requires a signed-in staff account', async () => {
    await request(app).post('/api/v1/admin/companies').send({ name: 'Anon Co', type: 'private' }).expect(401);
  });

  it('moderators can edit details but cannot verify a company', async () => {
    const admin = await staffCookie('root@detail.example');
    const created = await request(app)
      .post('/api/v1/admin/companies')
      .set('Cookie', admin)
      .send({ name: 'Lattice Robotics', type: 'startup', industry: 'Robotics', website: 'https://lattice.example' })
      .expect(201);
    const id = created.body.data.id;

    const mod = await staffCookie('mod@detail.example');
    await request(app).patch(`/api/v1/admin/companies/${id}`).set('Cookie', mod).send({ description: 'Makes warehouse robots.' }).expect(200);
    await request(app).patch(`/api/v1/admin/companies/${id}`).set('Cookie', mod).send({ isVerified: true }).expect(403);
    // Moderators cannot create or delete companies either.
    await request(app).post('/api/v1/admin/companies').set('Cookie', mod).send({ name: 'Mod Made Co', type: 'private' }).expect(403);

    await request(app).patch(`/api/v1/admin/companies/${id}`).set('Cookie', admin).send({ isVerified: true }).expect(200);
    const detail = await request(app).get(`/api/v1/companies/${created.body.data.slug}`).expect(200);
    expect(detail.body.data.isVerified).toBe(true);
    expect(detail.body.data.description).toBe('Makes warehouse robots.');

    // Every write is audited with the actor.
    expect(await AuditLog.countDocuments({ action: 'company.update', 'resource.type': 'Company' })).toBeGreaterThanOrEqual(2);
  });

  it('refuses to delete a company that still has open listings, and deletes one that does not', async () => {
    const admin = await staffCookie('root@detail.example');
    const withJobs = await Company.findOne({ slug: 'deccan-logistics' }).lean();
    await request(app).delete(`/api/v1/admin/companies/${withJobs!._id}`).set('Cookie', admin).expect(409);

    const created = await request(app)
      .post('/api/v1/admin/companies')
      .set('Cookie', admin)
      .send({ name: 'Temporary Vendor Name', type: 'private', confirmNotDuplicate: true })
      .expect(201);
    await request(app).delete(`/api/v1/admin/companies/${created.body.data.id}`).set('Cookie', admin).expect(204);
    await request(app).get(`/api/v1/companies/${created.body.data.slug}`).expect(404);
  });

  it('rejects a non-URL website and a non-http logo', async () => {
    const admin = await staffCookie('root@detail.example');
    await request(app).post('/api/v1/admin/companies').set('Cookie', admin).send({ name: 'Bad Site Co', type: 'private', website: 'ftp://nope' }).expect(422);
    await request(app).post('/api/v1/admin/companies').set('Cookie', admin).send({ name: 'Bad Logo Co', type: 'private', logoUrl: 'javascript:alert(1)' }).expect(422);
  });
});
