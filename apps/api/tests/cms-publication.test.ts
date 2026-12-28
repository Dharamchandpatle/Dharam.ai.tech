import type { HomeCms, BannerCms, CmsKey, CmsDocument, SocialMediaCms, SocialMediaLink } from '@jobsetu/shared';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { bootstrapDatabase } from '../src/db/bootstrap';
import { Admin, AuditLog, CmsBannerMetric, CmsEntry, Company, Job, Role } from '../src/models';
import { cmsService } from '../src/services/cms.service';
import { hashPassword } from '../src/utils/password';
import { env } from '../src/config/env';
import { cookieHeader, cookies, lastMailToken, PASSWORD, signUp } from './helpers';

const app = createApp();
const origin = 'http://localhost:5173';
const ownerEmail = 'release-owner@example.org';
const ownerPassword = 'Release-Owner-Test-Password';
let owner: string;
let editor: string;

async function login(email: string, password = PASSWORD) {
  return cookieHeader(cookies(await request(app).post('/api/v1/auth/login').set('Origin', origin)
    .send({ email, password, accountType: 'admin' }).expect(200)));
}

function staff(cookie = owner) {
  const agent = request(app);
  const base = '/api/v1/admin';
  const headers = { Cookie: cookie, Origin: origin };
  return {
    get: (url: string) => agent.get(base + url).set(headers),
    post: (url: string, payload: object = {}) => agent.post(base + url).set(headers).send(payload),
    patch: (url: string, payload: object) => agent.patch(base + url).set(headers).send(payload),
    put: (url: string, payload: object) => agent.put(base + url).set(headers).send(payload),
    delete: (url: string) => agent.delete(base + url).set(headers),
  };
}
const settings = () => request(app).get('/api/v1/site-settings').expect(200);
const draft = (key: CmsKey, version: number, data: object) => staff().put(`/cms/${key}/draft`, { version, draft: data });
const action = (key: CmsKey, version: number, name: string, rest: object = {}) =>
  staff().post(`/cms/${key}/actions`, { version, action: name, ...rest });
async function live(key: CmsKey, version: number): Promise<CmsDocument> {
  await action(key, version, 'review').expect(200);
  await action(key, version + 1, 'approve').expect(200);
  const result = await action(key, version + 2, 'publish').expect(200);
  return result.body.data as CmsDocument;
}

beforeAll(async () => {
  await bootstrapDatabase({}, { SEED_ADMIN_EMAIL: ownerEmail, SEED_ADMIN_PASSWORD: ownerPassword });
  const role = await Role.findOne({ slug: 'editor' }).orFail();
  const editorEmail = 'release-editor@example.org';
  await Admin.create({ name: 'Release editor', email: editorEmail, role: role._id, passwordHash: await hashPassword(PASSWORD) });
  [owner, editor] = await Promise.all([login(ownerEmail, ownerPassword), login(editorEmail)]);
});

