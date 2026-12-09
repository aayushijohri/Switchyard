import { Request, Response, NextFunction } from 'express';
import { prisma } from './db.js';
import { RateLimitedError } from './errors.js';

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

const MAX_RATE_LIMIT_ENTRIES = 10000;
const rateLimitMap = new Map<string, RateLimitRecord>();

function pruneRateLimitMap(now: number): void {
  for (const [key, record] of rateLimitMap.entries()) {
    if (now > record.resetAt) {
      rateLimitMap.delete(key);
    }
  }
}

function setBoundedRateLimit(key: string, record: RateLimitRecord, now: number): void {
  if (rateLimitMap.has(key)) {
    rateLimitMap.delete(key);
  } else if (rateLimitMap.size >= MAX_RATE_LIMIT_ENTRIES) {
    pruneRateLimitMap(now);
    while (rateLimitMap.size >= MAX_RATE_LIMIT_ENTRIES) {
      const oldestKey = rateLimitMap.keys().next().value;
      if (oldestKey === undefined) break;
      rateLimitMap.delete(oldestKey);
    }
  }
  rateLimitMap.set(key, record);
}

export function getRateLimitMapSize(): number {
  return rateLimitMap.size;
}

export function clearRateLimitMap(): void {
  rateLimitMap.clear();
}

// Clean up expired entries every 5 minutes to prevent unbounded memory growth
setInterval(() => {
  pruneRateLimitMap(Date.now());
}, 5 * 60 * 1000).unref();

/**
 * Bounded process-local rate limiter.
 * Note: For multi-instance deployments, auth routes also enforce a shared PostgreSQL-backed
 * rate limiter (`postgresAuthRateLimiter`) when running against a live database.
 */
export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  maxEntries?: number;
  message?: string;
}) {
  const { windowMs, max, maxEntries = MAX_RATE_LIMIT_ENTRIES, message = 'Too many requests, please try again later' } =
    options;

  return (req: Request, res: Response, next: NextFunction): void => {
    if (process.env.NODE_ENV === 'test' && !req.headers['x-test-rate-limit']) {
      return next();
    }

    const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const key = `${req.baseUrl || req.path || '/'}:${ip}`;
    const now = Date.now();

    const record = rateLimitMap.get(key);

    if (!record || now > record.resetAt) {
      if (rateLimitMap.size >= maxEntries) {
        pruneRateLimitMap(now);
        while (rateLimitMap.size >= maxEntries) {
          const oldest = rateLimitMap.keys().next().value;
          if (oldest === undefined) break;
          rateLimitMap.delete(oldest);
        }
      }
      setBoundedRateLimit(key, { count: 1, resetAt: now + windowMs }, now);
      return next();
    }

    if (record.count >= max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      res.setHeader('Retry-After', retryAfterSeconds.toString());
      throw new RateLimitedError(message);
    }

    record.count++;
    next();
  };
}

/**
 * Shared PostgreSQL-backed rate limiter for multi-instance deployments on auth routes.
 * Falls back to the bounded process-local limiter if DB is temporarily unreachable.
 */
export function createSharedRateLimiter(options: {
  windowMs: number;
  max: number;
  message?: string;
}) {
  const { windowMs, max, message = 'Too many authentication attempts. Please try again after 15 minutes.' } = options;
  const fallback = createRateLimiter(options);

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (process.env.NODE_ENV === 'test' && !req.headers['x-test-rate-limit']) {
      return next();
    }

    const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const key = `auth:${req.baseUrl || req.path || '/'}:${ip}`;
    const now = new Date();
    const nextResetAt = new Date(now.getTime() + windowMs);

    try {
      const rows = await prisma.$queryRaw<Array<{ count: number; reset_at: Date }>>`
        INSERT INTO rate_limit_buckets (key, count, reset_at)
        VALUES (${key}, 1, ${nextResetAt})
        ON CONFLICT (key) DO UPDATE
        SET
          count = CASE
            WHEN rate_limit_buckets.reset_at <= NOW() THEN 1
            ELSE rate_limit_buckets.count + 1
          END,
          reset_at = CASE
            WHEN rate_limit_buckets.reset_at <= NOW() THEN ${nextResetAt}
            ELSE rate_limit_buckets.reset_at
          END
        RETURNING count, reset_at;
      `;

      const record = rows[0];
      if (record && record.count > max) {
        const retryAfterSeconds = Math.max(1, Math.ceil((new Date(record.reset_at).getTime() - Date.now()) / 1000));
        res.setHeader('Retry-After', retryAfterSeconds.toString());
        return next(new RateLimitedError(message));
      }

      return next();
    } catch {
      // Fallback safely to bounded in-memory limiter if DB unavailable
      return fallback(req, res, next);
    }
  };
}

/**
 * 10 requests per 15 minutes per IP for authentication routes (login and signup).
 * Uses shared PostgreSQL buckets so limits hold across multiple API instances.
 */
export const authRateLimiter = createSharedRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many authentication attempts. Please try again after 15 minutes.',
});
