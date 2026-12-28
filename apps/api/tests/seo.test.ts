import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { publicResponse } from '../../web/server/public-document';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Types } from 'mongoose';
import { ARTICLE_CATEGORIES } from '@jobsetu/shared';
import { createApp } from '../src/app';
import { seedDatabase } from '../src/db/seed';
import { syncRbac } from '../src/db/rbac';
import { Admin, Article, Category, CmsEntry, Company, Job, Location, Role, SlugRedirect, SystemSetting, User } from '../src/models';
import { clearSitemapCache } from '../src/services/seo/sitemap';
import { recordSlugChange } from '../src/services/seo/redirects';
import { xmlEscape } from '../src/services/seo/shared';
import { robotsTxt } from '../src/services/seo/robots';
import { hashPassword } from '../src/utils/password';
import { PASSWORD, cookieHeader, cookies } from './helpers';

const app = createApp();
const WEB = 'http://localhost:5173';
const DAY = 86_400_000;
const future = (days: number) => new Date(Date.now() + days * DAY);
const past = (days: number) => new Date(Date.now() - days * DAY);
/** The inferred create() type does not expose _id for these models; the id is always set at runtime. */
const idOf = (doc: unknown) => (doc as { _id: Types.ObjectId })._id;

let superCookie: string;
let analystCookie: string;
let owner: Types.ObjectId;
let company: Types.ObjectId;
let city: Types.ObjectId;
let category: Types.ObjectId;
let seq = 0;

async function staffLogin(role: string, email: string) {
  const r = await Role.findOne({ slug: role }).select('_id').lean<{ _id: Types.ObjectId }>();
  await Admin.create({ name: `${role} seo`, email, role: r!._id, passwordHash: await hashPassword(PASSWORD) });
  const res = await request(app).post('/api/v1/auth/login').set('Origin', WEB).send({ email, password: PASSWORD, accountType: 'admin' }).expect(200);
  return cookieHeader(cookies(res));
}

/** A job with sensible defaults. Every test sets only what it is checking. */
async function makeJob(overrides: Record<string, unknown> = {}) {
  seq++;
  const slug = (overrides.slug as string) ?? `seo-job-${seq}`;
  const doc = await Job.create({
    title: `SEO role ${seq}`,
    slug,
    company,
    companyName: 'SEO Co',
    jobType: 'full_time',
    workMode: 'onsite',
    experienceLevel: 'entry',
    description: 'A test role used by the search engine tests. It has a complete description.',
    applyMethod: 'email',
    applyEmail: 'jobs@seo.example',
    status: 'published',
    postedAt: new Date(),
    lastDateToApply: null,
    locations: [city],
    category,
    ...overrides,
  } as never);
  return doc;
}

beforeAll(async () => {
  await seedDatabase({ reset: true });
  await syncRbac();
  superCookie = await staffLogin('super_admin', 'seo-super@seo.example');
  analystCookie = await staffLogin('analyst', 'seo-analyst@seo.example');
  const u = await User.create({ name: 'Seo Owner', email: 'seo-owner@seo.example', passwordHash: await hashPassword(PASSWORD), status: 'active' } as never);
  owner = idOf(u);
  const c = await Company.create({ name: 'SEO Co', slug: 'seo-co', type: 'private', description: 'A company with a published description.' } as never);
  company = idOf(c);
  const loc = await Location.create({ name: 'Seoville', slug: 'seoville', state: 'Testland', type: 'city' } as never);
  city = idOf(loc);
  const cat = await Category.create({ name: 'SEO Software', slug: 'seo-software', isActive: true } as never);
  category = idOf(cat);
  // Three live fresher jobs in the test city, so its fresher landing page meets the default threshold.
  for (let i = 0; i < 3; i++) await makeJob({ slug: `fresher-seoville-${i}`, experienceLevel: 'fresher' });
});

beforeEach(() => {
  clearSitemapCache();
});

