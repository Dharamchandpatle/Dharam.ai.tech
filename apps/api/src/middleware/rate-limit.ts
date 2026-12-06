import { Redis } from '@upstash/redis';
import type { RequestHandler } from 'express';
import { rateLimit, type Options, type Store } from 'express-rate-limit';
import { ERROR_CODES, type ApiFailure } from '@jobsetu/shared';
import { env } from '../config/env';
import { logger } from '../config/logger';

const redis = env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
  ? new Redis({ url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN, retry: false,
    signal: () => AbortSignal.timeout(1500) })
  : undefined;

export const isUpstashRateLimitConfigured = Boolean(redis);

function redisStore(client: Redis, scope: string, windowMs: number): Store {
  const keyFor = (key: string) => `${env.SERVICE_NAME}:rate-limit:${scope}:${key}`;
  return {
    async increment(key) {
      const [totalHits, ttl] = await client.eval<[number], [number, number]>(`
        local hits = redis.call('INCR', KEYS[1])
        if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
        return {hits, redis.call('PTTL', KEYS[1])}
      `, [keyFor(key)], [windowMs]);
      return { totalHits, resetTime: new Date(Date.now() + ttl) };
    },
    async decrement(key) {
      await client.eval("if redis.call('EXISTS', KEYS[1]) == 1 then redis.call('DECR', KEYS[1]) end", [keyFor(key)], []);
    },
    async resetKey(key) {
      await client.del(keyFor(key));
    },
  };
}

interface LimiterOptions {
  limit: number;
  windowMs: number;
  message: string;
  redisScope?: string;
  /** Tests switch limiting on explicitly; everything else is skipped under NODE_ENV=test. */
  skip?: () => boolean;
}

/** Every limiter answers in the same shape as other API errors, with a 429 status and a request id. */
export function createLimiter({ limit, windowMs, message, redisScope, skip = () => env.isTest }: LimiterOptions): RequestHandler {
  const options: Partial<Options> = {
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip,
    handler: (_req, res) => {
      const body: ApiFailure = {
        success: false,
        error: { code: ERROR_CODES.RATE_LIMITED, message },
        requestId: res.locals.requestId,
      };
      res.status(429).json(body);
    },
  };
  const local = rateLimit(options);
  if (!redis || !redisScope) return local;
  const distributed = rateLimit({ ...options, store: redisStore(redis, redisScope, windowMs) });
  return (req, res, next) => distributed(req, res, (error) => {
    if (!error) return next();
    logger.warn({ scope: redisScope }, 'Upstash rate limiter unavailable, applying local limits');
    return local(req, res, next);
  });
}

/** Global limiter for all API routes. */
export const apiRateLimiter = createLimiter({
  redisScope: 'api',
  limit: env.RATE_LIMIT_MAX,
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  message: 'Too many requests, please try again later',
});

/** Stricter limiter for credential and write endpoints (auth, reports, submissions, applications). */
export const sensitiveRateLimiter = createLimiter({
  redisScope: 'sensitive',
  limit: env.AUTH_RATE_LIMIT_MAX,
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  message: 'Too many attempts, please try again later',
});

/**
 * Search and listing endpoints. Each keystroke in the search box calls suggestions, so this window is short and the
 * limit is higher than the write limiter, but still stops scraping of the whole catalogue.
 */
export const searchRateLimiter = createLimiter({
  redisScope: 'search',
  limit: env.SEARCH_RATE_LIMIT_MAX,
  windowMs: 60_000,
  message: 'Too many searches, please slow down',
});
