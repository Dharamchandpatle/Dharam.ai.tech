/**
 * Create missing schema indexes with --create-only (used in Render pre-deploy).
 * Without that flag, reconcile the schema and drop stale indexes for operator use.
 */
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { logger } from '../config/logger';
import '../models';
import { syncRbac } from './rbac';

async function main() {
  await connectDatabase();
  try {
    const createOnly = process.argv.includes('--create-only');
    for (const name of mongoose.modelNames()) {
      const model = mongoose.model(name);
      if (createOnly) {
        await model.createIndexes();
        logger.info({ model: name }, 'Schema indexes ensured');
      } else {
        const dropped = await model.syncIndexes();
        logger.info({ model: name, dropped }, 'Indexes synced');
      }
    }
    // RBAC permissions/roles are system data required in every environment.
    logger.info(await syncRbac(), 'RBAC synced');
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err: unknown) => {
  logger.fatal({ errorType: (err as Error).name, code: (err as { code?: number }).code }, 'Index sync failed');
  process.exitCode = 1;
});
