import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Types } from 'mongoose';
import { createApp } from '../src/app';
import { syncRbac } from '../src/db/rbac';
import { seedDatabase } from '../src/db/seed';
import { Admin, AuditLog, Category, Job, Role, SystemSetting } from '../src/models';
import { hashPassword } from '../src/utils/password';
import { cookieHeader, cookies, PASSWORD } from './helpers';

const app = createApp();
const WEB = 'http://localhost:5173';
const cookieFor: Record<string, string> = {};

async function staff(role: string) {
  const email = `catalog-${role}@catalog.example`;
  const r = await Role.findOne({ slug: role }).select('_id').lean<{ _id: Types.ObjectId }>();
  await Admin.create({ name: `${role} catalog`, email, role: r!._id, passwordHash: await hashPassword(PASSWORD) });
  const res = await request(app).post('/api/v1/auth/login').set('Origin', WEB).send({ email, password: PASSWORD, accountType: 'admin' }).expect(200);
  cookieFor[role] = cookieHeader(cookies(res));
}

const as = (role: string) => ({
  get: (p: string) => request(app).get(`/api/v1/admin${p}`).set('Cookie', cookieFor[role]!),
  post: (p: string, body: object) => request(app).post(`/api/v1/admin${p}`).set('Origin', WEB).set('Cookie', cookieFor[role]!).send(body),
  patch: (p: string, body: object) => request(app).patch(`/api/v1/admin${p}`).set('Origin', WEB).set('Cookie', cookieFor[role]!).send(body),
  del: (p: string) => request(app).delete(`/api/v1/admin${p}`).set('Origin', WEB).set('Cookie', cookieFor[role]!),
});

const ROLES = ['super_admin', 'admin', 'job_manager', 'editor', 'moderator', 'analyst'];

beforeAll(async () => {
  await seedDatabase({ reset: true });
  await syncRbac();
  for (const r of ROLES) await staff(r);
});

describe('category management: role matrix', () => {
  it('reading categories: only roles with category:read may list them', async () => {
    const allowed = ['super_admin', 'admin', 'job_manager', 'editor'];
    for (const role of ROLES) {
      const res = await as(role).get('/categories');
      expect({ role, status: res.status }).toEqual({ role, status: allowed.includes(role) ? 200 : 403 });
    }
  });

  it('creating: admin and super admin can; job managers and editors cannot (they only read the catalogue)', async () => {
    await as('job_manager').post('/categories', { name: 'Manager attempt' }).expect(403);
    await as('editor').post('/categories', { name: 'Editor attempt' }).expect(403);
    await as('analyst').post('/categories', { name: 'Analyst attempt' }).expect(403);
    const res = await as('admin').post('/categories', { name: 'Hospitality Services' }).expect(201);
    expect(res.body.data.slug).toBe('hospitality-services');
    expect(res.body.data.isDeleted).toBe(false);
  });

  it('soft delete is refused by a role without category:delete (admin has it, job manager does not)', async () => {
    const created = await as('admin').post('/categories', { name: 'Temporary Category' }).expect(201);
    await as('job_manager').del(`/categories/${created.body.data.id}`).expect(403);
  });
});

describe('category validation and duplicates', () => {
  it('rejects names that are too short and parents that are missing', async () => {
    await as('admin').post('/categories', { name: 'A' }).expect(422);
    await as('admin').post('/categories', { name: 'Valid name', parent: '64b000000000000000000000' }).expect(400);
  });

  it('refuses a duplicate name instead of creating a second record with the same slug', async () => {
    await as('admin').post('/categories', { name: 'Unique Name Test' }).expect(201);
    const res = await as('admin').post('/categories', { name: 'unique name test!' }).expect(409);
    expect(res.body.error.message).toMatch(/already exists/);
  });

  it('rejects nested children and refuses to move a parent under its own child', async () => {
    const root = (await as('admin').post('/categories', { name: 'Classification root' }).expect(201)).body.data.id;
    const child = (await as('admin').post('/categories', { name: 'Classification child', parent: root }).expect(201)).body.data.id;
    await as('admin').post('/categories', { name: 'Classification grandchild', parent: child }).expect(409);
    await as('admin').patch('/categories/' + root, { parent: child }).expect(409);
  });

  it('finds a skill by alias and rejects another skill using the same name or alias', async () => {
    const created = await as('admin').post('/skills', { name: 'Catalog Overlap Testing', aliases: ['COT alias'] }).expect(201);
    const matching = await as('admin').get('/skills?q=COT%20alias&active=true').expect(200);
    expect(matching.body.data.map((row: { id: string }) => row.id)).toEqual([created.body.data.id]);
    await as('admin').post('/skills', { name: 'COT alias' }).expect(409);
    await as('admin').post('/skills', { name: 'Other testing practice', aliases: ['catalog overlap testing'] }).expect(409);
  });

  it('an update that changes nothing is refused, and a rename moves the slug', async () => {
    const created = await as('admin').post('/categories', { name: 'Rename Me Category' }).expect(201);
    await as('admin').patch(`/categories/${created.body.data.id}`, {}).expect(422);
    const renamed = await as('admin').patch(`/categories/${created.body.data.id}`, { name: 'Renamed Category Name' }).expect(200);
    expect(renamed.body.data.slug).toBe('renamed-category-name');
  });
});

