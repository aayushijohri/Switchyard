import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../lib/auth-middleware.js';
import { requireRole } from '../../lib/rbac.js';
import { parseUuidCursor } from '../../lib/pagination.js';
import { approvalsService, CreateApprovalSchema } from './approvals.service.js';

export const approvalsRouter = Router({ mergeParams: true });

approvalsRouter.use(requireAuth);

approvalsRouter.get('/', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey } = req.params;
    const { status, flagKey, envKey, cursor, limit } = req.query;

    const result = await approvalsService.listApprovals(req.orgId!, projectKey!, {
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

approvalsRouter.post('/', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey } = req.params;
    const validated = CreateApprovalSchema.parse(req.body);
    const result = await approvalsService.createApproval(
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

const ReviewCommentSchema = z.object({
  comment: z.string().max(300).optional(),
});

approvalsRouter.post('/:id/approve', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, id } = req.params;
    parseUuidCursor(id);
    const body = ReviewCommentSchema.parse(req.body || {});
    const result = await approvalsService.approveRequest(
      req.orgId!,
      projectKey!,
      id!,
      req.userId!,
      body.comment,
      req.id
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

approvalsRouter.post('/:id/reject', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, id } = req.params;
    parseUuidCursor(id);
    const body = ReviewCommentSchema.parse(req.body || {});
    const result = await approvalsService.rejectRequest(
      req.orgId!,
      projectKey!,
      id!,
      req.userId!,
      body.comment,
      req.id
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

approvalsRouter.post('/:id/cancel', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, id } = req.params;
    parseUuidCursor(id);
    const result = await approvalsService.cancelRequest(
      req.orgId!,
      projectKey!,
      id!,
      req.userId!,
      req.role!,
      req.id
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});
