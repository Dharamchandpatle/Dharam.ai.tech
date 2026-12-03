import { randomUUID } from 'node:crypto';
import { Schema, model } from 'mongoose';
import { logger } from '../config/logger';

const Lease = model('TaskLease', new Schema({ _id: String, owner: String, availableAt: Date }, { versionKey: false }));
const leaseMs = 5 * 60_000;

/** The primary key serializes first-time registration as well as claims from separate workers. */
export async function runWhenDue<T>(task: string, intervalMs: number, run: () => Promise<T>, manual = false): Promise<{ acquired: false } | { acquired: true; result: T }> {
  const owner = randomUUID();
  const now = new Date();
  try {
    await Lease.updateOne({ _id: task, $or: [{ availableAt: { $lte: now } }, ...(manual ? [{ owner: { $exists: false } }] : [])] },
      { $set: { owner, availableAt: new Date(now.getTime() + leaseMs) } }, { upsert: true });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return { acquired: false };
    throw error;
  }
  const renew = setInterval(() => {
    void Lease.updateOne({ _id: task, owner }, { $set: { availableAt: new Date(Date.now() + leaseMs) } })
      .catch(() => logger.warn({ task }, 'Could not renew the scheduled task lease'));
  }, leaseMs / 3);
  renew.unref();
  try { return { acquired: true, result: await run() }; }
  finally {
    clearInterval(renew);
    await Lease.updateOne({ _id: task, owner }, { $unset: { owner: 1 }, $set: { availableAt: new Date(now.getTime() + intervalMs) } });
  }
}
