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
  keyPrefix?: string;
  keyExtractor?: (req: Request) => string[];
  message?: string;
}) {
  const {
    windowMs,
    max,
    keyPrefix = 'rl',
    keyExtractor,
    message = 'Too many authentication attempts. Please try again after 15 minutes.',
  } = options;
  const fallback = createRateLimiter(options);

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (process.env.NODE_ENV === 'test' && !req.headers['x-test-rate-limit']) {
      return next();
    }

    // Never trust raw X-Forwarded-For unless Express `trust proxy` explicitly resolved `req.ip`
    const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const baseRoute = req.baseUrl || req.path || '/';
    const keys = keyExtractor
      ? keyExtractor(req)
      : [`${keyPrefix}:${baseRoute}:${ip}`];
    const now = new Date();
    const nextResetAt = new Date(now.getTime() + windowMs);

    try {
      for (const key of keys) {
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
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil((new Date(record.reset_at).getTime() - Date.now()) / 1000)
          );
          res.setHeader('Retry-After', retryAfterSeconds.toString());
          return next(new RateLimitedError(message));
        }
      }

      return next();
    } catch {
      // Fallback safely to bounded in-memory limiter if DB unavailable
      return fallback(req, res, next);
    }
  };
}

/**
 * Auth brute-force and CPU exhaustion guard:
 * - Keys by `(trustedIp, normalizedEmail)` (max 10 per 15m) so attackers on another IP
 *   cannot lock out a legitimate victim account via unauthenticated email-targeted DoS.
 * - Also enforces a bounded per-IP cap (max 25 per 15m) to prevent bcrypt CPU exhaustion across many emails.
 */
export const authRateLimiter = createSharedRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: 'auth',
  keyExtractor: (req) => {
    const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const routeKey = `${req.baseUrl || ''}${req.path || ''}` || '/';
    const keys = [`auth:ip:${routeKey}:${ip}`];
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (email && email.length <= 254) {
      keys.push(`auth:ip_acct:${routeKey}:${ip}:${email}`);
    }
    return keys;
  },
  message: 'Too many authentication attempts from this address. Please try again after 15 minutes.',
});

/**
 * Abuse protection for refresh, logout, and organization switching routes (60 req / 15m per IP).
 */
export const authSessionRateLimiter = createSharedRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  keyPrefix: 'auth_sess',
  message: 'Too many session requests. Please try again later.',
});

export const sdkPreAuthLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 1200,
  message: 'Too many requests from this address; slow down and retry later',
});

interface BatchedBucketState {
  syncedTotal: number;
  pendingDelta: number;
  resetAt: number;
  lastSyncedAt: number;
}

/**
 * High-throughput cross-instance SDK rate limiter keyed by authenticated `sdkKey.id`.
 * Keeps request counters in a bounded LRU map and synchronizes batched deltas to PostgreSQL
 * `rate_limit_buckets` periodically (`syncIntervalMs`) or every `syncBatchSize` calls
 * (tightening to 1 near 90% of `max`), eliminating a synchronous DB write on every SDK call
 * while converging accurately across multiple API instances.
 */
export function createBatchedSharedRateLimiter(options: {
  windowMs: number;
  max: number;
  keyPrefix: string;
  syncIntervalMs?: number;
  syncBatchSize?: number;
  message?: string;
}) {
  const {
    windowMs,
    max,
    keyPrefix,
    syncIntervalMs = 2000,
    syncBatchSize = Math.max(2, Math.floor(max / 20)),
    message = 'Too many SDK requests; slow down and retry later',
  } = options;

  const localStates = new Map<string, BatchedBucketState>();

  function getOrResetState(bucketKey: string, nowMs: number): BatchedBucketState {
    const existing = localStates.get(bucketKey);
    if (existing && existing.resetAt > nowMs) {
      return existing;
    }
    if (localStates.size >= MAX_RATE_LIMIT_ENTRIES) {
      const oldest = localStates.keys().next().value;
      if (oldest !== undefined) localStates.delete(oldest);
    }
    const fresh: BatchedBucketState = {
      syncedTotal: 0,
      pendingDelta: 0,
      resetAt: nowMs + windowMs,
      lastSyncedAt: 0,
    };
    localStates.set(bucketKey, fresh);
    return fresh;
  }

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (process.env.NODE_ENV === 'test' && !req.headers['x-test-rate-limit']) {
      return next();
    }

    const sdkKeyId = (req as any).sdkKey?.id as string | undefined;
    const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const subject = sdkKeyId ? `key:${sdkKeyId}` : `ip:${ip}`;
    const bucketKey = `${keyPrefix}:${subject}`;
    const nowMs = Date.now();
    const state = getOrResetState(bucketKey, nowMs);

    if (state.syncedTotal + state.pendingDelta >= max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((state.resetAt - nowMs) / 1000));
      res.setHeader('Retry-After', retryAfterSeconds.toString());
      return next(new RateLimitedError(message));
    }

    state.pendingDelta += 1;
    const estimatedTotal = state.syncedTotal + state.pendingDelta;
    const nearCeiling = estimatedTotal >= Math.floor(max * 0.75);
    const shouldSync =
      state.pendingDelta >= syncBatchSize ||
      nearCeiling ||
      nowMs - state.lastSyncedAt >= syncIntervalMs;

    if (!shouldSync) {
      return next();
    }

    const deltaToFlush = state.pendingDelta;
    state.pendingDelta = 0;
    state.lastSyncedAt = nowMs;
    const nextResetAt = new Date(nowMs + windowMs);

    try {
      const rows = await prisma.$queryRaw<Array<{ count: number; reset_at: Date }>>`
        INSERT INTO rate_limit_buckets (key, count, reset_at)
        VALUES (${bucketKey}, ${deltaToFlush}, ${nextResetAt})
        ON CONFLICT (key) DO UPDATE
        SET
          count = CASE
            WHEN rate_limit_buckets.reset_at <= NOW() THEN ${deltaToFlush}
            ELSE rate_limit_buckets.count + ${deltaToFlush}
          END,
          reset_at = CASE
            WHEN rate_limit_buckets.reset_at <= NOW() THEN ${nextResetAt}
            ELSE rate_limit_buckets.reset_at
          END
        RETURNING count, reset_at;
      `;

      const row = rows[0];
      if (row) {
        state.syncedTotal = Number(row.count);
        state.resetAt = new Date(row.reset_at).getTime();
        if (state.syncedTotal > max) {
          const retryAfterSeconds = Math.max(1, Math.ceil((state.resetAt - Date.now()) / 1000));
          res.setHeader('Retry-After', retryAfterSeconds.toString());
          return next(new RateLimitedError(message));
        }
      }
    } catch {
      // Degrade gracefully to local counters during transient DB hiccups
      state.syncedTotal += deltaToFlush;
    }

    return next();
  };
}

export const sdkSnapshotRateLimiter = createBatchedSharedRateLimiter({
  windowMs: 60 * 1000,
  max: 300,
  keyPrefix: 'sdk_snap',
  message: 'Too many SDK snapshot requests; slow down and retry later',
});

export const sdkEvaluateRateLimiter = createBatchedSharedRateLimiter({
  windowMs: 60 * 1000,
  max: 600,
  keyPrefix: 'sdk_eval',
  message: 'Too many SDK evaluation requests; slow down and retry later',
});

export const sdkIngestionRateLimiter = createBatchedSharedRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  keyPrefix: 'sdk_ingest',
  message: 'Too many SDK ingestion requests; slow down and retry later',
});
