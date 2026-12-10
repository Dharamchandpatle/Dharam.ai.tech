import type { CookieOptions } from 'express';
import type { CorsOptions } from 'cors';
import { env } from './env';

export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // Same-origin / server-to-server requests have no Origin header.
    if (!origin || env.corsOrigins.includes(origin)) return callback(null, true);
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'Idempotency-Key'],
  exposedHeaders: ['X-Request-Id', 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
  maxAge: 600,
};

export const COOKIE_NAMES = {
  access: 'js_at',
  refresh: 'js_rt',
} as const;

/** The production Blueprint uses Lax cookies with sibling HTTPS domains. */
export function baseCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.cookieSameSite,
    domain: env.COOKIE_DOMAIN || undefined,
    path: '/',
  };
}

export function refreshCookieOptions(maxAgeMs: number): CookieOptions {
  return { ...baseCookieOptions(), path: '/api/v1/auth', maxAge: maxAgeMs };
}
