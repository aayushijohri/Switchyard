import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../../lib/auth-middleware.js';
import { requireRole } from '../../lib/rbac.js';
import { parseUuidCursor } from '../../lib/pagination.js';
import {
  CreateGuardrailSchema,
  guardrailsService,
  UpdateGuardrailSchema,
} from './guardrails.service.js';

export const guardrailsRouter = Router({ mergeParams: true });

guardrailsRouter.use(requireAuth);

guardrailsRouter.get('/', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey } = req.params;
    const envKey = typeof req.query.envKey === 'string' && req.query.envKey ? req.query.envKey : undefined;
    const result = await guardrailsService.listGuardrails(req.orgId!, projectKey!, envKey);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

guardrailsRouter.post('/', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey } = req.params;
    const validated = CreateGuardrailSchema.parse(req.body);
    const result = await guardrailsService.createGuardrail(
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

guardrailsRouter.patch('/:id', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, id } = req.params;
    parseUuidCursor(id);
    const validated = UpdateGuardrailSchema.parse(req.body);
    const result = await guardrailsService.updateGuardrail(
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

guardrailsRouter.post('/:id/evaluate', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, id } = req.params;
    parseUuidCursor(id);
    const result = await guardrailsService.evaluateGuardrail(id!, { orgId: req.orgId!, projectKey: projectKey! });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

guardrailsRouter.post('/:id/rearm', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, id } = req.params;
    parseUuidCursor(id);
    const result = await guardrailsService.rearmGuardrail(req.orgId!, projectKey!, id!, req.userId!, req.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

guardrailsRouter.delete('/:id', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, id } = req.params;
    parseUuidCursor(id);
    await guardrailsService.deleteGuardrail(req.orgId!, projectKey!, id!, req.userId!, req.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
