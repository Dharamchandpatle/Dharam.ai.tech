import { emailSchema } from '@jobsetu/shared';
import type { ClientSession } from 'mongoose';
import { z } from 'zod';
import { logger } from '../config/logger';
import { Admin, Category, Location, Role, Session, Skill, SystemSetting } from '../models';
import { recordAudit } from '../services/audit.service';
import { hashPassword, PASSWORD_POLICY } from '../utils/password';
import { slugify } from '../utils/strings';
import { syncRbac } from './rbac';
import { CATEGORIES, LOCATIONS, SKILLS } from './seed-data';
import { DEFAULT_SETTINGS } from './seed';

/**
 * Production-safe initialisation. Safe to run on every deploy:
 * - roles and permissions are synced (idempotent);
 * - default system settings are inserted only when missing (existing values are never overwritten);
 * - reference taxonomy (categories, locations, skills) is inserted only into empty collections;
 * - one super admin is created from the environment when none exists.
 *
 * It never creates companies, jobs or articles. Demo content lives only in `seed.ts`, which refuses to run in production.
 */

/**
 * Environment names for the initial super admin. `ADMIN_*` is the primary set; `SEED_ADMIN_*` is accepted as an alias so
 * existing deployments keep working. Passwords are read here and never logged or returned.
 */
export function readSuperAdminEnv(env: NodeJS.ProcessEnv) {
  return {
    email: env.ADMIN_EMAIL || env.SEED_ADMIN_EMAIL,
    password: env.ADMIN_PASSWORD || env.SEED_ADMIN_PASSWORD,
    name: env.ADMIN_NAME || env.SEED_ADMIN_NAME || 'Platform Admin',
  };
}

const seedPassword = z.string().min(12).refine((value) => Buffer.byteLength(value, 'utf8') <= PASSWORD_POLICY.maxLength);
const seedName = z.string().trim().min(2).max(80);

export interface SuperAdminOptions {
  rotatePassword?: boolean;
  promoteExisting?: boolean;
  createOnly?: boolean;
  session?: ClientSession;
}

export interface SuperAdminResult {
  action: 'created' | 'password_rotated' | 'promoted' | 'repaired' | 'unchanged' | 'skipped' | 'conflict';
  email?: string;
  message: string;
}

/**
 * Creates the first super admin. Rules:
 * - No super admin yet: create the account from ADMIN_EMAIL / ADMIN_PASSWORD (or the SEED_ADMIN_* aliases).
 * - Same email already a super admin: the password is kept on every run. It changes only with `rotatePassword`
 *   (`--rotate-password`). Active status and email verification are repaired if missing.
 * - A different super admin already exists: refuse. A second super admin must be created through the admin console.
 */
