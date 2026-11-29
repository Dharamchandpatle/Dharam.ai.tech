import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Types } from 'mongoose';
import { createApp } from '../src/app';
import { syncRbac } from '../src/db/rbac';
import { seedDatabase } from '../src/db/seed';
import { Admin, Article, AuditLog, Role } from '../src/models';
import { hashPassword } from '../src/utils/password';
import { cookieHeader, cookies, PASSWORD, signUp } from './helpers';

const app = createApp();
const WEB = 'http://localhost:5173';

const cookieFor: Record<string, string> = {};

async function staff(role: string, email: string) {
  const r = await Role.findOne({ slug: role }).select('_id').lean<{ _id: Types.ObjectId }>();
  await Admin.create({ name: `${role} writer`, email, role: r!._id, passwordHash: await hashPassword(PASSWORD) });
  const res = await request(app).post('/api/v1/auth/login').set('Origin', WEB).send({ email, password: PASSWORD, accountType: 'admin' }).expect(200);
  cookieFor[role] = cookieHeader(cookies(res));
}

beforeAll(async () => {
  await seedDatabase({ reset: true });
  await syncRbac();
  await staff('super_admin', 'articles-super@content.example');
  await staff('editor', 'articles-editor@content.example');
  await staff('analyst', 'articles-analyst@content.example');
});

const article = (overrides: Record<string, unknown> = {}) => ({
  title: 'Guide to batch eligibility lines',
  content: 'First paragraph explains batch lines in plain words.\n\nSecond paragraph gives an example.',
  category: 'hiring_news',
  tags: ['eligibility'],
  ...overrides,
});

describe('public articles: only published content is visible', () => {
  let draftSlug: string;
  let publishedSlug: string;

  it('an editor can create a draft, and the public never sees it', async () => {
    const res = await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.editor!).send(article({ title: 'Editor draft about results' })).expect(201);
    expect(res.body.data.status).toBe('draft');
    draftSlug = res.body.data.slug;
    await request(app).get(`/api/v1/articles/${draftSlug}`).expect(404);
    const list = await request(app).get('/api/v1/articles').expect(200);
    expect(list.body.data.map((a: { slug: string }) => a.slug)).not.toContain(draftSlug);
  });

  it('an editor cannot publish, so the same request is refused with a clear reason', async () => {
    const res = await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.editor!).send(article({ status: 'published' })).expect(403);
    expect(res.body.error.message).toMatch(/cannot publish/);
  });

  it('the Super Admin publishes, and the article appears on the public list and detail', async () => {
    const res = await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.super_admin!).send(article({ status: 'published' })).expect(201);
    publishedSlug = res.body.data.slug;
    const detail = await request(app).get(`/api/v1/articles/${publishedSlug}`).expect(200);
    expect(detail.body.data.title).toBe('Guide to batch eligibility lines');
    expect(detail.body.data.paragraphs).toEqual(['First paragraph explains batch lines in plain words.', 'Second paragraph gives an example.']);
    expect(detail.body.data.readMinutes).toBeGreaterThanOrEqual(1);
  });

  it('archived and deleted articles disappear from the public site', async () => {
    const created = await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.super_admin!).send(article({ title: 'Archived notice to remove', status: 'published' })).expect(201);
    const id = created.body.data.id;
    const slug = created.body.data.slug;
    await request(app).patch(`/api/v1/admin/articles/${id}`).set('Origin', WEB).set('Cookie', cookieFor.super_admin!).send({ status: 'archived' }).expect(200);
    await request(app).get(`/api/v1/articles/${slug}`).expect(404);
    await request(app).patch(`/api/v1/admin/articles/${id}`).set('Origin', WEB).set('Cookie', cookieFor.super_admin!).send({ status: 'published' }).expect(200);
    await request(app).get(`/api/v1/articles/${slug}`).expect(200);
    await request(app).delete(`/api/v1/admin/articles/${id}`).set('Origin', WEB).set('Cookie', cookieFor.super_admin!).expect(204);
    await request(app).get(`/api/v1/articles/${slug}`).expect(404);
  });

  it('list filters by category and keyword, and paginates', async () => {
    await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.super_admin!).send(article({ title: 'Company news about a new campus', category: 'company_update', status: 'published' })).expect(201);
    const byCategory = await request(app).get('/api/v1/articles?category=company_update').expect(200);
    expect(byCategory.body.data.every((a: { category: string }) => a.category === 'company_update')).toBe(true);
    const byWord = await request(app).get('/api/v1/articles?q=campus').expect(200);
    expect(byWord.body.data.map((a: { title: string }) => a.title)).toEqual(['Company news about a new campus']);
    const paged = await request(app).get('/api/v1/articles?limit=1&page=1').expect(200);
    expect(paged.body.data).toHaveLength(1);
    expect(paged.body.meta.pagination.limit).toBe(1);
    void publishedSlug;
  });

  it('counts a view on the public detail page without changing what the reader sees', async () => {
    const created = await request(app)
      .post('/api/v1/admin/articles')
      .set('Origin', WEB)
      .set('Cookie', cookieFor.super_admin!)
      .send(article({ title: 'View counting article', status: 'published' }))
      .expect(201);
    const slug = created.body.data.slug;
    await request(app).get(`/api/v1/articles/${slug}`).expect(200);
    await new Promise((r) => setTimeout(r, 50));
    const admin = await request(app).get(`/api/v1/admin/articles?q=${encodeURIComponent('View counting')}`).set('Cookie', cookieFor.super_admin!).expect(200);
    expect(admin.body.data[0].views).toBeGreaterThanOrEqual(1);
  });
});

