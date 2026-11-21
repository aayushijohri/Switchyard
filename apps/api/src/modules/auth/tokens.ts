import jwt from 'jsonwebtoken';
import { randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getConfig } from '../../lib/config.js';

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
  const config = getConfig();
  const salt = await bcrypt.genSalt(config.BCRYPT_COST);
  return await bcrypt.hash(password, salt);
}

export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return await bcrypt.compare(password, hash);
}
