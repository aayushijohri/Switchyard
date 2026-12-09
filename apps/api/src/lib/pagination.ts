import { z } from 'zod';
import { ValidationError } from './errors.js';

export const UuidSchema = z.string().uuid('Invalid UUID format');

export const BigIntCursorSchema = z
  .string()
  .regex(/^[1-9]\d{0,18}$/, 'Cursor must be a positive integer ID');

export function parseLimitParam(raw: unknown, defaultLimit: number, maxLimit: number): number {
  if (raw === undefined || raw === null || raw === '') {
    return defaultLimit;
  }
  if (typeof raw !== 'string') {
    throw new ValidationError('limit must be a positive integer');
  }
  if (!/^\d+$/.test(raw)) {
    throw new ValidationError('limit must be a positive integer');
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maxLimit) {
    throw new ValidationError(`limit must be an integer between 1 and ${maxLimit}`);
  }
  return parsed;
}

export function parseUuidCursor(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  if (typeof raw !== 'string' || !UuidSchema.safeParse(raw).success) {
    throw new ValidationError('Invalid cursor format: expected UUID');
  }
  return raw;
}

export function parseBigIntCursor(raw: unknown): bigint | undefined {
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  if (typeof raw !== 'string' || !BigIntCursorSchema.safeParse(raw).success) {
    throw new ValidationError('Invalid cursor format: expected positive integer ID');
  }
  return BigInt(raw);
}

export function parsePositiveIntParam(raw: unknown, name: string): number {
  if (typeof raw !== 'string' || !/^[1-9]\d{0,9}$/.test(raw)) {
    throw new ValidationError(`${name} must be a positive integer`);
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new ValidationError(`${name} must be a positive integer`);
  }
  return parsed;
}
