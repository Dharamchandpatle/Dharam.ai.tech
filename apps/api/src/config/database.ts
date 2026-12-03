import mongoose from 'mongoose';
import { env } from './env';
import { logger } from './logger';

type MemoryServer = { getUri(dbName?: string): string; stop(): Promise<boolean> };
let memoryServer: MemoryServer | null = null;
let connectedMode: 'in-memory' | 'persistent' | null = null;

mongoose.set('strictQuery', true);
mongoose.set('autoIndex', env.MONGODB_AUTO_INDEX);

mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
mongoose.connection.on('error', (err: Error) => logger.error({ errorType: err.name }, 'MongoDB connection error'));

async function resolveUri(): Promise<{ uri: string; inMemory: boolean }> {
  if (env.MONGODB_IN_MEMORY) {
    // Dev-only dependency, loaded lazily so production bundles never require it.
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    return { uri: memoryServer.getUri('jobsetu'), inMemory: true };
  }
  if (!env.MONGODB_URI) {
    throw new Error(
      'MONGODB_URI is not set. Add your MongoDB Atlas URI to apps/api/.env, or set MONGODB_IN_MEMORY=true for local development.',
    );
  }
  return { uri: env.MONGODB_URI, inMemory: false };
}

export async function connectDatabase(): Promise<{ inMemory: boolean; databaseName: string }> {
  const { uri, inMemory } = await resolveUri();
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 20,
    appName: env.SERVICE_NAME,
  });
  connectedMode = inMemory ? 'in-memory' : 'persistent';
  if (inMemory) logger.warn('Using in-memory MongoDB — data is discarded on restart');
  return { inMemory, databaseName: mongoose.connection.name };
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
  connectedMode = null;
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}

export const getDatabaseMode = () => connectedMode ?? 'externally-managed';

/** Round-trip ping used by the readiness probe. */
export async function pingDatabase(): Promise<number> {
  const db = mongoose.connection.db;
  if (!db || !isDatabaseConnected()) throw new Error('Database not connected');
  const started = performance.now();
  await db.admin().command({ ping: 1 });
  return Math.round(performance.now() - started);
}
