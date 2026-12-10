import { ERROR_CODES, type ErrorCode } from '@jobsetu/shared';
import { logger } from '../../config/logger';
import { AiQuota, AiUsage } from '../../models/ai-usage.model';
import { ApiError } from '../../utils/api-error';
import type { AiProviderName, AiTokens } from './provider';

export interface AiAttempt {
  provider: AiProviderName;
  model: string;
  operation: string;
  staffId?: string;
  sessionId?: string;
  attempt: number;
  latencyMs: number;
  tokens?: AiTokens;
  status: 'success' | 'cache_hit' | 'cancelled' | ErrorCode;
}

const DAY_MS = 86_400_000;

/** A single counter document per UTC day, shared by all service instances and providers. */
export async function reserveAiAttempt(perMinute: number, perDay: number, now = new Date()): Promise<void> {
  const day = now.toISOString().slice(0, 10);
  const minute = 'minutes.m' + (now.getUTCHours() * 60 + now.getUTCMinutes());
  const filter = {
    _id: day,
    requests: { $lt: perDay },
    $or: [{ [minute]: { $exists: false } }, { [minute]: { $lt: perMinute } }],
  };
  const update = {
    $inc: { requests: 1, [minute]: 1 },
    $setOnInsert: { expiresAt: new Date(Date.parse(day) + 2 * DAY_MS) },
  };
  try {
    await AiQuota.updateOne(filter, update, { upsert: true, setDefaultsOnInsert: false });
    return;
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }

  // A duplicate primary key can be either an exhausted quota or concurrent first use of this day.
  const result = await AiQuota.updateOne(filter, update);
  if (result.matchedCount) return;
  const counter = await AiQuota.findById(day).select('requests').lean();
  if (counter && counter.requests >= perDay) {
    throw new ApiError(429, ERROR_CODES.AI_DAILY_LIMIT_EXCEEDED, 'The daily AI request limit has been reached. It resets at midnight UTC.');
  }
  throw new ApiError(429, ERROR_CODES.AI_RATE_LIMITED, 'The AI request limit for this minute has been reached. Try again next minute.');
}

function tokenCount(value?: number) {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export async function recordAiAttempt({ tokens, ...attempt }: AiAttempt): Promise<void> {
  const inputTokens = tokenCount(tokens?.input);
  const outputTokens = tokenCount(tokens?.output);
  const totalTokens = tokenCount(tokens?.total)
    ?? (inputTokens !== undefined && outputTokens !== undefined ? tokenCount(inputTokens + outputTokens) : undefined);
  const metadata = { ...attempt, at: new Date(), inputTokens, outputTokens, totalTokens };
  try {
    await AiUsage.create(metadata);
  } catch {
    logger.warn(metadata, 'Could not persist AI usage');
  }
}