async function sitemapUrls(kind: string): Promise<string[]> {
  const res = await request(app).get(`/api/v1/seo/sitemaps/${kind}`).expect(200);
  return [...String(res.text).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
}

describe('job sitemap: only jobs that may be shown as open', () => {
  it('includes live jobs, including ones with no deadline, and leaves out drafts, archived, deleted and expired jobs', async () => {
    const live = await makeJob({ slug: 'live-role-a', lastDateToApply: future(20) });
    const noDeadline = await makeJob({ slug: 'no-deadline-role', lastDateToApply: null });
    await makeJob({ slug: 'draft-role', status: 'draft' });
    await makeJob({ slug: 'archived-role', archivedAt: past(1) });
    const deleted = await makeJob({ slug: 'deleted-role' });
    await Job.updateOne({ _id: idOf(deleted) }, { $set: { isDeleted: true, deletedAt: new Date() } });
    await makeJob({ slug: 'expired-deadline-role', lastDateToApply: past(3) });
    await makeJob({ slug: 'expired-status-role', status: 'expired' });

    const urls = await sitemapUrls('jobs');
    expect(urls).toContain('http://localhost:5173/jobs/live-role-a');
    expect(urls).toContain('http://localhost:5173/jobs/no-deadline-role');
    expect(urls.some((u) => u.endsWith('/draft-role'))).toBe(false);
    expect(urls.some((u) => u.endsWith('/archived-role'))).toBe(false);
    expect(urls.some((u) => u.endsWith('/deleted-role'))).toBe(false);
    expect(urls.some((u) => u.endsWith('/expired-deadline-role'))).toBe(false);
    expect(urls.some((u) => u.endsWith('/expired-status-role'))).toBe(false);
    expect(idOf(live)).toBeTruthy();
    expect(idOf(noDeadline)).toBeTruthy();
  });

  it('every job URL carries a lastmod timestamp', async () => {
    const res = await request(app).get('/api/v1/seo/sitemaps/jobs').expect(200);
    expect(res.headers['content-type']).toMatch(/xml/);
    const blocks = String(res.text).split('<url>').slice(1);
    expect(blocks.length).toBeGreaterThan(0);
    for (const b of blocks) expect(b).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}T/);
  });

  it('a second page that does not exist is a 404', async () => {
    await request(app).get('/api/v1/seo/sitemaps/jobs?page=2').expect(404);
  });
});

describe('thin pages stay out of the index', () => {
  it('a category needs at least the minimum number of live jobs', async () => {
    const thin = await Category.create({ name: 'Thin Category', slug: 'thin-category', isActive: true } as never);
    await makeJob({ slug: 'thin-cat-one', category: idOf(thin) });
    const rich = await Category.create({ name: 'Rich Category', slug: 'rich-category', isActive: true } as never);
    for (let i = 0; i < 3; i++) await makeJob({ slug: `rich-cat-${i}`, category: idOf(rich) });
    const urls = await sitemapUrls('categories');
    expect(urls).toContain('http://localhost:5173/jobs/category/rich-category');
    expect(urls.some((u) => u.endsWith('/thin-category'))).toBe(false);
  });

  it('a company is listed when it has live jobs or a published description', async () => {
    await Company.create({ name: 'Empty Co', slug: 'empty-co', type: 'private', description: null } as never);
    const urls = await sitemapUrls('companies');
    expect(urls).toContain('http://localhost:5173/companies/seo-co');
    expect(urls.some((u) => u.endsWith('/empty-co'))).toBe(false);
  });

  it('a city landing appears in the landings sitemap only when a kind has enough jobs', async () => {
    const urls = await sitemapUrls('landings');
    // Seoville has three fresher jobs from earlier tests, so the fresher landing is indexable.
    expect(urls).toContain('http://localhost:5173/jobs/fresher/in/seoville');
  });
});

