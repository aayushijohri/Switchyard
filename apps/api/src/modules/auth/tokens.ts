import jwt from 'jsonwebtoken';
import { randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getConfig } from '../../lib/config.js';
import { ValidationError } from '../../lib/errors.js';

export const BCRYPT_MAX_PASSWORD_BYTES = 72;

// Valid precomputed bcrypt hash used when login email does not exist so timing matches real hash checks
export const DUMMY_BCRYPT_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

export function assertPasswordByteLength(password: string): void {
  const byteLen = Buffer.byteLength(password, 'utf8');
  if (byteLen > BCRYPT_MAX_PASSWORD_BYTES) {
    throw new ValidationError(
      `Password exceeds maximum length of ${BCRYPT_MAX_PASSWORD_BYTES} UTF-8 bytes`,
      [{ path: 'password', message: `Password must be at most ${BCRYPT_MAX_PASSWORD_BYTES} UTF-8 bytes` }]
    );
  }
}

export interface AccessTokenPayload {
  sub: string;
  org: string;
  role: string;
}

export function signAccessToken(payload: AccessTokenPayload): string {
  const config = getConfig();
  return jwt.sign(payload, config.JWT_ACCESS_SECRET, {
    expiresIn: '15m',
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const config = getConfig();
  return jwt.verify(token, config.JWT_ACCESS_SECRET) as AccessTokenPayload;
}

export function generateRefreshTokenString(): string {
  return randomBytes(32).toString('hex');
}

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function hashPassword(password: string): Promise<string> {
  assertPasswordByteLength(password);
  const config = getConfig();
  const salt = await bcrypt.genSalt(config.BCRYPT_COST);
  return await bcrypt.hash(password, salt);
}

export async function comparePassword(password: string, hash: string): Promise<boolean> {
  if (Buffer.byteLength(password, 'utf8') > BCRYPT_MAX_PASSWORD_BYTES) {
    return false;
  }
  return await bcrypt.compare(password, hash);
}
