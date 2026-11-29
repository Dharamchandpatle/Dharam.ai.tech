/**
 * Index "migration": makes MongoDB indexes match the Mongoose schemas exactly
 * (creates missing, drops stale). Run on deploy with MONGODB_AUTO_INDEX=false in production:
 *   npm run db:indexes
 */
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { logger } from '../config/logger';
import '../models';
import { syncRbac } from './rbac';

async function main() {
  await connectDatabase();
  try {
    for (const name of mongoose.modelNames()) {
      const dropped = await mongoose.model(name).syncIndexes();
      logger.info({ model: name, dropped }, 'Indexes synced');
    }
    // RBAC permissions/roles are system data required in every environment.
    logger.info(await syncRbac(), 'RBAC synced');
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err: unknown) => {
  logger.fatal({ err }, 'Index sync failed');
  process.exitCode = 1;
});
