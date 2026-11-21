import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../../lib/auth-middleware.js';
import { requireRole } from '../../lib/rbac.js';
import { auditService } from './audit.service.js';

export const auditRouter = Router();

auditRouter.get('/', requireAuth, requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.orgId!;
    const { projectId, environmentId, actorUserId, action, cursor, limit } = req.query;

    const result = await auditService.query(orgId, {
      projectId: typeof projectId === 'string' ? projectId : undefined,
      environmentId: typeof environmentId === 'string' ? environmentId : undefined,
      actorUserId: typeof actorUserId === 'string' ? actorUserId : undefined,
      action: typeof action === 'string' ? action : undefined,
      cursor: typeof cursor === 'string' ? cursor : undefined,
      limit: typeof limit === 'string' ? parseInt(limit, 10) : 20,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});
