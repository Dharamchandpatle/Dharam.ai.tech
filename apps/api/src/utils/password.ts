import bcrypt from 'bcryptjs';
import { env } from '../config/env';

export const PASSWORD_POLICY = {
  minLength: 8,
  maxLength: 72, // bcrypt only uses the first 72 bytes
} as const;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, env.BCRYPT_SALT_ROUNDS);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
