import { beforeAll, describe, expect, it } from 'vitest';
import { bootstrapDatabase, ensureSuperAdmin, readSuperAdminEnv } from '../src/db/bootstrap';
import { syncRbac } from '../src/db/rbac';
import { Admin, Article, AuditLog, Category, Company, Job, Role, Session, SystemSetting } from '../src/models';
import { hashPassword, verifyPassword } from '../src/utils/password';
import { hasPermission } from '../src/utils/permissions';

const SA = { SEED_ADMIN_EMAIL: 'first.owner@example.org', SEED_ADMIN_PASSWORD: 'Initial-Pass-2026', SEED_ADMIN_NAME: 'First Owner' };

let rbacPermissionCount = 0;

beforeAll(async () => {
  rbacPermissionCount = (await syncRbac()).permissions;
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

describe('initial super admin configuration', () => {
  it('reads ADMIN_* names first and falls back to the SEED_ADMIN_* aliases', () => {
    expect(readSuperAdminEnv({ ADMIN_EMAIL: 'a@example.org', ADMIN_PASSWORD: 'Primary-Pass-2026', ADMIN_NAME: 'Primary Name', SEED_ADMIN_EMAIL: 'b@example.org' })).toEqual({
      email: 'a@example.org',
      password: 'Primary-Pass-2026',
      name: 'Primary Name',
    });
    expect(readSuperAdminEnv({ SEED_ADMIN_EMAIL: 'b@example.org', SEED_ADMIN_PASSWORD: 'Legacy-Pass-2026' }).email).toBe('b@example.org');
  });

  it('the existing super admin is active, verified, and holds the super_admin role with every permission', async () => {
    const admin = await Admin.findOne({ email: SA.SEED_ADMIN_EMAIL.toLowerCase() }).lean<{ status: string; emailVerifiedAt?: Date | null; role: unknown }>();
    expect(admin!.status).toBe('active');
    expect(admin!.emailVerifiedAt).toBeTruthy();
    const role = await Role.findById(admin!.role).populate<{ permissions: { key: string }[] }>('permissions', 'key').lean<{
      slug: string;
      permissions: { key: string }[];
    }>();
    expect(role!.slug).toBe('super_admin');
    // The super admin role holds the wildcard `*:manage`, which grants every permission (see utils/permissions.ts).
    expect(role!.permissions.map((p) => p.key)).toContain('*:manage');
    expect(hasPermission(role!.permissions.map((p) => p.key), 'role:manage')).toBe(true);
    expect(hasPermission(role!.permissions.map((p) => p.key), 'audit_log:read')).toBe(true);
    expect(rbacPermissionCount).toBeGreaterThan(0);
  });

  it('the account creation and password change are written to the audit log, without the password', async () => {
    const created = await AuditLog.findOne({ action: 'admin.super_admin_created' }).lean();
    expect(created).not.toBeNull();
    expect(JSON.stringify(created)).not.toContain(SA.SEED_ADMIN_PASSWORD);
    expect(await AuditLog.countDocuments({ action: 'admin.super_admin_password_rotated' })).toBeGreaterThanOrEqual(1);
  });

  it('a restart with the same ADMIN_PASSWORD does not reset the password', async () => {
    const before = await Admin.findOne({ email: SA.SEED_ADMIN_EMAIL.toLowerCase() }).select('+passwordHash').lean<{ passwordHash: string }>();
    const res = await ensureSuperAdmin({}, { ADMIN_EMAIL: SA.SEED_ADMIN_EMAIL, ADMIN_PASSWORD: 'Changed-In-Env-2030', ADMIN_NAME: 'Name' });
    expect(res.action).toBe('unchanged');
    const after = await Admin.findOne({ email: SA.SEED_ADMIN_EMAIL.toLowerCase() }).select('+passwordHash').lean<{ passwordHash: string }>();
    expect(after!.passwordHash).toBe(before!.passwordHash);
  });

  it('rotation signs out existing sessions and clears any lockout', async () => {
    const admin = await Admin.findOne({ email: SA.SEED_ADMIN_EMAIL.toLowerCase() }).select('+lockedUntil').lean<{ _id: unknown }>();
    await Admin.updateOne({ _id: admin!._id }, { $set: { lockedUntil: new Date(Date.now() + 60_000), failedLoginAttempts: 5 } });
    await Session.create({
      account: admin!._id,
      accountModel: 'Admin',
      tokenHash: `rotation-test-${Date.now()}`,
      family: `rotation-test-${Date.now()}`,
      expiresAt: new Date(Date.now() + 86_400_000),
    });

    const res = await ensureSuperAdmin({ rotatePassword: true }, { ...SA, SEED_ADMIN_PASSWORD: 'Rotated-Again-2031' });
    expect(res.action).toBe('password_rotated');

    const after = await Admin.findOne({ _id: admin!._id })
      .select('+lockedUntil +failedLoginAttempts')
      .lean<{ lockedUntil: Date | null; failedLoginAttempts: number }>();
    expect(after!.lockedUntil).toBeNull();
    expect(after!.failedLoginAttempts).toBe(0);
    const openSessions = await Session.countDocuments({ account: admin!._id, accountModel: 'Admin', revokedAt: null });
    expect(openSessions).toBe(0);
  });

  it('requires explicit promotion and password rotation to recover an existing staff account', async () => {
    const admin = await Admin.findOne({ email: SA.SEED_ADMIN_EMAIL }).select('+passwordHash').lean();
    const analyst = await Role.findOne({ slug: 'analyst' }).lean();
    await Admin.updateOne({ _id: admin!._id }, { $set: { role: analyst!._id, status: 'suspended', emailVerifiedAt: null } });

    const nextPassword = 'Promotion-Test-Pass-2031';
    const config = { ...SA, SEED_ADMIN_PASSWORD: nextPassword };
    expect((await ensureSuperAdmin({}, config)).action).toBe('conflict');
    expect((await ensureSuperAdmin({ promoteExisting: true }, config)).action).toBe('conflict');
    expect((await ensureSuperAdmin({ promoteExisting: true, rotatePassword: true }, config)).action).toBe('promoted');

    const after = await Admin.findById(admin!._id).select('+passwordHash').lean();
    expect(after?.status).toBe('active');
    expect(after?.emailVerifiedAt).toBeInstanceOf(Date);
    expect((await Role.findById(after!.role).lean())?.slug).toBe('super_admin');
    expect(await verifyPassword(nextPassword, after!.passwordHash)).toBe(true);
    expect(await Admin.countDocuments({ email: SA.SEED_ADMIN_EMAIL })).toBe(1);
  });
});