describe('safe delete, restore and permanent removal', () => {
  it('a category that active jobs use cannot be deleted, and the reason gives the count', async () => {
    const job = await Job.findOne({ status: 'published', category: { $ne: null } }).select('category').lean<{ category: Types.ObjectId }>();
    const res = await as('admin').del(`/categories/${job!.category}`).expect(409);
    expect(res.body.error.message).toMatch(/still uses? this category|still use this category/);
    const stillThere = await Category.findById(job!.category).lean();
    expect(stillThere).not.toBeNull();
  });

  it('delete hides the record, the deleted view shows it, and restore brings it back', async () => {
    const created = await as('admin').post('/categories', { name: 'Recoverable Category' }).expect(201);
    const id = created.body.data.id;
    await as('admin').del(`/categories/${id}`).expect(204);
    const visible = await as('admin').get('/categories?q=Recoverable').expect(200);
    expect(visible.body.data).toHaveLength(0);
    const deleted = await as('admin').get('/categories?q=Recoverable&deleted=true').expect(200);
    expect(deleted.body.data.map((c: { id: string }) => c.id)).toContain(id);
    await as('admin').post(`/categories/${id}/restore`, {}).expect(200);
    const back = await as('admin').get('/categories?q=Recoverable').expect(200);
    expect(back.body.data.map((c: { id: string }) => c.id)).toContain(id);
  });

  it('permanent removal is for the super admin only, and only after a soft delete', async () => {
    const created = await as('admin').post('/categories', { name: 'Purge Candidate Category' }).expect(201);
    const id = created.body.data.id;
    await as('admin').del(`/categories/${id}/purge`).expect(403);
    await as('super_admin').del(`/categories/${id}/purge`).expect(409);
    await as('admin').del(`/categories/${id}`).expect(204);
    await as('admin').del(`/categories/${id}/purge`).expect(403);
    await as('super_admin').del(`/categories/${id}/purge`).expect(204);
    await as('super_admin').get(`/categories/${id}`).expect(404);
  });

  it('every change is recorded in the audit log with the actor', async () => {
    const entries = await AuditLog.find({ 'resource.type': 'Category' }).lean<{ action: string; actor: { email: string } }[]>();
    const actions = entries.map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['category.create', 'category.update', 'category.delete', 'category.restore', 'category.purge']));
    expect(entries.some((e) => e.actor.email === 'catalog-admin@catalog.example')).toBe(true);
  });
});

describe('skills and locations share the same rules', () => {
  it('a skill can be created by an admin and cannot be created by an editor', async () => {
    await as('editor').post('/skills', { name: 'Rust' }).expect(403);
    const res = await as('admin').post('/skills', { name: 'Rust Programming', aliases: ['rust'] }).expect(201);
    expect(res.body.data.aliases).toEqual(['rust']);
  });

  it('a location must use a known type', async () => {
    await as('admin').post('/locations', { name: 'Bengaluru City', type: 'village' }).expect(422);
    const ok = await as('admin').post('/locations', { name: 'Mysuru City', type: 'city', state: 'Karnataka' }).expect(201);
    expect(ok.body.data.slug).toBe('mysuru-city');
  });

  it('a skill used by jobs is protected from deletion', async () => {
    const job = await Job.findOne({ status: 'published', skills: { $exists: true, $ne: [] } }).select('skills').lean<{ skills: Types.ObjectId[] }>();
    await as('admin').del(`/skills/${job!.skills[0]}`).expect(409);
  });
});

describe('site settings: typed values and a public boundary', () => {
  it('the super admin can change a setting; the value must match its declared type', async () => {
    await as('super_admin').patch('/settings/site.announcement', { value: 'Campus drives this month' }).expect(200);
    const bad = await as('super_admin').patch('/settings/site.announcement', { value: 42 }).expect(400);
    expect(bad.body.error.message).toMatch(/string value/);
    const stored = await SystemSetting.findOne({ key: 'site.announcement' }).lean<{ value: string }>();
    expect(stored!.value).toBe('Campus drives this month');
  });

  it('admins can read settings but cannot change them; analysts cannot read them', async () => {
    await as('admin').get('/settings').expect(200);
    await as('admin').patch('/settings/site.announcement', { value: 'Changed by admin' }).expect(403);
    await as('analyst').get('/settings').expect(403);
  });

  it('only public settings reach visitors', async () => {
    const res = await request(app).get('/api/v1/site-settings').expect(200);
    expect(res.body.data['site.announcement']).toBe('Campus drives this month');
    expect(res.body.data).not.toHaveProperty('jobs.default_listing_days');
  });

  it('setting changes are recorded with before and after values', async () => {
    const entry = await AuditLog.findOne({ action: 'setting.update' }).lean<{ changes: { after: Record<string, unknown> } }>();
    expect(entry).not.toBeNull();
    expect(entry!.changes.after).toHaveProperty('site.announcement');
  });

  it('unknown setting keys are not found', async () => {
    await as('super_admin').patch('/settings/no.such.key', { value: 'x' }).expect(404);
  });
});
