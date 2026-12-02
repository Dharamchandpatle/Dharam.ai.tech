import { connectDatabase, disconnectDatabase, pingDatabase } from '../config/database';
import { env } from '../config/env';
import { bootstrapDatabase } from './bootstrap';
import { seedDatabase } from './seed';

export async function runDatabaseSetupCli(requireSuperAdmin: boolean): Promise<void> {
  const args = process.argv.slice(2);
  const rotatePassword = args.includes('--rotate-password');
  const promoteExisting = args.includes('--promote-existing');
  const reset = args.includes('--reset');
  const demo = args.includes('--demo') || reset;
  const allowed = ['--rotate-password', '--promote-existing', ...(requireSuperAdmin ? ['--demo', '--reset'] : [])];

  if (args.some((arg) => !allowed.includes(arg)) || (demo && (rotatePassword || promoteExisting))) {
    console.error('Invalid seed options. Run account recovery and demo seeding as separate commands.');
    process.exitCode = 2;
    return;
  }
  if (env.MONGODB_IN_MEMORY || !env.MONGODB_URI) {
    console.error('Database setup requires persistent MongoDB. Set MONGODB_IN_MEMORY=false and use the MongoDB URI configured for the API.');
    process.exitCode = 1;
    return;
  }
  if (demo && env.isProduction) {
    console.error('Demo fixtures are disabled in production. Run db:seed without demo flags to provision the Super Admin.');
    process.exitCode = 1;
    return;
  }

  let stage = 'connecting to MongoDB';
  try {
    const { databaseName } = await connectDatabase();
    await pingDatabase();
    console.info(`Verified MongoDB connection to database ${databaseName}.`);
    stage = 'seeding the database';

    if (demo) {
      const result = await seedDatabase({ reset });
      console.info(result.skipped ? 'Demo seed skipped because jobs already exist.' : 'Demo seed completed.');
      return;
    }

    const { superAdmin } = await bootstrapDatabase({ rotatePassword, promoteExisting });
    const message = `Super Admin seed [${superAdmin.action}]: ${superAdmin.message}`;
    if (superAdmin.action === 'conflict' || (requireSuperAdmin && superAdmin.action === 'skipped')) {
      console.error(message);
      process.exitCode = 2;
    } else {
      console.info(message);
    }
  } catch (err) {
    // Do not serialize driver errors, Mongo write documents, or environment values to the console.
    const errorType = err instanceof Error ? err.name : 'UnknownError';
    const authenticationFailed = err instanceof Error && /authentication failed|bad auth/i.test(err.message);
    const hint = authenticationFailed
      ? 'MongoDB rejected the database credentials in MONGODB_URI.'
      : 'Check API database configuration and permissions.';
    console.error(`Database setup failed while ${stage} (${errorType}). ${hint}`);
    process.exitCode = 1;
  } finally {
    try {
      await disconnectDatabase();
    } catch {
      console.error('Database setup could not close the MongoDB connection cleanly.');
      process.exitCode = 1;
    }
  }
}
