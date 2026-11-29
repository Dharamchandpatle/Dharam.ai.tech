import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, beforeAll, inject } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.JOB_EXPIRY_INTERVAL_MINUTES = '0';
// Minimum allowed cost keeps the many hash operations in auth tests fast.
process.env.BCRYPT_SALT_ROUNDS = '10';

beforeAll(async () => {
  const base = inject('mongoUri');
  const dbName = `test_${crypto.randomBytes(4).toString('hex')}`;
  await mongoose.connect(base, { dbName });
  // Build all schema indexes up front (unique + text indexes are exercised by tests).
  await import('../src/models');
  await Promise.all(mongoose.modelNames().map((n) => mongoose.model(n).syncIndexes()));
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