describe('CMS release workflow', () => {
  it('restricts social settings to the Super Admin and serves only valid, ordered live profiles', async () => {
    const x: SocialMediaLink = { platform: 'x', name: 'X', url: 'https://example.org/x', enabled: true, order: 2,
      tooltip: '', openInNewTab: true, mobile: true, desktop: true, floating: true, footer: true };
    const telegram = { ...x, platform: 'telegram' as const, name: 'Telegram', url: 'https://example.org/telegram', order: 1 };
    const disabled = { ...x, platform: 'discord' as const, name: 'Discord', url: 'https://example.org/discord', enabled: false };
    const config: SocialMediaCms = { floatingEnabled: true, position: 'right', defaultExpanded: false, desktop: true, mobile: true,
      links: [x, telegram, disabled] };
    const path = '/cms/social-media';
    await request(app).get('/api/v1/admin' + path).expect(401);
    await staff(editor).get(path).expect(403);
    await staff(editor).put(path + '/draft', { version: 0, draft: config }).expect(403);
    await draft('social-media', 0, { ...config, links: [{ ...x, url: 'javascript:alert(1)' }] }).expect(422);
    await draft('social-media', 0, { ...config, links: [x, x] }).expect(422);
    await draft('social-media', 0, config).expect(200);
    expect((await settings()).body.data['cms.social-media']).toBeUndefined();
    const published = await live('social-media', 1);
    expect((await CmsEntry.findOne({ key: 'social-media' }).orFail()).live).toEqual(config);
    expect((await settings()).body.data['cms.social-media']).toEqual({ ...config, links: [telegram, x] });
    await action('social-media', published.version, 'archive').expect(200);
    expect((await settings()).body.data['cms.social-media']).toBeUndefined();
  });

  it('keeps drafts private, detects concurrent writes, publishes and restores earlier homepage versions', async () => {
    const home: HomeCms = {
      hero: { title: 'First homepage', description: '', image: null, imageAlt: '', searchPlaceholder: 'Find a role',
        trust: '', showStats: true, primary: { label: 'Browse jobs', url: '/jobs' }, secondary: null },
      sections: [{ type: 'latest', heading: 'Recent roles', description: '', enabled: true, source: 'automatic',
        items: [], limit: 4, layout: 'cards', device: 'all', cta: null }],
    };
    await request(app).get('/api/v1/admin/cms/home').expect(401);
    const candidate = await signUp(app, 'release-candidate@example.org');
    await staff(candidate.cookie).get('/cms/home').expect(403);
    await staff(editor).put('/cms/home/draft', { version: 0, draft: home }).expect(403);
    await draft('home', 0, home).expect(200);
    await staff(editor).post('/cms/home/actions', { version: 1, action: 'publish' }).expect(403);
    await staff(editor).post('/cms/home/actions', { version: 1, action: 'restore', revisionId: '000000000000000000000000' }).expect(403);
    await draft('home', 0, home).expect(409);
    expect((await settings()).body.data).not.toHaveProperty(['cms.home']);
    await action('home', 1, 'publish').expect(409);
    const first = await live('home', 1);
    expect((await settings()).body.data['cms.home']).toEqual(home);
    await draft('home', first.version, { ...home, hero: { ...home.hero, title: 'Second homepage' } }).expect(200);
    expect((await settings()).body.data['cms.home'].hero.title).toBe('First homepage');
    await action('home', first.version + 1, 'review').expect(200);
    const returned = await action('home', first.version + 2, 'reopen', { note: 'Check the title against our editorial brief.' }).expect(200);
    expect(returned.body.data.state).toBe('changes_requested');
    expect(await AuditLog.exists({ action: 'cms.reopen', 'metadata.note': 'Check the title against our editorial brief.' })).toBeTruthy();
    expect((await settings()).body.data['cms.home'].hero.title).toBe('First homepage');
    const second = await live('home', returned.body.data.version);
    const restored = await action('home', second.version, 'restore', { revisionId: first.revisions[0]!.id }).expect(200);
    expect(restored.body.data.draft.hero.title).toBe('First homepage');
    expect((await settings()).body.data['cms.home'].hero.title).toBe('Second homepage');
    await live('home', restored.body.data.version);
    expect((await settings()).body.data['cms.home'].hero.title).toBe('First homepage');
  });

  it('keeps the ordered navigation draft private, validates duplicate destinations and renders the saved order publicly', async () => {
    const nav = { items: [
      { label: 'Companies', url: '/companies', enabled: true, device: 'all', children: [{ label: 'Updates', url: '/articles' }] },
      { label: 'Jobs', url: '/jobs', enabled: true, device: 'all', children: [{ label: 'Remote', url: '/jobs/remote' }] },
    ] };
    const version = (await CmsEntry.findOne({ key: 'navigation' }).lean())?.version ?? 0;
    await draft('navigation', version, nav).expect(200);
    expect((await settings()).body.data['cms.navigation']).toBeUndefined();
    await draft('navigation', version + 1, { items: [...nav.items, { label: 'Duplicate', url: '/jobs', enabled: true, device: 'all', children: [] }] }).expect(422);
    const published = await live('navigation', version + 1);
    expect((await settings()).body.data['cms.navigation'].items.map((item: { label: string }) => item.label)).toEqual(['Companies', 'Jobs']);
    expect(published.publishedVersion).toBeGreaterThan(0);
    expect(published.revisions[0]).toMatchObject({ action: 'publish', value: nav, editor: { email: ownerEmail } });
  });

  it('requires rejection reasons and durably schedules a single publication with cancellation and retry state', async () => {
    const home: HomeCms = { hero: { title: 'Scheduled homepage', description: '', image: null, imageAlt: '', searchPlaceholder: '', trust: '', showStats: true, primary: null, secondary: null }, sections: [] };
    const version = (await CmsEntry.findOne({ key: 'home' }).lean())?.version ?? 0;
    const publicBefore = (await settings()).body.data['cms.home'];
    await draft('home', version, home).expect(200);
    await action('home', version + 1, 'review').expect(200);
    await action('home', version + 2, 'reject', { note: 'Needs a source review.' }).expect(200);
    const rejected = await CmsEntry.findOne({ key: 'home' }).orFail();
    expect(rejected.state).toBe('rejected');
    expect((await staff().get('/cms/home').expect(200)).body.data.reviewNote).toBe('Needs a source review.');
    expect((await settings()).body.data['cms.home']).toEqual(publicBefore);
    const current = rejected.version;
    await draft('home', current, home).expect(200);
    await action('home', current + 1, 'review').expect(200);
    await action('home', current + 2, 'approve').expect(200);
    await action('home', current + 3, 'schedule').expect(422);
    const scheduledAt = new Date(Date.now() + 3_600_000).toISOString();
    const scheduled = await action('home', current + 3, 'schedule', { scheduledAt }).expect(200);
    expect(scheduled.body.data.scheduledAt).toBe(scheduledAt);
    expect((await settings()).body.data['cms.home']).toEqual(publicBefore);
    await action('home', scheduled.body.data.version, 'cancel_schedule').expect(200);
    expect((await settings()).body.data['cms.home']).toEqual(publicBefore);
    const again = await action('home', scheduled.body.data.version + 1, 'schedule', { scheduledAt: new Date(Date.now() + 3_600_000).toISOString() }).expect(200);
    await CmsEntry.updateOne({ key: 'home' }, { $set: { scheduledAt: new Date(Date.now() - 1_000) } });
    const runs = await Promise.all([cmsService.publishDue(), cmsService.publishDue()]);
    expect(runs.reduce((total, result) => total + result.published, 0)).toBe(1);
    expect((await settings()).body.data['cms.home']).toEqual(home);
    const row = await CmsEntry.findOne({ key: 'home' }).orFail();
    expect(row.scheduleAttempts).toBe(0);
    expect(row.scheduledAt).toBeNull();
    expect(again.body.data.state).toBe('approved');
  });

  it('requires owner review for policy publication and rejects unrecognized or unsafe destinations', async () => {
    const page = { title: 'Cookie policy test', slug: 'cookies-fixture', description: '', content: '# Owner-supplied text', metaTitle: '', metaDescription: '', ownerReviewed: false };
    await draft('cookie-policy', 0, page).expect(200);
    await action('cookie-policy', 1, 'review').expect(200);
    await action('cookie-policy', 2, 'approve').expect(200);
    await action('cookie-policy', 3, 'publish').expect(400);
    expect((await settings()).body.data['cms.cookie-policy']).toBeUndefined();
    await draft('cookie-policy', 3, { ...page, ownerReviewed: true }).expect(200);
    const published = await live('cookie-policy', 4);
    const nav = { items: [{ label: 'Cookies', url: '/pages/cookies-fixture', enabled: true, device: 'all', children: [] }] };
    const navVersion = (await CmsEntry.findOne({ key: 'navigation' }).lean())?.version ?? 0;
    await draft('navigation', navVersion, nav).expect(200);
    const publishedNav = await live('navigation', navVersion + 1);
    await action('cookie-policy', published.version, 'archive').expect(409);
    await action('navigation', publishedNav.version, 'archive').expect(200);
    await action('cookie-policy', published.version, 'archive').expect(200);
    expect((await settings()).body.data['cms.cookie-policy']).toBeUndefined();
    for (const url of ['//example.org', '/unregistered-page', 'javascript:alert(1)', 'https://', 'https://user:pw@example.org']) {
      await draft('navigation', publishedNav.version + 1, { items: [{ label: 'Unsafe', url, enabled: true, device: 'all', children: [] }] }).expect(422);
    }
    await draft('preferences', 0, { timezone: 'Bad/Zone', pageSize: 20, defaultExpiryDays: null,
      features: { newsletter: true, websiteAnalytics: true, promotions: true } }).expect(422);
  });

  it('counts engagement only for live active banners and returns dashboard data under staff access', async () => {
    const template: BannerCms['items'][number] = { id: 'test-cms-banner', type: 'promotion', title: 'Hiring alert',
      description: 'Banner test', image: null, mobileImage: null, imageAlt: '', cta: { label: 'Browse', url: '/jobs' },
      placement: 'home_top', priority: 1, startsAt: null, endsAt: null, active: true, audience: 'everyone', device: 'all', dismissible: true };
    const send = (id: string, event: string, path = '/jobs') => request(app).post('/api/v1/analytics/banner')
      .send({ id, event, ...(['landing', 'referral'].includes(event) ? { path } : {}) });
    await draft('banners', 0, { items: [template, { ...template, id: 'future-banner', startsAt: new Date(Date.now() + 86400000).toISOString() }] }).expect(200);
    await send(template.id, 'impression').expect(204);
    expect(await CmsBannerMetric.countDocuments()).toBe(0);
    await live('banners', 1);
    await send(template.id, 'impression').set('Sec-GPC', '1').expect(204);
    await send('future-banner', 'impression').expect(204);
    await send(template.id, 'impression').expect(204);
    await send(template.id, 'click').expect(204);
    await send(template.id, 'landing').set('DNT', '1').expect(204);
    await send(template.id, 'referral').set('Sec-GPC', '1').expect(204);
    await send(template.id, 'landing', '/articles').expect(204);
    await send(template.id, 'landing').expect(204);
    await send(template.id, 'referral').expect(204);
    const overview = await staff().get('/cms/overview').expect(200);
    expect(overview.body.data.site).toMatchObject({ activeBanners: 1,
      bannerPerformance: [{ id: template.id, title: template.title, impressions: 1, clicks: 1, landings: 1, referrals: 1 },
        { id: 'future-banner', impressions: 0, clicks: 0, landings: 0, referrals: 0 }] });
    expect((await staff(editor).get('/cms/overview').expect(200)).body.data.site).toBeUndefined();
  });

  it('removes a sponsored job campaign from public settings when the listing closes', async () => {
    const company = await Company.create({ name: 'Campaign Test Co', slug: 'campaign-test-co', type: 'private' });
    await Job.create({ title: 'Campaign test role', slug: 'campaign-test-role', company: company._id,
      companyName: company.name, jobType: 'full_time', workMode: 'onsite', experienceLevel: 'entry',
      description: 'A published role used to verify that closed sponsored jobs are withdrawn.',
      applyMethod: 'email', applyEmail: 'jobs@campaign.example', status: 'published', postedAt: new Date() });
    const campaign: BannerCms['items'][number] = { id: 'campaign-job', type: 'promotion', title: 'Campaign job',
      description: '', advertiser: 'Campaign Test Co', promotionKind: 'sponsored_job', entitySlug: 'campaign-test-role',
      image: null, mobileImage: null, imageAlt: '', cta: null,
      placement: 'home_top', priority: 1, startsAt: null, endsAt: null, active: true,
      audience: 'everyone', device: 'all', dismissible: false };
    const current = await CmsEntry.findOne({ key: 'banners' }).orFail();
    await draft('banners', current.version, { items: [campaign] }).expect(200);
    await live('banners', current.version + 1);
    expect((await settings()).body.data['cms.banners'].items).toEqual(expect.arrayContaining([expect.objectContaining({ id: campaign.id })]));
    await Job.updateOne({ slug: 'campaign-test-role' }, { $set: { status: 'closed' } });
    expect((await settings()).body.data['cms.banners'].items).toEqual([]);
  });

  it('enforces article reviewer permissions, keeps scheduled content private, and restores revisions', async () => {
    const original = { title: 'An editorial release test', slug: 'editorial-release-test', authorName: 'Editorial team',
      content: '# Release heading\n\n**Important** and <script>dangerous</script>.', bodyFormat: 'markdown',
      category: 'hiring_news', coverAlt: 'Editorial image', officialSourceUrl: 'https://example.org/release' };
    const row = (await staff(editor).post('/articles', original).expect(201)).body.data;
    const path = `/articles/${row.id}`;
    await staff(editor).patch(path, { status: 'review', expectedUpdatedAt: row.updatedAt }).expect(200);
    await staff(editor).patch(path, { status: 'approved' }).expect(403);
    await staff().patch(path, { status: 'published' }).expect(409);
    const approved = (await staff().patch(path, { status: 'approved' }).expect(200)).body.data;
    const schedule = new Date(Date.now() + 86_400_000).toISOString();
    await staff().patch(path, { status: 'published', publishAt: schedule, expectedUpdatedAt: approved.updatedAt }).expect(200);
    await request(app).get(`/api/v1/articles/${original.slug}`).expect(404);
    expect((await staff().get('/articles?status=scheduled').expect(200)).body.data).toEqual([expect.objectContaining({ slug: original.slug })]);
    expect((await staff().get('/cms/overview').expect(200)).body.data.articles.scheduled).toBe(1);
    await staff(editor).patch(path, { content: 'An unauthorized edit of a scheduled article.' }).expect(403);
    await staff().patch(path, { publishAt: null, expectedUpdatedAt: row.updatedAt }).expect(409);
    await staff().patch(path, { publishAt: null }).expect(200);
    const publicPage = (await request(app).get(`/api/v1/articles/${original.slug}`).expect(200)).body.data;
    expect(publicPage).toMatchObject({ markdown: original.content, authorName: original.authorName, officialSourceUrl: original.officialSourceUrl });
    const current = (await staff().get(path).expect(200)).body.data;
    expect(current.revisions).toHaveLength(4);
    await staff().post(`${path}/revisions/${current.revisions.at(-1).id}/restore`).expect(200);
    await request(app).get(`/api/v1/articles/${original.slug}`).expect(404);
  });

  it('checks image metadata and references, replaces bytes at the same URL and deletes unused uploads', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kv1sAAAAASUVORK5CYII=', 'base64');
    const upload = (name: string) => request(app).post(`/api/v1/admin/media?name=${name}`).set({ Cookie: owner, Origin: origin, 'Content-Type': 'image/png' }).send(png);
    await upload('pixel.svg').expect(400);
    const used = (await upload('pixel.png').expect(201)).body.data;
    expect(used).toMatchObject({ width: 1, height: 1, type: 'image/png' });
    await staff().patch(`/media/${used.id}`, { title: 'Test thumbnail', alt: 'Pixel', tags: ['Covers'] }).expect(200);
    expect((await staff().get('/media?tag=covers&q=thumbnail').expect(200)).body.data).toEqual([expect.objectContaining({ id: used.id, title: 'Test thumbnail' })]);
    await draft('branding', 0, { name: 'DharamAiTech', tagline: '', description: '', logo: null, darkLogo: null, mobileLogo: used.path, favicon: null,
      primary: null, secondary: null, contact: '', supportEmail: null, metaTitle: '', metaDescription: '', socialImage: null }).expect(200);
    const referenced = await staff().get(`/media/${used.id}/references`).expect(200);
    expect(referenced.body.data).toContainEqual({ type: 'CMS document', label: 'branding' });
    await staff().delete(`/media/${used.id}`).expect(409);
    const replacement = await request(app).put(`/api/v1/admin/media/${used.id}?name=replacement.png`).set({ Cookie: owner, Origin: origin, 'Content-Type': 'image/png' }).send(png).expect(200);
    expect(replacement.body.data.path).toBe(used.path);
    await request(app).get(used.path).expect(200);
    const unused = (await upload('unused.png').expect(201)).body.data;
    await staff().delete(`/media/${unused.id}`).expect(204);
    await request(app).get(unused.path).expect(404);
  });

  it('enforces deployment registration, verification and job review policies without changing existing staff access', async () => {
    const candidate = await signUp(app, 'verification-policy@example.org');
    const token = lastMailToken('verify_email');
    const company = await Company.create({ name: 'Review stage company', slug: 'review-stage-company', type: 'private' });
    const flags = { ALLOW_USER_REGISTRATION: false, ALLOW_EMPLOYER_REGISTRATION: false, REQUIRE_VERIFIED_JOBSEEKER_WORKSPACE: true, REQUIRE_STAFF_JOB_REVIEW: true };
    const previous = Object.fromEntries(Object.keys(flags).map((key) => [key, env[key as keyof typeof flags]]));
    Object.assign(env, flags);
    try {
      await request(app).post('/api/v1/auth/register').send({ name: 'Registration fixture', email: 'closed@example.org', password: PASSWORD }).expect(403);
      await request(app).post('/api/v1/auth/employer/register').send({ name: 'Hiring fixture', email: 'closed-employer@example.org', password: PASSWORD,
        companyName: 'Review stage company' }).expect(403);
      await request(app).get('/api/v1/me/saved-jobs').set('Cookie', candidate.cookie).expect(403);
      await request(app).post('/api/v1/auth/verify-email').send({ token }).expect(200);
      await request(app).get('/api/v1/me/saved-jobs').set('Cookie', candidate.cookie).expect(200);
      const input = { title: 'Approval policy job', companyId: String(company._id), description: 'A fixture for verifying approval before publication.',
        applyUrl: 'https://example.org/jobs/policy-fixture', jobType: 'full_time', workMode: 'remote', experienceLevel: 'entry' };
      await staff().post('/jobs', { ...input, publishNow: true }).expect(409);
      const created = await staff().post('/jobs', input).expect(201);
      const path = `/jobs/${created.body.data.id}/status`;
      await staff().post(path, { action: 'publish' }).expect(409);
      await staff().post(path, { action: 'submit_for_review' }).expect(200);
      await staff().post(path, { action: 'approve' }).expect(200);
      await staff().post(path, { action: 'publish' }).expect(200);
    } finally {
      Object.assign(env, previous);
    }
  });
});
