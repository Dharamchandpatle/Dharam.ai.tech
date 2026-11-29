import { rateLimit } from 'express-rate-limit';
import { ERROR_CODES, type ApiFailure } from '@jobsetu/shared';
import { env } from '../config/env';

interface LimiterOptions {
  limit: number;
  windowMs: number;
  message: string;
  /** Tests switch limiting on explicitly; everything else is skipped under NODE_ENV=test. */
  skip?: () => boolean;
}

/** Every limiter answers in the same shape as other API errors, with a 429 status and a request id. */
export function createLimiter({ limit, windowMs, message, skip = () => env.isTest }: LimiterOptions) {
  return rateLimit({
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
  });
}

/** Global limiter for all API routes. Swap to a Redis store when running multiple instances. */
export const apiRateLimiter = createLimiter({
  limit: env.RATE_LIMIT_MAX,
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  message: 'Too many requests, please try again later',
});

/** Stricter limiter for credential and write endpoints (auth, reports, submissions, applications). */
export const sensitiveRateLimiter = createLimiter({
  limit: env.AUTH_RATE_LIMIT_MAX,
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  message: 'Too many attempts, please try again later',
});

/**
 * Search and listing endpoints. Each keystroke in the search box calls suggestions, so this window is short and the
 * limit is higher than the write limiter, but still stops scraping of the whole catalogue.
 */
export const searchRateLimiter = createLimiter({
  limit: env.SEARCH_RATE_LIMIT_MAX,
  windowMs: 60_000,
  message: 'Too many searches, please slow down',
});
