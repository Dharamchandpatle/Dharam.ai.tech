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
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  exposedHeaders: ['X-Request-Id', 'RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset'],
  maxAge: 600,
};

export const COOKIE_NAMES = {
  access: 'js_at',
  refresh: 'js_rt',
} as const;

/**
 * httpOnly cookies keep tokens out of JS. In production the web app (Vercel) and API (Render)
 * live on different sites, so cookies must be `SameSite=None; Secure`.
 */
export function baseCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SECURE ? 'none' : 'lax',
    domain: env.COOKIE_DOMAIN || undefined,
    path: '/',
  };
}

export function refreshCookieOptions(maxAgeMs: number): CookieOptions {
  return { ...baseCookieOptions(), path: '/api/v1/auth', maxAge: maxAgeMs };
}
