import { z } from 'zod';
import { ValidationError } from './errors.js';

const uuidSchema = z.string().uuid();

export function parseUuidParam(value: unknown, paramName = 'id'): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(`Invalid ${paramName} parameter: must be a valid UUID`, [
      { path: paramName, message: 'Invalid UUID format' },
    ]);
  }
  return parsed.data;
}
