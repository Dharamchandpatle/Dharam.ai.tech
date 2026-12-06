import type { Request, Response } from 'express';
import type {
  changePasswordSchema,
  employerRegisterSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  tokenSchema,
  updateProfileSchema,
} from '@jobsetu/shared';
import { objectIdSchema } from '@jobsetu/shared';
import { z } from 'zod';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { baseCookieOptions, COOKIE_NAMES, refreshCookieOptions } from '../config/security';
import { googleOAuth, OAUTH_STATE_COOKIE, OAUTH_STATE_MAX_AGE_MS } from '../services/google-oauth.service';
import { authService, kindFromType, type IssuedTokens, type RequestContext } from '../services/auth.service';
import { sessionService } from '../services/session.service';
import { ApiError } from '../utils/api-error';
import { sendSuccess } from '../utils/api-response';
import { verifyAccessToken } from '../utils/tokens';
import { validatedParams } from '../middleware/validate';

type Body<S extends z.ZodTypeAny> = z.output<S>;

export const sessionParamsSchema = z.object({ id: objectIdSchema });

const ctxOf = (req: Request, res?: Response): RequestContext => ({
  ip: req.ip ?? null,
  userAgent: req.get('user-agent') ?? null,
  requestId: res?.locals.requestId ?? null,
});

function setAuthCookies(res: Response, tokens: IssuedTokens) {
  res.cookie(COOKIE_NAMES.access, tokens.accessToken, { ...baseCookieOptions(), maxAge: tokens.accessMaxAgeMs });
  res.cookie(COOKIE_NAMES.refresh, tokens.refreshToken, refreshCookieOptions(tokens.refreshMaxAgeMs));
}

function clearAuthCookies(res: Response) {
  res.clearCookie(COOKIE_NAMES.access, baseCookieOptions());
  const { maxAge: _ignored, ...refreshOpts } = refreshCookieOptions(0);
  res.clearCookie(COOKIE_NAMES.refresh, refreshOpts);
}

const refreshCookie = (req: Request) => req.cookies?.[COOKIE_NAMES.refresh] as string | undefined;

function requireAuthPayload(req: Request) {
  if (!req.auth) throw ApiError.unauthorized();
  return req.auth;
}

/** Only internal paths are accepted as post-login destinations (no open redirects). */
const safeNext = (value: unknown, fallback = '/dashboard') =>
  typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\') ? value : fallback;

const oauthCookieOptions = () => ({
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  // Lax: the cookie must accompany the top-level redirect back from Google.
  sameSite: 'lax' as const,
  path: '/api/v1/auth/google',
});

