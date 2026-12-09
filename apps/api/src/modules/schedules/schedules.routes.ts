import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../../lib/auth-middleware.js';
import { requireRole } from '../../lib/rbac.js';
import { parseUuidCursor } from '../../lib/pagination.js';
import { CreateScheduleSchema, schedulesService, UpdateScheduleSchema } from './schedules.service.js';

export const schedulesRouter = Router({ mergeParams: true });

schedulesRouter.use(requireAuth);

schedulesRouter.get('/', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey } = req.params;
    const { status, flagKey, envKey, cursor, limit } = req.query;
    const result = await schedulesService.listSchedules(req.orgId!, projectKey!, {
      status: typeof status === 'string' && status ? status : undefined,
      flagKey: typeof flagKey === 'string' && flagKey ? flagKey : undefined,
      envKey: typeof envKey === 'string' && envKey ? envKey : undefined,
      cursor: typeof cursor === 'string' && cursor ? cursor : undefined,
      limit,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

schedulesRouter.post('/', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey } = req.params;
    const validated = CreateScheduleSchema.parse(req.body);
    const result = await schedulesService.createSchedule(
      req.orgId!,
      projectKey!,
      validated,
      req.userId!,
      req.id
    );
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

schedulesRouter.patch('/:id', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, id } = req.params;
    parseUuidCursor(id);
    const validated = UpdateScheduleSchema.parse(req.body);
    const result = await schedulesService.updateSchedule(
      req.orgId!,
      projectKey!,
      id!,
      validated,
      req.userId!,
      req.id
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

schedulesRouter.post('/:id/cancel', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, id } = req.params;
    parseUuidCursor(id);
    const result = await schedulesService.cancelSchedule(req.orgId!, projectKey!, id!, req.userId!, req.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
