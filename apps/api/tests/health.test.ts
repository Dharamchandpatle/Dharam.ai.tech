import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

const app = createApp();

describe('health & platform conventions', () => {
  it('GET /health reports liveness', async () => {
    const res = await request(app).get('/health').expect(200);
    expect(res.body).toMatchObject({ success: true, data: { status: 'ok' } });
    expect(res.body.requestId).toEqual(res.headers['x-request-id']);
  });

  it('GET /health/ready verifies the database round-trip', async () => {
    const res = await request(app).get('/health/ready').expect(200);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.checks.database.status).toBe('up');
    expect(typeof res.body.data.checks.database.latencyMs).toBe('number');
  });

  it('echoes a well-formed incoming X-Request-Id and replaces malformed ones', async () => {
    const good = await request(app).get('/health').set('X-Request-Id', 'trace-abc-12345');
    expect(good.headers['x-request-id']).toBe('trace-abc-12345');
    const bad = await request(app).get('/health').set('X-Request-Id', 'bad id!');
    expect(bad.headers['x-request-id']).not.toBe('bad id!');
  });

  it('returns the standard error envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/nope').expect(404);
    expect(res.body).toMatchObject({
      success: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(res.body.requestId).toBeTruthy();
  });

  it('rejects malformed JSON with 400 BAD_REQUEST', async () => {
    const res = await request(app)
      .post('/api/v1/jobs/some-job/apply')
      .set('Content-Type', 'application/json')
      .send('{"broken":')
      .expect(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('sets security headers and allows the configured web origin via CORS', async () => {
    const res = await request(app).get('/health').set('Origin', 'http://localhost:5173');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('does not grant CORS to unknown origins', async () => {
    const res = await request(app).get('/health').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
