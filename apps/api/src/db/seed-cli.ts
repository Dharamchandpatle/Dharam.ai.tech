/**
 * Usage: npm run db:seed            (skips if jobs already exist)
 *        npm run db:seed -- --reset (wipes catalog collections first; never in production)
 * Optional: SEED_ADMIN_EMAIL + SEED_ADMIN_PASSWORD create/refresh a super-admin account.
 */
import { connectDatabase, disconnectDatabase } from '../config/database';
import { logger } from '../config/logger';
import { ensureSuperAdmin } from './bootstrap';
import { seedDatabase } from './seed';

async function main() {
  await connectDatabase();
  try {
    await seedDatabase({ reset: process.argv.includes('--reset') });
    const admin = await ensureSuperAdmin();
    logger.info({ action: admin.action }, admin.message);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err: unknown) => {
  logger.fatal({ err }, 'Seeding failed');
  process.exitCode = 1;
});
