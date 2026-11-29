import type { Server } from 'node:http';
import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/database';
import { env } from './config/env';
import { logger } from './config/logger';
import { seedDatabase } from './db/seed';
import { startScheduler, stopScheduler } from './jobs/scheduler';

let server: Server | undefined;

async function bootstrap() {
  if (env.usingDevSecrets && !env.isTest) {
    logger.warn('Using built-in development JWT secrets. Run `npm run setup` to generate real ones.');
  }

  const { inMemory } = await connectDatabase();
  if (inMemory) await seedDatabase({ reset: false });

  const app = createApp();
  server = app.listen(env.PORT, () => {
    logger.info(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  startScheduler();
}

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down');
  stopScheduler();
  const forceExit = setTimeout(() => process.exit(1), 10_000);
  forceExit.unref();
  try {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    await disconnectDatabase();
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Error during shutdown');
    process.exit(1);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => logger.error({ reason }, 'Unhandled promise rejection'));
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  process.exit(1);
});

bootstrap().catch((err: unknown) => {
  logger.fatal({ err }, 'Failed to start API');
  process.exit(1);
});
