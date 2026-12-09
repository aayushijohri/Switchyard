import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../lib/auth-middleware.js';
import { requireRole } from '../../lib/rbac.js';
import { parseBigIntCursor, parseLimitParam } from '../../lib/pagination.js';
import { auditService } from './audit.service.js';

export const auditRouter = Router();

const AuditFilterSchema = z.object({
  projectId: z.string().uuid('Invalid projectId UUID').optional(),
  environmentId: z.string().uuid('Invalid environmentId UUID').optional(),
  actorUserId: z.string().uuid('Invalid actorUserId UUID').optional(),
  action: z.string().min(1).max(100).optional(),
});

auditRouter.get('/', requireAuth, requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.orgId!;
    const { projectId, environmentId, actorUserId, action, cursor, limit } = req.query;

    const validatedFilters = AuditFilterSchema.parse({
      projectId: typeof projectId === 'string' && projectId !== '' ? projectId : undefined,
      environmentId: typeof environmentId === 'string' && environmentId !== '' ? environmentId : undefined,
      actorUserId: typeof actorUserId === 'string' && actorUserId !== '' ? actorUserId : undefined,
      action: typeof action === 'string' && action !== '' ? action : undefined,
    });

    const parsedCursor = parseBigIntCursor(cursor);
    const parsedLimit = parseLimitParam(limit, 20, 100);

    const result = await auditService.query(orgId, {
      ...validatedFilters,
      cursor: parsedCursor,
      limit: parsedLimit,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});
