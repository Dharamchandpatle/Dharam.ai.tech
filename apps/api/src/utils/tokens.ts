import crypto from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import type { ActorModel } from '@jobsetu/shared';
import { env } from '../config/env';

export interface AccessTokenPayload {
  sub: string;
  /** Which account collection the subject belongs to. */
  kind: Exclude<ActorModel, 'System'>;
  /** Permission keys (staff only), embedded to avoid a DB hit per request. */
  perms?: string[];
  staffCredentialVersion?: number;
  userCredentialVersion?: number;
}

const ISSUER = 'jobsetu';

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_TTL as SignOptions['expiresIn'],
    issuer: ISSUER,
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, {
    issuer: ISSUER,
    algorithms: ['HS256'],
  }) as AccessTokenPayload & jwt.JwtPayload;
}

export function signRefreshToken(sub: string, kind: AccessTokenPayload['kind'], tokenId: string, staffCredentialVersion?: number, userCredentialVersion?: number) {
  return jwt.sign({ sub, kind, jti: tokenId, staffCredentialVersion, userCredentialVersion }, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_TTL as SignOptions['expiresIn'],
    issuer: ISSUER,
    algorithm: 'HS256',
  });
}

export interface RefreshTokenPayload {
  sub: string;
  kind: AccessTokenPayload['kind'];
  jti: string;
  staffCredentialVersion?: number;
  userCredentialVersion?: number;
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  return jwt.verify(token, env.JWT_REFRESH_SECRET, {
    issuer: ISSUER,
    algorithms: ['HS256'],
  }) as RefreshTokenPayload & jwt.JwtPayload;
}

/** Opaque random token (email verification, password reset, unsubscribe links). */
export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** Store only hashes of opaque tokens so a DB leak cannot be replayed. */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
