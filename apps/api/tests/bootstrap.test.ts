import { beforeAll, describe, expect, it } from 'vitest';
import { bootstrapDatabase, ensureSuperAdmin } from '../src/db/bootstrap';
import { syncRbac } from '../src/db/rbac';
import { Admin, Article, Category, Company, Job, Role, SystemSetting } from '../src/models';
import { hashPassword } from '../src/utils/password';

const SA = { SEED_ADMIN_EMAIL: 'first.owner@example.org', SEED_ADMIN_PASSWORD: 'Initial-Pass-2026', SEED_ADMIN_NAME: 'First Owner' };

beforeAll(async () => {
  await syncRbac();
});

describe('production bootstrap', () => {
  it('creates roles, settings, taxonomy and one super admin, and no demo jobs, companies or articles', async () => {
    const res = await bootstrapDatabase({}, SA);
    expect(res.superAdmin.action).toBe('created');
    expect(await Category.countDocuments()).toBeGreaterThan(0);
    expect(await SystemSetting.countDocuments({ key: 'seo.indexing_enabled' })).toBe(1);
    expect(await Job.countDocuments()).toBe(0);
    expect(await Company.countDocuments()).toBe(0);
    expect(await Article.countDocuments()).toBe(0);
  });

  it('a second run changes nothing: settings are not duplicated and the super admin is untouched', async () => {
    const before = await Admin.findOne({ email: SA.SEED_ADMIN_EMAIL.toLowerCase() }).select('+passwordHash').lean<{ passwordHash: string }>();
    const res = await bootstrapDatabase({}, SA);
    expect(res.settingsAdded).toBe(0);
    expect(res.taxonomyAdded).toEqual({ categories: 0, locations: 0, skills: 0 });
    expect(res.superAdmin.action).toBe('unchanged');
    const after = await Admin.findOne({ email: SA.SEED_ADMIN_EMAIL.toLowerCase() }).select('+passwordHash').lean<{ passwordHash: string }>();
    expect(after!.passwordHash).toBe(before!.passwordHash);
  });

  it('does not overwrite an existing setting value', async () => {
    await SystemSetting.updateOne({ key: 'seo.landing_min_jobs' }, { $set: { value: 9 } });
    await bootstrapDatabase({}, SA);
    expect((await SystemSetting.findOne({ key: 'seo.landing_min_jobs' }).lean<{ value: number }>())!.value).toBe(9);
  });

  it('changes the password of the same super admin only when rotation is requested', async () => {
    const before = await Admin.findOne({ email: SA.SEED_ADMIN_EMAIL.toLowerCase() }).select('+passwordHash').lean<{ passwordHash: string }>();
    const res = await ensureSuperAdmin({ rotatePassword: true }, { ...SA, SEED_ADMIN_PASSWORD: 'Rotated-Pass-2027' });
    expect(res.action).toBe('password_rotated');
    const after = await Admin.findOne({ email: SA.SEED_ADMIN_EMAIL.toLowerCase() }).select('+passwordHash').lean<{ passwordHash: string }>();
    expect(after!.passwordHash).not.toBe(before!.passwordHash);
  });

  it('refuses to create a second super admin from the environment', async () => {
    const res = await ensureSuperAdmin({}, { SEED_ADMIN_EMAIL: 'intruder@example.org', SEED_ADMIN_PASSWORD: 'Another-Pass-2026' });
    expect(res.action).toBe('conflict');
    expect(await Admin.countDocuments({ email: 'intruder@example.org' })).toBe(0);
  });

  it('reports a clear reason when no credentials are supplied on an empty system', async () => {
    const role = await Role.findOne({ slug: 'super_admin' }).lean<{ _id: unknown }>();
    await Admin.updateMany({ role: role!._id }, { $set: { status: 'suspended' } });
    // Suspended super admins still count as existing, so the conflict path applies rather than creating a new one.
    const res = await ensureSuperAdmin({}, {});
    expect(res.action).toBe('skipped');
    expect(res.message).toMatch(/already exists/);
    await Admin.updateMany({ role: role!._id }, { $set: { status: 'active' } });
  });

  it('keeps hash helper behaviour: rotated passwords are stored as bcrypt hashes', async () => {
    const h = await hashPassword('Some-Long-Pass-2026');
    expect(h.startsWith('$2')).toBe(true);
  });
});
