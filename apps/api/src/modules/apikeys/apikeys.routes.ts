import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../lib/auth-middleware.js';
import { parseUuidParam } from '../../lib/params.js';
import { requireRole } from '../../lib/rbac.js';
import { apiKeysService } from './apikeys.service.js';

export const apiKeysRouter = Router({ mergeParams: true });

apiKeysRouter.use(requireAuth);

apiKeysRouter.get('/', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, envKey } = req.params;
    const cursor = typeof req.query.cursor === 'string' && req.query.cursor ? req.query.cursor : undefined;
    const result = await apiKeysService.listKeys(req.orgId!, projectKey!, envKey!, {
      cursor,
      limit: req.query.limit,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

const CreateKeySchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(50),
  type: z.enum(['server', 'client']),
});

apiKeysRouter.post('/', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, envKey } = req.params;
    const validated = CreateKeySchema.parse(req.body);
    const result = await apiKeysService.createKey(
      req.orgId!,
      projectKey!,
      envKey!,
      validated,
      req.userId!,
      req.id
    );
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

apiKeysRouter.post('/:id/revoke', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, envKey } = req.params;
    const id = parseUuidParam(req.params.id, 'id');
    const result = await apiKeysService.revokeKey(
      req.orgId!,
      projectKey!,
      envKey!,
      id,
      req.userId!,
      req.id
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});