export const authController = {
  providers(_req: Request, res: Response) {
    sendSuccess(res, { google: googleOAuth.isEnabled() });
  },

  googleStart(req: Request, res: Response) {
    const { url, stateCookie } = googleOAuth.start(safeNext(req.query.next));
    res.cookie(OAUTH_STATE_COOKIE, stateCookie, { ...oauthCookieOptions(), maxAge: OAUTH_STATE_MAX_AGE_MS });
    res.redirect(302, url);
  },

  /** Google redirects the browser here; we always answer with a redirect back to the web app. */
  async googleCallback(req: Request, res: Response) {
    res.clearCookie(OAUTH_STATE_COOKIE, oauthCookieOptions());
    const fail = (reason: string) => res.redirect(302, `${env.WEB_APP_URL}/login?error=${reason}`);
    if (typeof req.query.error === 'string') return fail('google_cancelled');
    try {
      const { profile, next } = await googleOAuth.complete(
        typeof req.query.code === 'string' ? req.query.code : undefined,
        typeof req.query.state === 'string' ? req.query.state : undefined,
        req.cookies?.[OAUTH_STATE_COOKIE] as string | undefined,
      );
      const { tokens, created } = await authService.googleSignIn(profile, ctxOf(req, res));
      setAuthCookies(res, tokens);
      res.redirect(302, `${env.WEB_APP_URL}${created ? '/dashboard?welcome=1' : next}`);
    } catch (err) {
      logger.warn({ err }, 'Google sign-in failed');
      const unverified = err instanceof ApiError && err.statusCode === 403;
      fail(unverified ? 'google_unverified' : 'google_failed');
    }
  },

  async register(req: Request, res: Response) {
    const { account, tokens } = await authService.register(req.body as Body<typeof registerSchema>, ctxOf(req, res));
    setAuthCookies(res, tokens);
    sendSuccess(res, { account }, 201);
  },

  async registerEmployer(req: Request, res: Response) {
    const { account, tokens } = await authService.registerEmployer(
      req.body as Body<typeof employerRegisterSchema>,
      ctxOf(req, res),
    );
    setAuthCookies(res, tokens);
    sendSuccess(res, { account }, 201);
  },

  async login(req: Request, res: Response) {
    const { email, password, accountType } = req.body as Body<typeof loginSchema>;
    const { account, tokens } = await authService.login(kindFromType(accountType), email, password, ctxOf(req, res));
    setAuthCookies(res, tokens);
    sendSuccess(res, { account });
  },

  async refresh(req: Request, res: Response) {
    try {
      const { account, tokens } = await authService.refresh(refreshCookie(req), ctxOf(req, res));
      setAuthCookies(res, tokens);
      sendSuccess(res, { account });
    } catch (err) {
      if (err instanceof ApiError && [401, 403].includes(err.statusCode)) clearAuthCookies(res);
      throw err;
    }
  },

  /**
   * Bootstraps the client session in one request without 401 noise:
   * valid access cookie → account; else a valid refresh cookie is rotated; else `{ account: null }`.
   */
  async session(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    const access = req.cookies?.[COOKIE_NAMES.access] as string | undefined;
    if (access) {
      const payload = (() => {
        try { return verifyAccessToken(access); } catch { return null; }
      })();
      if (payload) {
        try {
          return sendSuccess(res, { account: await authService.me(payload.kind, payload.sub, payload.staffCredentialVersion, payload.userCredentialVersion) });
        } catch (err) {
          if (!(err instanceof ApiError) || ![401, 403].includes(err.statusCode)) throw err;
        }
      }
    }
    if (refreshCookie(req)) {
      try {
        const { account, tokens } = await authService.refresh(refreshCookie(req), ctxOf(req, res));
        setAuthCookies(res, tokens);
        return sendSuccess(res, { account });
      } catch (err) {
        if (!(err instanceof ApiError) || ![401, 403].includes(err.statusCode)) throw err;
        clearAuthCookies(res);
      }
    }
    sendSuccess(res, { account: null });
  },

  async logout(req: Request, res: Response) {
    await authService.logout(refreshCookie(req));
    clearAuthCookies(res);
    sendSuccess(res, { signedOut: true });
  },

  async logoutAll(req: Request, res: Response) {
    const auth = requireAuthPayload(req);
    await authService.logoutAll(auth.kind, auth.sub, ctxOf(req, res));
    clearAuthCookies(res);
    sendSuccess(res, { signedOut: true });
  },

  /** Devices signed in to the caller's account. The current device is flagged, never revoked from this list. */
  async listSessions(req: Request, res: Response) {
    const auth = requireAuthPayload(req);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await sessionService.list(auth.kind, auth.sub, refreshCookie(req)));
  },

  async revokeSession(req: Request, res: Response) {
    const auth = requireAuthPayload(req);
    const { id } = validatedParams(res, sessionParamsSchema);
    await sessionService.revoke(auth.kind, auth.sub, id, refreshCookie(req), ctxOf(req, res));
    sendSuccess(res, { revoked: true });
  },

  async me(req: Request, res: Response) {
    const auth = requireAuthPayload(req);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, { account: await authService.me(auth.kind, auth.sub, auth.staffCredentialVersion, auth.userCredentialVersion) });
  },

  async updateMe(req: Request, res: Response) {
    const auth = requireAuthPayload(req);
    const account = await authService.updateProfile(auth.kind, auth.sub, req.body as Body<typeof updateProfileSchema>);
    sendSuccess(res, { account });
  },

  async verifyEmail(req: Request, res: Response) {
    const { token } = req.body as Body<typeof tokenSchema>;
    sendSuccess(res, { account: await authService.verifyEmail(token) });
  },

  async resendVerification(req: Request, res: Response) {
    const auth = requireAuthPayload(req);
    await authService.resendVerification(auth.kind, auth.sub);
    sendSuccess(res, { sent: true });
  },

  async forgotPassword(req: Request, res: Response) {
    const { email, accountType } = req.body as Body<typeof forgotPasswordSchema>;
    await authService.forgotPassword(kindFromType(accountType), email);
    // Identical response whether or not the account exists.
    sendSuccess(res, { message: 'If an account exists for that email, a reset link is on its way.' });
  },

  async resetPassword(req: Request, res: Response) {
    const { token, password, accountType } = req.body as Body<typeof resetPasswordSchema>;
    await authService.resetPassword(kindFromType(accountType), token, password, ctxOf(req, res));
    clearAuthCookies(res);
    sendSuccess(res, { reset: true });
  },

  async changePassword(req: Request, res: Response) {
    const auth = requireAuthPayload(req);
    const { currentPassword, newPassword } = req.body as Body<typeof changePasswordSchema>;
    const tokens = await authService.changePassword(auth.kind, auth.sub, currentPassword, newPassword, ctxOf(req, res));
    setAuthCookies(res, tokens);
    sendSuccess(res, { changed: true });
  },
};
