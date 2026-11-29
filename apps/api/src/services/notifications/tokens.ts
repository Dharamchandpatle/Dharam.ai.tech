import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env';

/**
 * Signed tokens for unsubscribe and click-tracking links. A token names only an id and a category, and it is signed with a
 * key that only the server holds, so it cannot be forged or edited. Tokens carry no email address or personal details.
 */

const key = () => `${env.JWT_REFRESH_SECRET}:notification-links`;

function sign(body: string): string {
  return createHmac('sha256', key()).update(body).digest('base64url').slice(0, 43);
}

export function signLinkToken(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

/** Returns the payload when the signature is valid and the token has not expired. Otherwise null. */
export function verifyLinkToken<T extends Record<string, unknown>>(token: string): T | null {
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const given = token.slice(dot + 1);
  const expected = sign(body);
  if (given.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & { exp?: number };
    if (payload.exp && payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

const YEAR_MS = 365 * 86_400_000;

export const unsubscribeToken = (userId: string, category: string) => signLinkToken({ k: 'unsub', u: userId, c: category, exp: Date.now() + YEAR_MS });
export const clickToken = (deliveryId: string) => signLinkToken({ k: 'click', d: deliveryId });