describe('article sitemap and scheduled publication', () => {
  const articleBase = () => ({ content: 'Body text for an article that is long enough to publish.', category: ARTICLE_CATEGORIES[0], author: owner, tags: [] });

  it('includes published articles and leaves out drafts, scheduled, noindex and canonical copies', async () => {
    await Article.create({ ...articleBase(), title: 'Shown article', slug: 'shown-article', status: 'published', publishedAt: past(1) } as never);
    await Article.create({ ...articleBase(), title: 'Draft article', slug: 'draft-article', status: 'draft', publishedAt: null } as never);
    await Article.create({ ...articleBase(), title: 'Scheduled article', slug: 'scheduled-article', status: 'published', publishedAt: future(5) } as never);
    await Article.create({ ...articleBase(), title: 'Noindex article', slug: 'noindex-article', status: 'published', publishedAt: past(1), seo: { noindex: true } } as never);
    await Article.create({ ...articleBase(), title: 'Syndicated article', slug: 'syndicated-article', status: 'published', publishedAt: past(1), seo: { canonicalUrl: 'https://elsewhere.example/a' } } as never);
    const urls = await sitemapUrls('articles');
    expect(urls).toContain('http://localhost:5173/articles/shown-article');
    expect(urls.some((u) => u.endsWith('/draft-article'))).toBe(false);
    expect(urls.some((u) => u.endsWith('/scheduled-article'))).toBe(false);
    expect(urls.some((u) => u.endsWith('/noindex-article'))).toBe(false);
    expect(urls.some((u) => u.endsWith('/syndicated-article'))).toBe(false);
  });

  it('an admin schedules an article for later: hidden until the time, then shown', async () => {
    const at = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    const created = await request(app)
      .post('/api/v1/admin/articles')
      .set('Origin', WEB)
      .set('Cookie', superCookie)
      .send({ title: 'Scheduled by admin', content: 'Long enough body text for the scheduled test article.', category: ARTICLE_CATEGORIES[0], tags: [], status: 'published', publishAt: at })
      .expect(201);
    const slug = (await Article.findById(created.body.data.id).lean<{ slug: string }>())!.slug;
    await request(app).get(`/api/v1/articles/${slug}`).expect(404);

    await Article.updateOne({ slug }, { $set: { publishedAt: past(1) } });
    await request(app).get(`/api/v1/articles/${slug}`).expect(200);
  });

  it('the admin SEO fields are saved and returned on the detail response', async () => {
    const created = await request(app)
      .post('/api/v1/admin/articles')
      .set('Origin', WEB)
      .set('Cookie', superCookie)
      .send({ title: 'Seo fields article', content: 'Long enough body text for the seo fields article test.', category: ARTICLE_CATEGORIES[0], tags: [], status: 'published', seo: { noindex: true, canonicalUrl: 'https://partner.example/copy' } })
      .expect(201);
    const row = await Article.findById(created.body.data.id).lean<{ slug: string; seo: { noindex: boolean; canonicalUrl: string } }>();
    expect(row!.seo.noindex).toBe(true);
    expect(row!.seo.canonicalUrl).toBe('https://partner.example/copy');
    await Article.updateOne({ slug: row!.slug }, { $set: { publishedAt: past(1) } });
    const detail = await request(app).get(`/api/v1/articles/${row!.slug}`).expect(200);
    expect(detail.body.data.seo).toMatchObject({ noindex: true, canonicalUrl: 'https://partner.example/copy' });
  });

  it('a canonical link must be https', async () => {
    await request(app)
      .post('/api/v1/admin/articles')
      .set('Origin', WEB)
      .set('Cookie', superCookie)
      .send({ title: 'Bad canonical', content: 'Long enough body text for the bad canonical test article.', category: ARTICLE_CATEGORIES[0], tags: [], status: 'draft', seo: { canonicalUrl: 'http://insecure.example/x' } })
      .expect(422);
  });
});

describe('per-page search settings', () => {
  it('protects editing, updates the rendered head and restores sitemap membership after removal', async () => {
    const path = '/jobs';
    const api = '/api/v1/admin/seo/pages';
    const input = { path, title: 'Editorial job directory', description: 'Current vacancies', socialTitle: 'Jobs to share', noindex: true };
    await request(app).post(api).set('Origin', WEB).set('Cookie', analystCookie).send(input).expect(403);
    await request(app).post(api).set('Origin', WEB).set('Cookie', superCookie).send({ ...input, path: '/admin' }).expect(404);
    await request(app).post(api).set('Origin', WEB).set('Cookie', superCookie).send(input).expect(200);
    const doc = await request(app).get('/api/v1/seo/document').query({ path }).expect(200);
    expect(doc.body.data).toMatchObject({ title: input.title, socialTitle: input.socialTitle, index: false });
    expect(await sitemapUrls('static')).not.toContain(WEB + path);
    await request(app).delete(api).query({ path }).set('Origin', WEB).set('Cookie', superCookie).expect(204);
    expect(await sitemapUrls('static')).toContain(WEB + path);
  });
});

describe('listing metadata report', () => {
  it('reports live duplicate job titles and company profiles without descriptions', async () => {
    await makeJob({ slug: 'repeated-title-one', title: 'Repeated SEO role' });
    await makeJob({ slug: 'repeated-title-two', title: 'Repeated SEO role' });
    const sparse = await Company.create({ name: 'Sparse SEO Co', slug: 'sparse-seo-co', type: 'private' } as never);
    await makeJob({ slug: 'sparse-seo-job', company: idOf(sparse), companyName: 'Sparse SEO Co' });
    const report = await request(app).get('/api/v1/admin/seo/overview').set('Cookie', superCookie).expect(200);
    const metadata = report.body.data.listingMetadata;
    expect(metadata.missingDescriptionSample).toEqual(expect.arrayContaining([expect.objectContaining({ slug: 'sparse-seo-co' })]));
    expect(metadata.duplicateTitleGroups).toEqual(expect.arrayContaining([expect.objectContaining({ slugs: expect.arrayContaining(['repeated-title-one', 'repeated-title-two']) })]));
  });
});

