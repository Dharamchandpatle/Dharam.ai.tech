import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createLimiter } from '../src/middleware/rate-limit';

/** A tiny app with one limiter switched on, so the 429 path is exercised even under NODE_ENV=test. */
function appWith(limit: number) {
  const app = express();
  app.set('trust proxy', 0);
  app.get('/', createLimiter({ limit, windowMs: 60_000, message: 'slow down', skip: () => false }), (_req, res) => {
    res.json({ ok: true });
  });
  return app;
}

describe('rate limiting', () => {
  it('answers 429 with the API error shape once the limit is spent', async () => {
    const app = appWith(2);
    await request(app).get('/').expect(200);
    await request(app).get('/').expect(200);
    const blocked = await request(app).get('/').expect(429);
    expect(blocked.body).toMatchObject({ success: false, error: { code: 'RATE_LIMITED', message: 'slow down' } });
  });

  it('sends draft-7 rate-limit headers so clients can back off', async () => {
    const res = await request(appWith(5)).get('/').expect(200);
    expect(res.headers['ratelimit-policy']).toBeDefined();
    expect(res.headers['ratelimit']).toBeDefined();
  });

  it('does not leak a legacy X-RateLimit header', async () => {
    const res = await request(appWith(5)).get('/').expect(200);
    expect(res.headers['x-ratelimit-limit']).toBeUndefined();
  });
});
