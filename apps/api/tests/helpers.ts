import type { Express } from 'express';
import request from 'supertest';
import { mailOutbox } from '../src/services/mail/mail.service';

export const PASSWORD = 'Sunrise2026';
export const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';

/** `name=value` pairs from Set-Cookie. */
export function cookies(res: request.Response): Record<string, string> {
  const raw = (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
  return Object.fromEntries(
    raw.map((c) => {
      const [pair] = c.split(';');
      const i = pair!.indexOf('=');
      return [pair!.slice(0, i), pair!.slice(i + 1)];
    }),
  );
}

export const cookieHeader = (c: Record<string, string>) =>
  Object.entries(c)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');

/** Registers a job seeker and returns a Cookie header string for authenticated calls. */
export async function signUp(app: Express, email: string, name = 'Test Seeker') {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .set('User-Agent', CHROME_UA)
    .send({ name, email, password: PASSWORD });
  if (res.status !== 201) throw new Error(`signUp failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { cookie: cookieHeader(cookies(res)), jar: cookies(res), id: res.body.data.account.id as string };
}

export function lastMailToken(tag: string): string {
  const mail = [...mailOutbox].reverse().find((m) => m.tag === tag);
  if (!mail) throw new Error(`No ${tag} email captured`);
  return decodeURIComponent(/token=([^&\s]+)/.exec(mail.text)![1]!);
}