describe('managed destination report', () => {
  it('identifies a published CMS link to an unavailable managed page', async () => {
    const navigation = await CmsEntry.create({ key: 'navigation', state: 'published', version: 1,
      live: { items: [{ label: 'Employer information', url: '/employer-information' }] } });
    try {
      const report = await request(app).get('/api/v1/admin/seo/overview').set('Cookie', superCookie).expect(200);
      expect(report.body.data.brokenInternalLinks).toMatchObject({ count: 1, sample: ['/employer-information'] });
    } finally {
      await CmsEntry.deleteOne({ _id: navigation._id });
    }
  });
});

describe('public HTML without JavaScript', () => {
  it('serves listing text, canonical and structured data, preserves status codes and never counts a document read as a visitor', async () => {
    const shell = '<html><head><title>Shell</title></head><body><div id="root"></div></body></html>';
    const live = await makeJob({ slug: 'crawlable-role', title: 'Engineer & designer' });
    await makeJob({ slug: 'hidden-role', status: 'draft' });
    await makeJob({ slug: 'finished-role', lastDateToApply: past(5) });
    await recordSlugChange('job', 'old-crawlable-role', 'crawlable-role');
    const server = app.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
      const doc = (slug: string) => publicResponse('/jobs/' + slug,origin,shell);
      const livePage = await doc('crawlable-role');
      expect(livePage.status).toBe(200);
      const html = await livePage.text();
      expect(html).toContain('<h1>Engineer &amp; designer</h1>');
      expect(html).toContain('rel="canonical"');
      expect(html).toContain('"@type":"JobPosting"');
      expect(html).toContain('"@type":"BreadcrumbList"');
      expect((await Job.findById(idOf(live)).lean())?.stats.views).toBe(0);
      const expired = await doc('finished-role');
      expect(expired.headers.get('x-robots-tag')).toContain('noindex');
      expect(await expired.text()).not.toContain('"@type":"JobPosting"');
      expect((await doc('hidden-role')).status).toBe(404);
      const moved = await doc('old-crawlable-role');
      expect(moved.status).toBe(301);
      expect(moved.headers.get('location')).toBe('/jobs/crawlable-role');
      for (const path of ['/jobs/state/testland','/jobs/type/full-time','/jobs/batch/2026','/companies/seo-co']) {
        const page = await publicResponse(path,origin,shell);
        expect(page.status).toBe(200);
        expect(await page.text()).toContain('<h1>');
      }
    } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  });
});
describe('robots rules', () => {
  it('closes private areas and query variations, and points at the sitemap', async () => {
    const res = await request(app).get('/api/v1/seo/robots.txt').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.text).toContain('Disallow: /admin');
    expect(res.text).toContain('Disallow: /dashboard');
    expect(res.text).toContain('Disallow: /api/');
    expect(res.text).toContain('Disallow: /*?');
    expect(res.text).toMatch(/Sitemap: http:\/\/localhost:5173\/api\/v1\/seo\/sitemap\.xml/);
  });

  it('switching indexing off closes the whole site and empties the sitemaps', async () => {
    await SystemSetting.updateOne({ key: 'seo.indexing_enabled' }, { $set: { value: false } }, { upsert: true });
    try {
      const res = await request(app).get('/api/v1/seo/robots.txt').expect(200);
      expect(res.text.trim()).toBe('User-agent: *\nDisallow: /');
      const index = await request(app).get('/api/v1/seo/sitemap.xml').expect(200);
      expect(index.text).not.toContain('<sitemap>');
      const jobs = await sitemapUrls('jobs');
      expect(jobs).toEqual([]);
      const cfg = await request(app).get('/api/v1/seo/config').expect(200);
      expect(cfg.body.data.indexingEnabled).toBe(false);
    } finally {
      await SystemSetting.updateOne({ key: 'seo.indexing_enabled' }, { $set: { value: true } });
      clearSitemapCache();
    }
  });

  it('the pure robots builder matches the same rules when indexing is on', () => {
    expect(robotsTxt('https://site.example/', true)).toContain('Sitemap: https://site.example/api/v1/seo/sitemap.xml');
  });
});

