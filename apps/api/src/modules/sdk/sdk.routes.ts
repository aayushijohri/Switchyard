import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import cors from 'cors';
import { apiKeysService } from '../apikeys/apikeys.service.js';
import { snapshotService } from './snapshot.service.js';
import { ForbiddenError, ValidationError } from '../../lib/errors.js';

export const sdkRouter = Router();

// Middleware to extract and verify SDK API key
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

    // ETag check
    const clientEtag = req.header('If-None-Match');
    if (clientEtag && clientEtag === entry.etag) {
      res.setHeader('ETag', entry.etag);
      res.status(304).end();
      return;
    }

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('ETag', entry.etag);
    if (isStale) {
      res.setHeader('X-Switchyard-Stale', 'true');
    }

    res.status(200).send(entry.body);
  } catch (err) {
    next(err);
  }
});

const EvaluateSchema = z.object({
  context: z.record(z.unknown()).default({}),
  flags: z.array(z.string()).max(100).optional(),
});

/**
 * POST /sdk/v1/evaluate
 * Open CORS for browser clients using client keys.
 */
sdkRouter.options('/evaluate', cors());
sdkRouter.post(
  '/evaluate',
  cors(),
  requireSdkKey,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sdkKey = (req as any).sdkKey;

      // Enforce 16KB context limit
      const contextBytes = Buffer.byteLength(JSON.stringify(req.body?.context || {}));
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
