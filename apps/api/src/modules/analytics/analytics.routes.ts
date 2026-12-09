import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../../lib/auth-middleware.js';
import { requireRole } from '../../lib/rbac.js';
import { parseLimitParam } from '../../lib/pagination.js';
import { analyticsService } from './analytics.service.js';

export const analyticsRouter = Router({ mergeParams: true });

analyticsRouter.use(requireAuth);

analyticsRouter.get('/', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey } = req.params;
    const { envKey, flagKey, hours } = req.query;

    const parsedHours = hours !== undefined ? parseLimitParam(hours, 24, 2160) : 24;

    const result = await analyticsService.getProjectAnalytics(req.orgId!, projectKey!, {
      envKey: typeof envKey === 'string' && envKey ? envKey : undefined,
      flagKey: typeof flagKey === 'string' && flagKey ? flagKey : undefined,
      hours: parsedHours,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});
