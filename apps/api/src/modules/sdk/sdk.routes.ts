import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import cors from 'cors';
import { apiKeysService } from '../apikeys/apikeys.service.js';
import { snapshotService } from './snapshot.service.js';
import { analyticsService, IngestEventsBatchSchema } from '../analytics/analytics.service.js';
import { guardrailsService, IngestTelemetrySchema } from '../guardrails/guardrails.service.js';
import { ForbiddenError, ValidationError } from '../../lib/errors.js';
import { createRateLimiter } from '../../lib/rateLimiter.js';

const sdkIngestionRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Too many SDK ingestion requests; slow down and retry later',
});

export const sdkRouter = Router();

async function requireSdkKey(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new ForbiddenError('Missing SDK Bearer key');
    }

    const rawKey = authHeader.substring(7).trim();
    const cachedKey = await apiKeysService.authenticateSdkKey(rawKey);

    (req as any).sdkKey = cachedKey;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * GET /sdk/v1/snapshot
 * Requires SERVER key. Supports ETag & If-None-Match -> 304 Not Modified.
 */
sdkRouter.get('/snapshot', requireSdkKey, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const sdkKey = (req as any).sdkKey;
    if (sdkKey.type !== 'server') {
      throw new ForbiddenError('Client API keys are not permitted to fetch raw snapshots');
    }

    const { entry, isStale } = await snapshotService.getSnapshot(sdkKey.environmentId);

    res.setHeader('ETag', entry.etag);
    res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
    if (isStale) {
      res.setHeader('X-Switchyard-Stale', 'true');
    }

    const clientEtag = req.header('If-None-Match');
    if (clientEtag && clientEtag === entry.etag) {
      res.status(304).end();
      return;
    }

    res.setHeader('Content-Type', 'application/json');
    res.status(200).send(entry.body);
  } catch (err) {
    next(err);
  }
});

const EvaluateSchema = z.object({
  context: z.record(z.unknown()).default({}),
  flags: z.array(z.string()).max(100).optional(),
});

const sdkBrowserCors = cors({
  origin: '*',
  credentials: false,
  methods: ['POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
});

/**
 * POST /sdk/v1/evaluate
 * Publishable browser client keys (and server keys) only.
 */
sdkRouter.options('/evaluate', sdkBrowserCors);
sdkRouter.post(
  '/evaluate',
  sdkBrowserCors,
  requireSdkKey,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sdkKey = (req as any).sdkKey;

      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        throw new ValidationError('Request body must be a JSON object');
      }

      const contextBytes = Buffer.byteLength(JSON.stringify(req.body.context ?? {}));
      if (contextBytes > 16384) {
        throw new ValidationError('Context exceeds maximum allowed size of 16KB');
      }

      const validated = EvaluateSchema.parse(req.body);
      const result = await snapshotService.evaluateContext(
        sdkKey.environmentId,
        validated.context,
        validated.flags
      );

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /sdk/v1/events
 * Requires SERVER key. Accepts privacy-preserving idempotent evaluation counter batches.
 * Browser client keys cannot directly fabricate analytics here; remote browser evaluations
 * are counted server-side inside POST /sdk/v1/evaluate.
 */
sdkRouter.post(
  '/events',
  sdkIngestionRateLimiter,
  requireSdkKey,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sdkKey = (req as any).sdkKey;
      if (sdkKey.type !== 'server') {
        throw new ForbiddenError('Event ingestion requires a server SDK key');
      }
      const validated = IngestEventsBatchSchema.parse(req.body);
      const result = await analyticsService.ingestEvents(
        sdkKey.environmentId,
        validated.events,
        validated.batchId
      );
      res.status(result.duplicate ? 200 : 202).json(result);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /sdk/v1/telemetry
 * Requires SERVER key. Ingests genuine application health signals for rollout guardrails.
 */
sdkRouter.post(
  '/telemetry',
  sdkIngestionRateLimiter,
  requireSdkKey,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sdkKey = (req as any).sdkKey;
      if (sdkKey.type !== 'server') {
        throw new ForbiddenError('Telemetry ingestion requires a server SDK key');
      }
      const validated = IngestTelemetrySchema.parse(req.body);
      const result = await guardrailsService.ingestTelemetry(sdkKey.environmentId, validated);
      res.status(202).json(result);
    } catch (err) {
      next(err);
    }
  }
);
