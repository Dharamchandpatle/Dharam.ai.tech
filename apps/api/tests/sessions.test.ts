import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { seedDatabase } from '../src/db/seed';
import { CHROME_UA, PASSWORD, cookieHeader, cookies, signUp } from './helpers';

const app = createApp();
const WEB = 'http://localhost:5173';

beforeAll(async () => {
  await seedDatabase({ reset: true });
});

/** Signs in again to create a second device for the same account. */
async function signInDevice(email: string, userAgent: string) {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .set('Origin', WEB)
    .set('User-Agent', userAgent)
    .send({ email, password: PASSWORD })
    .expect(200);
  return { cookie: cookieHeader(cookies(res)), jar: cookies(res) };
}

describe('device sessions', () => {
  it('lists each signed-in device once and flags only the one making the request', async () => {
    const phone = await signUp(app, 'devices@example.com', 'Device User');
    const laptop = await signInDevice('devices@example.com', CHROME_UA);

    const res = await request(app).get('/api/v1/auth/sessions').set('Cookie', phone.cookie).expect(200);
    const sessions = res.body.data as { id: string; device: string | null; isCurrent: boolean; lastUsedAt: string }[];
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((s) => s.isCurrent)).toHaveLength(1);
    expect(sessions.every((s) => s.device === 'Chrome on Windows')).toBe(true);
    // Only the device labels and times are returned. No IP addresses or token material.
    expect(JSON.stringify(res.body)).not.toMatch(/tokenHash|ipHash|js_rt|\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);

    // The laptop sees the same two devices, with the flag on its own row.
    const fromLaptop = await request(app).get('/api/v1/auth/sessions').set('Cookie', laptop.cookie).expect(200);
    expect(fromLaptop.body.data.filter((s: { isCurrent: boolean }) => s.isCurrent)).toHaveLength(1);
    const currentOnPhone = sessions.find((s) => s.isCurrent)!.id;
    const currentOnLaptop = fromLaptop.body.data.find((s: { isCurrent: boolean }) => s.isCurrent).id;
    expect(currentOnPhone).not.toBe(currentOnLaptop);
  });

  it('signs out another device: its refresh token stops working straight away', async () => {
    const phone = await signUp(app, 'revoke-one@example.com');
    const laptop = await signInDevice('revoke-one@example.com', CHROME_UA);

    const list = await request(app).get('/api/v1/auth/sessions').set('Cookie', phone.cookie).expect(200);
    const laptopRow = list.body.data.find((s: { isCurrent: boolean }) => !s.isCurrent);
    expect(laptopRow).toBeDefined();

    await request(app)
      .delete(`/api/v1/auth/sessions/${laptopRow.id}`)
      .set('Origin', WEB)
      .set('Cookie', phone.cookie)
      .expect(200);

    // The laptop's refresh cookie no longer rotates into a session.
    await request(app).post('/api/v1/auth/refresh').set('Origin', WEB).set('Cookie', `js_rt=${laptop.jar.js_rt}`).expect(401);

    // The phone is still signed in, and the revoked device is gone from the list.
    await request(app).get('/api/v1/auth/session').set('Cookie', phone.cookie).expect(200);
    const after = await request(app).get('/api/v1/auth/sessions').set('Cookie', phone.cookie).expect(200);
    expect(after.body.data).toHaveLength(1);
    expect(after.body.data[0].isCurrent).toBe(true);

    // The revocation is written to the account's activity history.
    const activity = await request(app).get('/api/v1/me/activity').set('Cookie', phone.cookie).expect(200);
    expect(activity.body.data.some((a: { type: string }) => a.type === 'session_revoked')).toBe(true);
  });

  it('refuses to revoke the device making the request, and points to sign-out', async () => {
    const user = await signUp(app, 'self-revoke@example.com');
    const list = await request(app).get('/api/v1/auth/sessions').set('Cookie', user.cookie).expect(200);
    const current = list.body.data.find((s: { isCurrent: boolean }) => s.isCurrent);

    const res = await request(app)
      .delete(`/api/v1/auth/sessions/${current.id}`)
      .set('Origin', WEB)
      .set('Cookie', user.cookie)
      .expect(409);
    expect(res.body.error.message).toMatch(/sign out/i);
    await request(app).get('/api/v1/auth/session').set('Cookie', user.cookie).expect(200);
  });

  it("cannot see or revoke another account's device, and the answer does not reveal it exists", async () => {
    const owner = await signUp(app, 'owner-sessions@example.com');
    const ownerOther = await signInDevice('owner-sessions@example.com', CHROME_UA);
    const intruder = await signUp(app, 'intruder-sessions@example.com');

    const ownerList = await request(app).get('/api/v1/auth/sessions').set('Cookie', owner.cookie).expect(200);
    const victimSession = ownerList.body.data.find((s: { isCurrent: boolean }) => !s.isCurrent).id;

    // Intruder's own list never contains the owner's sessions.
    const intruderList = await request(app).get('/api/v1/auth/sessions').set('Cookie', intruder.cookie).expect(200);
    expect(intruderList.body.data.map((s: { id: string }) => s.id)).not.toContain(victimSession);

    // Revoking it fails the same way as a session that does not exist.
    const foreign = await request(app)
      .delete(`/api/v1/auth/sessions/${victimSession}`)
      .set('Origin', WEB)
      .set('Cookie', intruder.cookie)
      .expect(404);
    const missing = await request(app)
      .delete('/api/v1/auth/sessions/64b000000000000000000000')
      .set('Origin', WEB)
      .set('Cookie', intruder.cookie)
      .expect(404);
    expect(foreign.body.error.message).toBe(missing.body.error.message);

    // The owner's other device is untouched.
    await request(app).get('/api/v1/auth/session').set('Cookie', ownerOther.cookie).expect(200);
  });

  it('requires a session to list or revoke devices, and rejects malformed ids', async () => {
    await request(app).get('/api/v1/auth/sessions').expect(401);
    await request(app).delete('/api/v1/auth/sessions/64b000000000000000000000').set('Origin', WEB).expect(401);

    const user = await signUp(app, 'bad-id@example.com');
    await request(app).delete('/api/v1/auth/sessions/not-an-id').set('Origin', WEB).set('Cookie', user.cookie).expect(422);
  });
});
