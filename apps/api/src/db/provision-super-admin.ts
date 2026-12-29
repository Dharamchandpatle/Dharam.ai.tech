import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { emailSchema } from '@jobsetu/shared';

class ProvisioningConflict extends Error {}

class ProvisioningFailure extends Error {
  constructor(stage: string, error: unknown) {
    super(`Super Admin setup failed ${describeProvisioningError(stage, error)}`);
  }
}

function describeProvisioningError(stage: string, error: unknown) {
  const errorType = error instanceof Error ? error.name : 'UnknownError';
  if (error instanceof mongoose.Error.ValidationError) {
    // The raw Mongoose message and validator details can contain rejected values.
    const model = ['Permission', 'Role', 'Admin', 'AuditLog']
      .find((name) => error.message.startsWith(`${name} validation failed`));
    const fields = Object.entries(error.errors).map(([field, issue]) => ({ field, rule: issue.kind }));
    return JSON.stringify({ stage, errorType, model, fields });
  }
  return JSON.stringify({ stage, errorType });
}

async function verifyUniqueIndexes(db: mongoose.mongo.Db) {
  const required = [
    { collection: 'admins', field: 'email', partial: { isDeleted: false } },
    { collection: 'roles', field: 'slug', partial: { isDeleted: false } },
    { collection: 'permissions', field: 'key', partial: null },
  ];
  for (const { collection, field, partial } of required) {
    const indexes = await db.collection(collection).indexes();
    const found = indexes.some((index) => index.unique === true && index.key[field] === 1
      && Object.keys(index.key).length === 1
      && JSON.stringify(index.partialFilterExpression ?? null) === JSON.stringify(partial));
    if (!found) throw new ProvisioningConflict(`Required unique index on ${collection}.${field} is missing.`);
  }
}

async function checkOtherAccountStores(db: mongoose.mongo.Db, email: string) {
  const client = mongoose.connection.getClient();
  const { databases } = await db.admin().listDatabases({ nameOnly: true, authorizedDatabases: true });
  const systemDatabases = new Set(['admin', 'config', 'local']);
  for (const { name } of databases) {
    if (systemDatabases.has(name)) continue;
    const candidate = client.db(name);
    try {
      const collections = await candidate.listCollections({}, { nameOnly: true, authorizedCollections: true }).toArray();
      const accounts = collections.filter(({ name: collection }) => /^(admins?|administrators?|staff|users?|accounts?|employers?|super_?admins?)$/i.test(collection));
      const role = collections.some(({ name: collection }) => collection === 'roles')
        ? await candidate.collection('roles').findOne({ slug: 'super_admin' }, { projection: { _id: 1 } })
        : null;
      const stores = await Promise.all(accounts.map(async ({ name: collection }) => {
        const store = candidate.collection(collection);
        const matchingEmail = await store.countDocuments({ email }, { collation: { locale: 'en', strength: 2 } });
        const superAdmins = await store.countDocuments({
          $or: [
            { isSuperAdmin: true },
            { role: { $in: ['super_admin', 'superadmin', 'Super Admin', ...(role ? [role._id] : [])] } },
          ],
        });
        return { collection, matchingEmail, superAdmins };
      }));
      console.info(JSON.stringify({ database: name, accountStores: stores }));
    } catch (error) {
      console.warn(`Read-only account search could not complete in ${name} (${error instanceof Error ? error.name : 'UnknownError'}).`);
    }
  }
}

async function readRbac(session: mongoose.ClientSession | null) {
  const { Permission, Role } = await import('../models');
  const roles = await Role.find({ slug: 'super_admin' }).session(session).setOptions({ withDeleted: true })
    .select('permissions isDeleted isSystem').limit(2).lean();
  const wildcard = await Permission.findOne({ key: '*:manage' }).session(session).select('resource action').lean();
  const role = roles[0];
  const wildcardValid = wildcard?.resource === '*' && wildcard.action === 'manage';
  const ready = role !== undefined && roles.length === 1 && role.isDeleted === false && role.isSystem === true
    && wildcardValid && role.permissions.some((id) => id.equals(wildcard._id));
  return { role, wildcard, ready, canInitialize: !role && (!wildcard || wildcardValid) };
}