describe('sitemap XML is escaped', () => {
  it('escapes the characters that would break XML', () => {
    expect(xmlEscape('a&b<c>"d\'e')).toBe('a&amp;b&lt;c&gt;&quot;d&apos;e');
  });
});

describe('slug resolution: redirects and gone pages', () => {
  it('a live job resolves to ok; an expired job still resolves (it is shown with its status)', async () => {
    await makeJob({ slug: 'resolve-live', lastDateToApply: future(9) });
    await makeJob({ slug: 'resolve-expired', lastDateToApply: past(2) });
    await request(app).get('/api/v1/seo/resolve?type=job&slug=resolve-live').expect(200).expect((r) => expect(r.body.data.status).toBe('ok'));
    await request(app).get('/api/v1/seo/resolve?type=job&slug=resolve-expired').expect(200).expect((r) => expect(r.body.data.status).toBe('ok'));
  });

  it('a deleted job answers 410 gone, and an unknown slug is a 404', async () => {
    const j = await makeJob({ slug: 'resolve-deleted' });
    await Job.updateOne({ _id: idOf(j) }, { $set: { isDeleted: true, deletedAt: new Date() } });
    await request(app).get('/api/v1/seo/resolve?type=job&slug=resolve-deleted').expect(410);
    await request(app).get('/api/v1/seo/resolve?type=job&slug=never-existed').expect(404);
  });

  it('an old company slug redirects to the current one', async () => {
    const c = await Company.create({ name: 'Old Brand', slug: 'old-brand', type: 'private', description: 'Old brand description.' } as never);
    await Company.updateOne({ _id: idOf(c) }, { $set: { slug: 'new-brand' } });
    await recordSlugChange('company', 'old-brand', 'new-brand');
    const res = await request(app).get('/api/v1/seo/resolve?type=company&slug=old-brand').expect(200);
    expect(res.body.data).toEqual({ status: 'redirect', path: '/companies/new-brand' });
    expect(await SlugRedirect.countDocuments({ fromSlug: 'old-brand' })).toBe(1);
  });

  it('a redirect whose target has been removed resolves to gone', async () => {
    const c = await Company.create({ name: 'Removed Target', slug: 'removed-target', type: 'private', description: 'Removed target description.' } as never);
    await recordSlugChange('company', 'was-removed', 'removed-target');
    await Company.updateOne({ _id: idOf(c) }, { $set: { isDeleted: true, deletedAt: new Date() } });
    await request(app).get('/api/v1/seo/resolve?type=company&slug=was-removed').expect(410);
  });

  it('a slug change to the same slug records nothing', async () => {
    await recordSlugChange('job', 'same-slug', 'same-slug');
    expect(await SlugRedirect.countDocuments({ fromSlug: 'same-slug' })).toBe(0);
  });
});

describe('landing pages', () => {
  it('counts live fresher jobs in a city and marks the page indexable at the threshold', async () => {
    const res = await request(app).get('/api/v1/seo/landing?kind=fresher&city=seoville').expect(200);
    expect(res.body.data.liveJobs).toBeGreaterThanOrEqual(3);
    expect(res.body.data.indexable).toBe(true);
    expect(res.body.data.canonicalPath).toBe('/jobs/fresher/in/seoville');
    expect(res.body.data.title).toBe('Fresher jobs in Seoville');
  });

  it('a thin combination is served but not indexable', async () => {
    const res = await request(app).get('/api/v1/seo/landing?kind=remote&city=seoville').expect(200);
    expect(res.body.data.liveJobs).toBe(0);
    expect(res.body.data.indexable).toBe(false);
  });

  it('a category landing with a city counts only that category', async () => {
    await makeJob({ slug: 'combo-remote-soft', workMode: 'remote', experienceLevel: 'mid' });
    const res = await request(app).get('/api/v1/seo/landing?kind=remote&category=seo-software&city=seoville').expect(200);
    expect(res.body.data.liveJobs).toBe(1);
    expect(res.body.data.canonicalPath).toBe('/jobs/remote/category/seo-software/in/seoville');
  });

  it('expired jobs never count toward a landing page', async () => {
    await makeJob({ slug: 'combo-expired-fresher', experienceLevel: 'fresher', lastDateToApply: past(4) });
    const before = await request(app).get('/api/v1/seo/landing?kind=fresher&city=seoville').expect(200);
    const count = before.body.data.liveJobs;
    await makeJob({ slug: 'combo-expired-fresher-2', experienceLevel: 'fresher', lastDateToApply: past(1) });
    const after = await request(app).get('/api/v1/seo/landing?kind=fresher&city=seoville').expect(200);
    expect(after.body.data.liveJobs).toBe(count);
  });

  it('an unknown city is a 404, and a category landing without a city is refused', async () => {
    await request(app).get('/api/v1/seo/landing?kind=fresher&city=no-such-city').expect(404);
    await request(app).get('/api/v1/seo/landing?kind=category&category=seo-software').expect(422);
    await request(app).get('/api/v1/seo/landing?kind=fresher').expect(422);
  });
});

