import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Configure Google OAuth before the env module is evaluated.
vi.hoisted(() => {
  process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
  process.env.GOOGLE_REDIRECT_URI = 'http://localhost:5173/api/v1/auth/google/callback';
});

import { createApp } from '../src/app';
import { User } from '../src/models';
import { cookieHeader, cookies, PASSWORD, signUp } from './helpers';

const app = createApp();
const WEB = 'http://localhost:5173';
const realFetch = globalThis.fetch;

/** Stubs Google's token + userinfo endpoints; everything else goes to the real fetch. */
function mockGoogle(profile: Record<string, unknown>, { tokenOk = true } = {}) {
  const calls: { url: string; body?: string }[] = [];
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      calls.push({ url, body: String(init?.body) });
      return new Response(JSON.stringify(tokenOk ? { access_token: 'ya29.test' } : { error: 'invalid_grant' }), { status: tokenOk ? 200 : 400 });
    }
    if (url.startsWith('https://openidconnect.googleapis.com/v1/userinfo')) {
      calls.push({ url });
      return new Response(JSON.stringify(profile), { status: 200 });
    }
    return realFetch(input, init);
  });
  return calls;
}

/** Starts the flow and returns the state + cookie the browser would carry back. */
async function startFlow(next = '/dashboard/alerts') {
  const res = await request(app).get(`/api/v1/auth/google?next=${encodeURIComponent(next)}`).expect(302);
  const location = new URL(res.headers.location as string);
  return { location, state: location.searchParams.get('state')!, cookie: cookieHeader(cookies(res)) };
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe('Google OAuth (configured)', () => {
  it('advertises the provider and redirects to Google with PKCE and state', async () => {
    expect((await request(app).get('/api/v1/auth/providers')).body.data).toEqual({ google: true });
    const { location, cookie } = await startFlow();
    expect(location.origin + location.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(location.searchParams.get('client_id')).toBe('test-client.apps.googleusercontent.com');
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(location.searchParams.get('scope')).toBe('openid email profile');
    expect(cookie).toMatch(/js_oauth=/);
  });

  it('creates a verified account for a new Google user and signs them in', async () => {
    const calls = mockGoogle({ sub: 'g-111', email: 'NewPerson@gmail.com', email_verified: true, name: 'New Person' });
    const { state, cookie } = await startFlow();
    const res = await request(app).get(`/api/v1/auth/google/callback?code=abc&state=${state}`).set('Cookie', cookie).expect(302);
    expect(res.headers.location).toBe(`${WEB}/dashboard?welcome=1`);
    expect(cookies(res).js_at).toBeTruthy();
    expect(calls[0]!.body).toContain('code_verifier=');

    const user = await User.findOne({ email: 'newperson@gmail.com' }).select('+googleId +passwordHash').lean();
    expect(user).toMatchObject({ googleId: 'g-111', name: 'New Person', passwordHash: null });
    expect(user!.emailVerifiedAt).toBeInstanceOf(Date);

    // Google-only accounts cannot password-login (no password set).
    await request(app).post('/api/v1/auth/login').send({ email: 'newperson@gmail.com', password: PASSWORD }).expect(401);
    const profile = await request(app).get('/api/v1/me/profile').set('Cookie', cookieHeader(cookies(res))).expect(200);
    expect(profile.body.data).toMatchObject({ hasPassword: false, googleLinked: true });
  });

  it('links Google to an existing account with the same verified email and returns to `next`', async () => {
    await signUp(app, 'existing@gmail.com', 'Existing User');
    mockGoogle({ sub: 'g-222', email: 'existing@gmail.com', email_verified: true, name: 'Existing' });
    const { state, cookie } = await startFlow('/dashboard/alerts');
    const res = await request(app).get(`/api/v1/auth/google/callback?code=abc&state=${state}`).set('Cookie', cookie).expect(302);
    expect(res.headers.location).toBe(`${WEB}/dashboard/alerts`);
    const user = await User.findOne({ email: 'existing@gmail.com' }).select('+googleId').lean();
    expect(user!.googleId).toBe('g-222');
    expect(user!.name).toBe('Existing User');
  });

  it('rejects tampered state, missing cookie, unverified emails and failed exchanges', async () => {
    mockGoogle({ sub: 'g-333', email: 'x@gmail.com', email_verified: true });
    const { state, cookie } = await startFlow();
    let res = await request(app).get(`/api/v1/auth/google/callback?code=abc&state=${state}x`).set('Cookie', cookie).expect(302);
    expect(res.headers.location).toBe(`${WEB}/login?error=google_failed`);
    res = await request(app).get(`/api/v1/auth/google/callback?code=abc&state=${state}`).expect(302);
    expect(res.headers.location).toBe(`${WEB}/login?error=google_failed`);

    mockGoogle({ sub: 'g-444', email: 'unverified@gmail.com', email_verified: false });
    const second = await startFlow();
    res = await request(app).get(`/api/v1/auth/google/callback?code=abc&state=${second.state}`).set('Cookie', second.cookie).expect(302);
    expect(res.headers.location).toBe(`${WEB}/login?error=google_unverified`);
    expect(await User.exists({ email: 'unverified@gmail.com' })).toBeNull();

    mockGoogle({}, { tokenOk: false });
    const third = await startFlow();
    res = await request(app).get(`/api/v1/auth/google/callback?code=bad&state=${third.state}`).set('Cookie', third.cookie).expect(302);
    expect(res.headers.location).toBe(`${WEB}/login?error=google_failed`);

    res = await request(app).get('/api/v1/auth/google/callback?error=access_denied').expect(302);
    expect(res.headers.location).toBe(`${WEB}/login?error=google_cancelled`);
  });

  it('ignores external `next` targets (no open redirect)', async () => {
    mockGoogle({ sub: 'g-555', email: 'safe@gmail.com', email_verified: true, name: 'Safe User' });
    await signUp(app, 'safe@gmail.com');
    const { state, cookie } = await startFlow('//evil.example/phish');
    const res = await request(app).get(`/api/v1/auth/google/callback?code=abc&state=${state}`).set('Cookie', cookie).expect(302);
    expect(res.headers.location).toBe(`${WEB}/dashboard`);
  });
});