/** Run the creation transaction on the caller's already-selected database. */
export async function provisionSuperAdmin({ email, password, name }: { email: string; password: string; name?: string }) {
  const { Admin, Permission, Role } = await import('../models');
  const { DEFAULT_ROLES } = await import('./rbac');
  const { ensureSuperAdmin } = await import('./bootstrap');
  const { verifyPassword, PASSWORD_POLICY } = await import('../utils/password');
  if (password.length < 12 || Buffer.byteLength(password, 'utf8') > PASSWORD_POLICY.maxLength) {
    throw new ProvisioningConflict('Set SEED_ADMIN_PASSWORD to at least 12 characters and at most 72 UTF-8 bytes.');
  }

  const db = mongoose.connection.db;
  if (!db) throw new Error('Select a database before provisioning a Super Admin.');

  let stage = 'verify provisioning indexes';
  try {
    await verifyUniqueIndexes(db);
    return await mongoose.connection.transaction(async (session) => {
      stage = 'read Super Admin RBAC';
      const { role, wildcard, ready, canInitialize } = await readRbac(session);
      let roleId = role?._id;
      if (!ready) {
        if (!canInitialize || await Admin.exists({}).setOptions({ withDeleted: true }).session(session)) {
          throw new ProvisioningConflict('Production RBAC requires review before staff provisioning can continue.');
        }
        stage = 'create wildcard permission';
        const permission = wildcard ?? await new Permission({ resource: '*', action: 'manage' }).save({ session });
        stage = 'create Super Admin role';
        const defaults = DEFAULT_ROLES.super_admin;
        const newRole = await new Role({
          slug: 'super_admin', name: defaults.name, description: defaults.description, permissions: [permission._id], isSystem: true,
        }).save({ session });
        roleId = newRole._id;
      }
      stage = 'create staff account and audit entry';
      const outcome = await ensureSuperAdmin({ createOnly: true, session }, {
        SEED_ADMIN_EMAIL: email, SEED_ADMIN_PASSWORD: password, SEED_ADMIN_NAME: name,
      });
      if (outcome.action !== 'created' && outcome.action !== 'unchanged') {
        throw new ProvisioningConflict(outcome.message);
      }
      if (outcome.action === 'created') {
        stage = 'verify stored account and password hash';
        const account = await Admin.findOne({ email, role: roleId, status: 'active' })
          .session(session).select('+passwordHash emailVerifiedAt').lean();
        if (!account?.emailVerifiedAt || !account.passwordHash || !await verifyPassword(password, account.passwordHash)) {
          throw new ProvisioningConflict('Stored account verification failed. The creation transaction was cancelled.');
        }
      }
      stage = 'commit provisioning transaction';
      return { action: outcome.action, initializedRbac: !ready };
    }, { writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error instanceof ProvisioningConflict) throw error;
    throw new ProvisioningFailure(stage, error);
  }
}

async function main() {
  const [mode, ...extraArgs] = process.argv.slice(2);
  // Capture explicit operator input before the API config can load apps/api/.env.
  const email = emailSchema.safeParse(process.env.SEED_ADMIN_EMAIL);
  const password = process.env.SEED_ADMIN_PASSWORD;
  const name = process.env.SEED_ADMIN_NAME;
  if ((mode !== '--check' && mode !== '--create') || extraArgs.length) {
    console.error('Supply exactly one of --check or --create.');
    return 2;
  }
  if (!email.success) {
    console.error('Set a valid SEED_ADMIN_EMAIL in this shell.');
    return 2;
  }
  if (mode === '--create' && !password) {
    console.error('Set SEED_ADMIN_PASSWORD in this shell before creating the first Super Admin.');
    return 2;
  }

  const { env, isProductionAtlasUri, PRODUCTION_DATABASE } = await import('../config/env');
  const uri = env.MONGODB_URI;
  if (env.MONGODB_IN_MEMORY || !uri || !isProductionAtlasUri(uri)) {
    console.error(`Set MONGODB_IN_MEMORY=false and use a verified TLS Atlas URI selecting /${PRODUCTION_DATABASE}.`);
    return 2;
  }

  await mongoose.connect(uri, {
    autoCreate: false,
    autoIndex: false,
    serverSelectionTimeoutMS: 10_000,
    appName: 'DharamAiTech-super-admin-setup',
  });
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== PRODUCTION_DATABASE) {
    console.error(`The connection did not select ${PRODUCTION_DATABASE}.`);
    return 2;
  }
  await db.command({ ping: 1 });
  console.info(`Verified Atlas connection to ${db.databaseName}.`);

  if (mode === '--check') {
    const { Admin } = await import('../models');
    const { role, wildcard, ready, canInitialize } = await readRbac(null);
    const staffDocuments = await Admin.countDocuments().setOptions({ withDeleted: true });
    const account = await Admin.findOne({ email: email.data }).select('role status emailVerifiedAt').lean();
    console.info(JSON.stringify({
      database: db.databaseName,
      staffDocuments,
      superAdminRolePresent: Boolean(role),
      wildcardPermissionPresent: Boolean(wildcard),
      superAdminRoleReady: ready,
      canInitializeSuperAdminRbac: canInitialize && staffDocuments === 0,
      matchingStaff: account ? {
        status: account.status,
        verified: Boolean(account.emailVerifiedAt),
        superAdmin: account.role?.equals(role?._id) ?? false,
      } : null,
    }));
    try {
      await checkOtherAccountStores(db, email.data);
    } catch (error) {
      console.warn(`Could not list eligible databases (${error instanceof Error ? error.name : 'UnknownError'}).`);
    }
    await verifyUniqueIndexes(db);
    console.info('Verified existing unique indexes required for provisioning.');
    return 0;
  }

  const result = await provisionSuperAdmin({ email: email.data, password: password ?? '', name });
  console.info(`Super Admin [${result.action}].${result.initializedRbac ? ' Created the missing Super Admin RBAC records.' : ''}`);
  return 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    process.exitCode = await main();
  } catch (error) {
    if (error instanceof ProvisioningConflict) {
      console.error(error.message);
      process.exitCode = 2;
    } else {
      console.error(error instanceof ProvisioningFailure
        ? error.message
        : `Super Admin setup failed ${describeProvisioningError('run provisioning command', error)}`);
      process.exitCode = 1;
    }
  } finally {
    await mongoose.disconnect().catch(() => {
      console.error('Could not close the MongoDB connection cleanly.');
      process.exitCode = 1;
    });
  }
}