describe('admin SEO overview', () => {
  it('an analyst cannot read it; a super admin sees sitemap sizes, expired hiding and broken application links', async () => {
    await request(app).get('/api/v1/admin/seo/overview').set('Cookie', analystCookie).expect(403);
    await makeJob({ slug: 'overview-broken', attribution: { applicationUrlStatus: 'broken', applicationUrlCheckedAt: new Date() } as never });
    const res = await request(app).get('/api/v1/admin/seo/overview').set('Cookie', superCookie).expect(200);
    const data = res.body.data;
    expect(data.indexing).toEqual({ enabled: true, landingMinJobs: 3 });
    expect(Array.isArray(data.sitemaps)).toBe(true);
    expect(data.sitemaps.map((s: { kind: string }) => s.kind)).toEqual(expect.arrayContaining(['jobs', 'articles', 'landings']));
    expect(data.brokenApplyLinks.count).toBeGreaterThanOrEqual(1);
    expect(data.brokenApplyLinks.sample.map((s: { slug: string }) => s.slug)).toContain('overview-broken');
    expect(data.expiredListingsHidden).toBeGreaterThanOrEqual(1);
  });

  it('refreshes sitemap data only for staff with SEO configuration permission', async () => {
    await request(app).post('/api/v1/admin/seo/sitemaps/refresh').set('Cookie', analystCookie).expect(403);
    const res = await request(app).post('/api/v1/admin/seo/sitemaps/refresh').set('Cookie', superCookie).expect(200);
    expect(res.body.data.totalUrls).toBeGreaterThan(0);
    expect(res.body.data.generatedAt).toEqual(expect.any(String));
    expect(res.body.data.totalUrls).toBe(res.body.data.sitemaps.reduce((sum: number, row: { urls: number }) => sum + row.urls, 0));
    expect(res.body.data.sitemaps.every((row: { generatedAt: string | null }) => Boolean(row.generatedAt))).toBe(true);
  });

  it('reports published articles with no description and duplicate titles', async () => {
    const base = { content: 'Body text for a metadata check article that is long enough to publish.', category: ARTICLE_CATEGORIES[0], author: owner, tags: [], status: 'published' };
    await Article.create({ ...base, title: 'Duplicate Metadata Title', slug: 'dup-meta-one', publishedAt: past(1) } as never);
    await Article.create({ ...base, title: 'duplicate metadata title', slug: 'dup-meta-two', publishedAt: past(1), excerpt: 'Has an excerpt' } as never);
    await Article.create({ ...base, title: 'Unique metadata article', slug: 'unique-meta', publishedAt: past(1), seo: { metaDescription: 'Described.' } } as never);
    const res = await request(app).get('/api/v1/admin/seo/overview').set('Cookie', superCookie).expect(200);
    const meta = res.body.data.articleMetadata;
    expect(meta.missingDescription).toBeGreaterThanOrEqual(1);
    expect(meta.missingDescriptionSample.map((s: { slug: string }) => s.slug)).toContain('dup-meta-one');
    expect(meta.missingDescriptionSample.map((s: { slug: string }) => s.slug)).not.toContain('unique-meta');
    const group = meta.duplicateTitleGroups.find((g: { slugs: string[] }) => g.slugs.includes('dup-meta-one'));
    expect(group).toMatchObject({ count: 2 });
    expect(group.slugs).toEqual(expect.arrayContaining(['dup-meta-one', 'dup-meta-two']));
  });

  it('the static sitemap includes the public contact and discovery pages', async () => {
    const urls = await sitemapUrls('static');
    for (const path of ['/contact', '/jobs/experienced', '/jobs/highest-paying']) expect(urls).toContain(`http://localhost:5173${path}`);
  });
});
