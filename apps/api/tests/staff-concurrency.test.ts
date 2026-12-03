import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { bootstrapDatabase } from '../src/db/bootstrap';
import { Admin, Role } from '../src/models';
import { hashPassword } from '../src/utils/password';
import { cookieHeader, cookies, PASSWORD } from './helpers';

const app = createApp();
const origin = 'http://localhost:5173';
const firstEmail = 'first-owner@example.test';
const secondEmail = 'second-owner@example.test';
const initialPassword = 'Test-Owner-Password-2026';
let first: { id: string; cookie: string };
let second: { id: string; cookie: string };

async function login(email: string, password = PASSWORD) {
  const response = await request(app).post('/api/v1/auth/login').set('Origin', origin)
    .send({ email, password, accountType: 'admin' }).expect(200);
  return cookieHeader(cookies(response));
}

beforeAll(async () => {
  await bootstrapDatabase({}, { SEED_ADMIN_EMAIL: firstEmail, SEED_ADMIN_PASSWORD: initialPassword });
  const role = await Role.findOne({ slug: 'super_admin' }).orFail();
  const initial = await Admin.findOne({ email: firstEmail }).orFail();
  const extra = await Admin.create({ name: 'Second owner', email: secondEmail, role: role._id,
    passwordHash: await hashPassword(PASSWORD), status: 'active', emailVerifiedAt: new Date() });
  first = { id: String(initial._id), cookie: await login(firstEmail, initialPassword) };
  second = { id: String(extra._id), cookie: await login(secondEmail) };
});

describe('last active Super Admin protection', () => {
  it('serializes simultaneous suspensions from two Super Admin sessions', async () => {
    const suspend = (actor: { cookie: string }, target: { id: string }) =>
      request(app).patch('/api/v1/admin/staff/' + target.id + '/status').set('Origin', origin)
        .set('Cookie', actor.cookie).send({ status: 'suspended', reason: 'Concurrent protection test' });
    const results = await Promise.all([suspend(first, second), suspend(second, first)]);
    expect(results.map(result => result.status).sort()).toEqual([200, 409]);
    expect(await Admin.countDocuments({ role: (await Role.findOne({ slug: 'super_admin' }).orFail())._id, status: 'active' })).toBe(1);
  });
});
