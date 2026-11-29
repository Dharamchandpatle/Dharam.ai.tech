import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { ApiError } from '../utils/api-error';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated requests (OWASP "verify origin" pattern).
 * Production cookies are SameSite=None (web and API are cross-site), so a hostile page could
 * otherwise submit a form to the API with the user's cookies. Browsers always attach `Origin`
 * to cross-origin unsafe requests; we reject any that isn't on the CORS allow-list.
 * Requests without `Origin` (curl, server-to-server) carry no ambient browser cookies of concern.
 */
export const verifyOrigin: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.get('origin');
  if (origin && !env.corsOrigins.includes(origin)) {
    return next(ApiError.forbidden('Cross-site request blocked'));
  }
  next();
};