describe('article validation and safety', () => {
  it('refuses a javascript: cover image, an unknown category and control characters', async () => {
    await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.editor!).send(article({ coverImageUrl: 'javascript:alert(1)' })).expect(422);
    await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.editor!).send(article({ category: 'gossip' })).expect(422);
    await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.editor!).send(article({ content: 'Bad\u0007bell character inside the body text.' })).expect(422);
  });

  it('stores markup as plain text: it comes back as text and is never executed as HTML', async () => {
    const res = await request(app)
      .post('/api/v1/admin/articles')
      .set('Origin', WEB)
      .set('Cookie', cookieFor.super_admin!)
      .send(article({ title: 'Markup stays as text', content: 'Look: <script>alert(1)</script> is shown as text, not run.', status: 'published' }))
      .expect(201);
    const detail = await request(app).get(`/api/v1/articles/${res.body.data.slug}`).expect(200);
    expect(detail.body.data.paragraphs[0]).toContain('<script>alert(1)</script>');
  });

  it('a slug is unique even when two articles have the same title', async () => {
    const a = await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.super_admin!).send(article({ title: 'Same title twice here' })).expect(201);
    const b = await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.super_admin!).send(article({ title: 'Same title twice here' })).expect(201);
    expect(a.body.data.slug).not.toBe(b.body.data.slug);
  });

  it('a cover image must be a web link', async () => {
    const ok = await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.super_admin!).send(article({ coverImageUrl: 'https://example.com/cover.jpg' })).expect(201);
    expect(ok.body.data.coverImageUrl).toBe('https://example.com/cover.jpg');
  });
});

describe('authorization on article writes', () => {
  it('anonymous visitors cannot write, and an analyst (no article:create) is refused', async () => {
    await request(app).post('/api/v1/admin/articles').set('Origin', WEB).send(article()).expect(401);
    await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.analyst!).send(article()).expect(403);
  });

  it('a job seeker cannot reach the staff article routes at all', async () => {
    const seeker = await signUp(app, 'reader-not-staff@content.example');
    await request(app).get('/api/v1/admin/articles').set('Cookie', seeker.cookie).expect(403);
  });

  it('editors cannot delete articles (article:delete is not in their role)', async () => {
    const created = await request(app).post('/api/v1/admin/articles').set('Origin', WEB).set('Cookie', cookieFor.editor!).send(article({ title: 'Editor keeps this one' })).expect(201);
    await request(app).delete(`/api/v1/admin/articles/${created.body.data.id}`).set('Origin', WEB).set('Cookie', cookieFor.editor!).expect(403);
  });

  it('every write is recorded in the audit log with the actor', async () => {
    const entries = await AuditLog.find({ 'resource.type': 'Article' }).lean<{ action: string; actor: { email: string } }[]>();
    expect(entries.map((e) => e.action)).toEqual(expect.arrayContaining(['article.create', 'article.update']));
    expect(entries.some((e) => e.actor.email === 'articles-editor@content.example')).toBe(true);
  });

  it('the database holds the article with its author and no plain-text password fields', async () => {
    const doc = await Article.findOne({ status: 'published' }).lean<{ author: Types.ObjectId; content: string }>();
    expect(doc!.author).toBeTruthy();
    expect(JSON.stringify(doc)).not.toMatch(/passwordHash/);
  });

  it('user signup still works alongside the content routes (sanity)', async () => {
    await signUp(app, 'content-sanity@content.example');
  });
});
