import crypto from 'node:crypto';
import { env } from '../config/env';
import { ApiError } from '../utils/api-error';
import type { GoogleProfile } from './auth.service';

/**
 * Google OAuth 2.0 authorization-code flow with PKCE (no SDK required).
 * Enabled only when GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REDIRECT_URI are all set.
 * CSRF: a random `state` plus the PKCE verifier live in an HMAC-signed, httpOnly, 10-minute cookie.
 */
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

export const OAUTH_STATE_COOKIE = 'js_oauth';
export const OAUTH_STATE_MAX_AGE_MS = 10 * 60 * 1000;

interface StatePayload {
  state: string;
  verifier: string;
  next: string;
  exp: number;
}

const b64url = (buf: Buffer) => buf.toString('base64url');
const hmacKey = () => crypto.createHash('sha256').update(`oauth-state:${env.JWT_REFRESH_SECRET}`).digest();
const sign = (data: string) => b64url(crypto.createHmac('sha256', hmacKey()).update(data).digest());

function encodeState(p: StatePayload): string {
  const data = b64url(Buffer.from(JSON.stringify(p)));
  return `${data}.${sign(data)}`;
}

function decodeState(cookie: string | undefined): StatePayload {
  if (!cookie) throw ApiError.badRequest('Sign-in session expired');
  const [data, sig] = cookie.split('.');
  if (!data || !sig) throw ApiError.badRequest('Invalid sign-in state');
  const expected = Buffer.from(sign(data));
  const actual = Buffer.from(sig);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw ApiError.badRequest('Invalid sign-in state');
  }
  const payload = JSON.parse(Buffer.from(data, 'base64url').toString()) as StatePayload;
  if (payload.exp < Date.now()) throw ApiError.badRequest('Sign-in session expired');
  return payload;
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export const googleOAuth = {
  isEnabled: () => env.googleEnabled,

  /** Returns the Google consent URL and the signed state cookie value. */
  start(next: string): { url: string; stateCookie: string } {
    if (!env.googleEnabled) throw ApiError.notFound('Google sign-in');
    const state = b64url(crypto.randomBytes(24));
    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const params = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID!,
      redirect_uri: env.GOOGLE_REDIRECT_URI!,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    return {
      url: `${AUTH_URL}?${params}`,
      stateCookie: encodeState({ state, verifier, next, exp: Date.now() + OAUTH_STATE_MAX_AGE_MS }),
    };
  },

  /** Validates state, exchanges the code and returns the verified Google profile plus the post-login path. */
  async complete(code: string | undefined, state: string | undefined, stateCookie: string | undefined) {
    if (!env.googleEnabled) throw ApiError.notFound('Google sign-in');
    const saved = decodeState(stateCookie);
    if (!code || !state || !safeEqual(state, saved.state)) throw ApiError.badRequest('Invalid sign-in state');

    const tokenRes = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID!,
        client_secret: env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: env.GOOGLE_REDIRECT_URI!,
        grant_type: 'authorization_code',
        code_verifier: saved.verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!tokenRes.ok) throw ApiError.unauthorized('Google sign-in failed');
    const { access_token: accessToken } = (await tokenRes.json()) as { access_token?: string };
    if (!accessToken) throw ApiError.unauthorized('Google sign-in failed');

    const infoRes = await fetch(USERINFO_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!infoRes.ok) throw ApiError.unauthorized('Google sign-in failed');
    const info = (await infoRes.json()) as { sub?: string; email?: string; email_verified?: boolean; name?: string };
    if (!info.sub || !info.email) throw ApiError.unauthorized('Google did not return an email address');

    const profile: GoogleProfile = {
      sub: info.sub,
      email: info.email,
      emailVerified: info.email_verified === true,
      name: info.name ?? null,
    };
    return { profile, next: saved.next };
  },
};
