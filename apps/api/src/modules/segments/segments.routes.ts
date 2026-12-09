import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../lib/auth-middleware.js';
import { requireRole } from '../../lib/rbac.js';
import { SegmentInputSchema, SegmentRuleSchema } from '@switchyard/eval-core';
import { segmentsService } from './segments.service.js';

export const segmentsRouter = Router({ mergeParams: true });

segmentsRouter.use(requireAuth);

segmentsRouter.get('/', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey } = req.params;
    const includeArchived = req.query.archived === 'true';
    const cursor = typeof req.query.cursor === 'string' && req.query.cursor ? req.query.cursor : undefined;
    const result = await segmentsService.listSegments(req.orgId!, projectKey!, {
      includeArchived,
      cursor,
      limit: req.query.limit,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

segmentsRouter.post('/', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey } = req.params;
    const validated = SegmentInputSchema.parse(req.body);
    const result = await segmentsService.createSegment(req.orgId!, projectKey!, validated, req.userId!, req.id);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

segmentsRouter.get('/:segmentKey', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, segmentKey } = req.params;
    const result = await segmentsService.getSegment(req.orgId!, projectKey!, segmentKey!);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

const UpdateSegmentSchema = z.object({
  expectedVersion: z.number().int().min(1),
  name: z.string().min(2).max(80).optional(),
  description: z.string().max(500).optional(),
  includedKeys: z.array(z.string().min(1)).max(1000).optional(),
  excludedKeys: z.array(z.string().min(1)).max(1000).optional(),
  rules: z.array(SegmentRuleSchema).max(25).optional(),
  archived: z.boolean().optional(),
});

segmentsRouter.patch('/:segmentKey', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, segmentKey } = req.params;
    const validated = UpdateSegmentSchema.parse(req.body);
    const result = await segmentsService.updateSegment(
      req.orgId!,
      projectKey!,
      segmentKey!,
      validated,
      req.userId!,
      req.id
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});
