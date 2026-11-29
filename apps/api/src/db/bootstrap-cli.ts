/**
 * Production-safe database initialisation. Run once per environment and again after changing the super admin.
 *
 *   npm run db:bootstrap                       roles, settings, taxonomy, and the first super admin (if none exists)
 *   npm run db:bootstrap -- --rotate-password  also sets a new password for the existing super admin with the same email
 *
 * Reads SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD and SEED_ADMIN_NAME from the environment. Creates no demo content.
 */
import { connectDatabase, disconnectDatabase } from '../config/database';
import { logger } from '../config/logger';
import { bootstrapDatabase } from './bootstrap';

async function main() {
  await connectDatabase();
  try {
    const result = await bootstrapDatabase({ rotatePassword: process.argv.includes('--rotate-password') });
    logger.info({ result }, 'Bootstrap finished');
    if (result.superAdmin.action === 'conflict') process.exitCode = 2;
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err: unknown) => {
  logger.fatal({ err }, 'Bootstrap failed');
  process.exitCode = 1;
});
