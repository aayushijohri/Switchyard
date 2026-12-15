import jwt from 'jsonwebtoken';
import { randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getConfig } from '../../lib/config.js';
import { ValidationError } from '../../lib/errors.js';

export const BCRYPT_MAX_PASSWORD_BYTES = 72;

const dummyHashCache = new Map<number, string>();

/**
 * Computes and caches a dummy bcrypt hash matching the exact configured `BCRYPT_COST`
 * so failed-email login lookups take the same cryptographic work factor as real password checks.
 */
export function getDummyBcryptHash(): string {
  const cost = getConfig().BCRYPT_COST;
  let cached = dummyHashCache.get(cost);
  if (!cached) {
    cached = bcrypt.hashSync('switchyard_dummy_timing_parity_secret', cost);
    dummyHashCache.set(cost, cached);
  }
  return cached;
}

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
  const verified = jwt.verify(token, config.JWT_ACCESS_SECRET) as AccessTokenPayload & { scope?: string };
  if (verified.scope === 'org_select' || !verified.org || !verified.sub) {
    throw new Error('Invalid access token payload');
  }
  return verified;
}

export function signOrgSelectionToken(userId: string): string {
  const config = getConfig();
  return jwt.sign({ sub: userId, scope: 'org_select' }, config.JWT_ACCESS_SECRET, {
    expiresIn: '5m',
  });
}

export function verifyOrgSelectionToken(token: string): { userId: string } {
  const config = getConfig();
  const payload = jwt.verify(token, config.JWT_ACCESS_SECRET) as { sub?: string; scope?: string };
  if (payload.scope !== 'org_select' || !payload.sub) {
    throw new Error('Invalid organization selection token');
  }
  return { userId: payload.sub };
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