export async function ensureSuperAdmin(opts: SuperAdminOptions = {}, env: NodeJS.ProcessEnv = process.env): Promise<SuperAdminResult> {
  const configured = readSuperAdminEnv(env);
  const session = opts.createOnly ? opts.session : undefined;
  const role = await Role.findOne({ slug: 'super_admin' }).session(session ?? null).select('_id').lean();
  if (!role) throw new Error('super_admin role is missing. Run syncRbac first.');

  if (opts.createOnly && (opts.rotatePassword || opts.promoteExisting)) {
    return { action: 'conflict', message: 'Create-only setup does not support account recovery.' };
  }
  if (opts.promoteExisting && !opts.rotatePassword) {
    return { action: 'conflict', message: 'Promotion requires --promote-existing and --rotate-password together.' };
  }
  if (!configured.email && !opts.rotatePassword) {
    const existing = await Admin.exists({ role: role._id });
    return {
      action: 'skipped',
      message: existing ? 'A Super Admin already exists. Set SEED_ADMIN_EMAIL to check that account.' : 'No Super Admin exists. Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD.',
    };
  }

  const parsedEmail = emailSchema.safeParse(configured.email);
  if (!parsedEmail.success) return { action: 'conflict', message: 'Set a valid SEED_ADMIN_EMAIL or ADMIN_EMAIL.' };
  const email = parsedEmail.data;
  const accounts = Admin.find({ email }).session(session ?? null).select('email role status emailVerifiedAt credentialVersion isDeleted');
  if (opts.createOnly) accounts.setOptions({ withDeleted: true }).collation({ locale: 'en', strength: 2 });
  const [account, duplicate] = await accounts.limit(opts.createOnly ? 2 : 1).lean();
  if (opts.createOnly && (duplicate || (account && (account.isDeleted !== false || account.email !== email)))) {
    return { action: 'conflict', message: 'Existing staff records match this email, including legacy or deleted records. Review them before provisioning.' };
  }
  const isSuperAdmin = account?.role?.equals(role._id) ?? false;

  const otherSuperAdmin = opts.createOnly ? { role: role._id, isDeleted: { $ne: true } } : { role: role._id };
  if (!isSuperAdmin && await Admin.exists(otherSuperAdmin).session(session ?? null)) {
    return { action: 'conflict', message: 'A Super Admin already exists under another email. Use that account or manage staff in the admin console.' };
  }
  if (account && !isSuperAdmin && !opts.promoteExisting) {
    return { action: 'conflict', message: 'That email belongs to an existing staff account. To promote it, use --promote-existing --rotate-password.' };
  }
  if (!account && opts.rotatePassword) {
    return { action: 'conflict', message: 'No staff account matches that email. Run the seed without recovery flags to create the first Super Admin.' };
  }

  const password = seedPassword.safeParse(configured.password);
  if ((!account || opts.rotatePassword) && !password.success) {
    return { action: 'conflict', message: 'Set SEED_ADMIN_PASSWORD or ADMIN_PASSWORD to at least 12 characters and at most 72 UTF-8 bytes.' };
  }

  if (account) {
    const id = account._id;
    const repairs: { status?: 'active'; emailVerifiedAt?: Date } = {};
    if (account.status !== 'active') repairs.status = 'active';
    if (!account.emailVerifiedAt) repairs.emailVerifiedAt = new Date();

    if (opts.createOnly) {
      return Object.keys(repairs).length
        ? { action: 'conflict', email, message: 'The existing Super Admin needs account recovery. Create-only setup preserves it.' }
        : { action: 'unchanged', email, message: 'An active, verified Super Admin already exists for this email.' };
    }

    if (opts.rotatePassword && password.success) {
      const update = await Admin.updateOne(
        { _id: id, role: account.role ?? null, credentialVersion: account.credentialVersion ?? { $exists: false } },
        {
          $set: { ...repairs, role: role._id, passwordHash: await hashPassword(password.data), failedLoginAttempts: 0, lockedUntil: null, passwordReset: null, emailVerification: null },
          $inc: { credentialVersion: 1 },
          
        },
      );
      if (!update.matchedCount) return { action: 'conflict', message: 'The staff account changed during recovery. Run the command again.' };
      await Session.updateMany(
        { account: id, accountModel: 'Admin', revokedAt: null },
        { $set: { revokedAt: new Date(), revokedReason: 'password_changed' } },
      );
      await recordAudit({
        actor: { kind: 'System' },
        action: isSuperAdmin ? 'admin.super_admin_password_rotated' : 'admin.super_admin_promoted',
        resource: { type: 'Admin', id },
        metadata: { email },
      });
      return isSuperAdmin
        ? { action: 'password_rotated', email, message: 'Super Admin password rotated. Previous sessions are invalid.' }
        : { action: 'promoted', email, message: 'Staff account promoted to Super Admin with a new password. Previous sessions are invalid.' };
    }

    if (Object.keys(repairs).length) {
      const update = await Admin.updateOne({ _id: id, role: role._id }, { $set: repairs });
      if (!update.matchedCount) return { action: 'conflict', message: 'The staff account changed during setup. Run the command again.' };
      await recordAudit({
        actor: { kind: 'System' },
        action: 'admin.super_admin_repaired',
        resource: { type: 'Admin', id },
        metadata: { email, fields: Object.keys(repairs) },
      });
      return { action: 'repaired', email, message: 'Super Admin status or email verification repaired. The password was kept.' };
    }
    return { action: 'unchanged', email, message: 'Super admin already exists. Use --rotate-password to set a new password.' };
  }

  const name = seedName.safeParse(configured.name);
  if (!name.success) return { action: 'conflict', message: 'Set SEED_ADMIN_NAME or ADMIN_NAME to a display name of 2–80 characters.' };
  if (!password.success) return { action: 'conflict', message: 'A valid Super Admin seed password is required.' };
  // The transactional caller verifies the unique index before it starts the transaction.
  if (!session) await Admin.createIndexes();
  const now = new Date();
  const created = await Admin.updateOne(
    { email },
    { $setOnInsert: { name: name.data, email, role: role._id, status: 'active', emailVerifiedAt: now, passwordHash: await hashPassword(password.data), createdAt: now, updatedAt: now } },
    { upsert: true, runValidators: true, timestamps: false, session },
  );
  if (!created.upsertedId) {
    return { action: 'conflict', message: 'A staff account with that email appeared during setup. Run the command again to check its role.' };
  }
  await recordAudit({
    actor: { kind: 'System' },
    action: 'admin.super_admin_created',
    resource: { type: 'Admin', id: created.upsertedId },
    metadata: { email },
  }, session);
  return { action: 'created', email, message: 'Super Admin created. Remove the seed password from the environment.' };
}

export interface BootstrapResult {
  rbac: { permissions: number; roles: number };
  settingsAdded: number;
  taxonomyAdded: { categories: number; locations: number; skills: number };
  superAdmin: SuperAdminResult;
}

export async function bootstrapDatabase(opts: SuperAdminOptions = {}, env: NodeJS.ProcessEnv = process.env): Promise<BootstrapResult> {
  const rbac = await syncRbac();

  let settingsAdded = 0;
  for (const s of DEFAULT_SETTINGS) {
    const res = await SystemSetting.updateOne({ key: s.key }, { $setOnInsert: s }, { upsert: true });
    if (res.upsertedCount) settingsAdded++;
  }

  const taxonomyAdded = { categories: 0, locations: 0, skills: 0 };
  if ((await Category.estimatedDocumentCount()) === 0) taxonomyAdded.categories = (await Category.insertMany(CATEGORIES)).length;
  if ((await Location.estimatedDocumentCount()) === 0) taxonomyAdded.locations = (await Location.insertMany(LOCATIONS)).length;
  if ((await Skill.estimatedDocumentCount()) === 0) {
    taxonomyAdded.skills = (await Skill.insertMany(SKILLS.map((name) => ({ name, slug: slugify(name) })))).length;
  }

  const superAdmin = await ensureSuperAdmin(opts, env);
  logger.info({ rbac, settingsAdded, taxonomyAdded, superAdminAction: superAdmin.action }, 'Database bootstrap complete');
  return { rbac, settingsAdded, taxonomyAdded, superAdmin };
}
