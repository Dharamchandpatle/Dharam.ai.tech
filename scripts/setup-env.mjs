#!/usr/bin/env node
/**
 * Creates apps/api/.env and apps/web/.env from their .env.example templates
 * and fills JWT secrets with fresh random values. Never overwrites an existing .env.
 *   npm run setup
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const secret = () => crypto.randomBytes(48).toString('base64url');

const targets = [
  {
    dir: 'apps/api',
    fill: (text) =>
      text
        .replace(/^JWT_ACCESS_SECRET=.*$/m, `JWT_ACCESS_SECRET=${secret()}`)
        .replace(/^JWT_REFRESH_SECRET=.*$/m, `JWT_REFRESH_SECRET=${secret()}`),
  },
  { dir: 'apps/web', fill: (text) => text },
];

for (const { dir, fill } of targets) {
  const example = path.join(root, dir, '.env.example');
  const target = path.join(root, dir, '.env');
  if (fs.existsSync(target)) {
    console.log(`• ${dir}/.env already exists — left unchanged`);
    continue;
  }
  fs.writeFileSync(target, fill(fs.readFileSync(example, 'utf8')));
  console.log(`✓ Created ${dir}/.env`);
}

console.log('\nNext: add MONGODB_URI to apps/api/.env (or keep MONGODB_IN_MEMORY=true), then `npm run dev`.');
