import { z } from 'zod';
import { logger } from '../config/logger';
import { Admin, Category, Location, Role, Skill, SystemSetting } from '../models';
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

const superAdminEnv = z.object({
  SEED_ADMIN_EMAIL: z.string().email(),
  SEED_ADMIN_PASSWORD: z.string().min(12).max(PASSWORD_POLICY.maxLength),
  SEED_ADMIN_NAME: z.string().min(2).default('Platform Admin'),
});

export interface SuperAdminResult {
  action: 'created' | 'password_rotated' | 'unchanged' | 'skipped' | 'conflict';
  email?: string;
  message: string;
}

/**
 * Creates the first super admin. Rules:
 * - No super admin yet: create the account from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD.
 * - Same email already a super admin: leave it alone unless `rotatePassword` is set.
 * - A different super admin already exists: refuse. A second super admin must be created through the admin console.
 */
export async function ensureSuperAdmin(opts: { rotatePassword?: boolean } = {}, env: NodeJS.ProcessEnv = process.env): Promise<SuperAdminResult> {
  const parsed = superAdminEnv.safeParse(env);
  const role = await Role.findOne({ slug: 'super_admin' }).select('_id').lean<{ _id: unknown } | null>();
  if (!role) throw new Error('super_admin role is missing. Run syncRbac first.');

  const existing = await Admin.find({ role: role._id }).select('email status').lean<{ email: string; status: string }[]>();
  if (!parsed.success) {
    if (existing.length) return { action: 'skipped', message: 'A super admin already exists; SEED_ADMIN_* not needed.' };
    return { action: 'skipped', message: 'No super admin exists and SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD (12+ characters) are not set.' };
  }

  const { SEED_ADMIN_EMAIL: rawEmail, SEED_ADMIN_PASSWORD: password, SEED_ADMIN_NAME: name } = parsed.data;
  const email = rawEmail.toLowerCase();
  const sameEmail = existing.find((a) => a.email === email);

  if (sameEmail) {
    if (!opts.rotatePassword) return { action: 'unchanged', email, message: 'Super admin already exists. Use --rotate-password to set a new password.' };
    await Admin.updateOne({ email }, { $set: { passwordHash: await hashPassword(password), status: 'active' } });
    return { action: 'password_rotated', email, message: 'Super admin password rotated.' };
  }

  if (existing.length) {
    return {
      action: 'conflict',
      message: `Refusing to create a second super admin from the environment (${existing.length} already exist). Create it in the admin console instead.`,
    };
  }

  await Admin.create({ name, email, role: role._id, status: 'active', passwordHash: await hashPassword(password) });
  return { action: 'created', email, message: 'Super admin created. Remove SEED_ADMIN_PASSWORD from the environment now.' };
}

export interface BootstrapResult {
  rbac: { permissions: number; roles: number };
  settingsAdded: number;
  taxonomyAdded: { categories: number; locations: number; skills: number };
  superAdmin: SuperAdminResult;
}

export async function bootstrapDatabase(opts: { rotatePassword?: boolean } = {}, env: NodeJS.ProcessEnv = process.env): Promise<BootstrapResult> {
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
