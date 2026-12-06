import { createHmac, randomUUID } from 'node:crypto';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { RequestLease } from '../models/request-lease.model';
import { ApiError } from '../utils/api-error';

/** Serializes matching requests across API replicas without storing their bodies or results. */
export async function withRequestLeases<T>(
  scope: string, keys: readonly unknown[], work: () => Promise<T>, message: string, cooldownMs = 0,
): Promise<T> {
  const ids = [...new Set(keys.map((key) => createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update(JSON.stringify([scope, key])).digest('hex')))].sort();
  const owner = randomUUID();
  const acquired: string[] = [];
  let success = false;
  try {
    for (const _id of ids) {
      const now = new Date();
      try {
        await RequestLease.updateOne({ _id, expiresAt: { $lte: now } },
          { $set: { owner, expiresAt: new Date(now.getTime() + 5 * 60_000) } }, { upsert: true, maxTimeMS: 5000 });
        acquired.push(_id);
      } catch (error) {
        if ((error as { code?: number }).code === 11000) throw ApiError.conflict(message);
        throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'The request could not be reserved. Try again later.');
      }
    }
    const result = await work();
    success = true;
    return result;
  } finally {
    if (acquired.length) {
      try {
        await RequestLease.updateMany({ _id: { $in: acquired }, owner },
          { $set: { expiresAt: new Date(Date.now() + (success ? cooldownMs : 0)) } }, { maxTimeMS: 5000 });
      } catch {
        logger.warn({ scope }, 'Could not release request lease; it will expire automatically');
      }
    }
  }
}
