import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../lib/auth-middleware.js';
import { requireRole } from '../../lib/rbac.js';
import { parseLimitParam, parsePositiveIntParam, parseUuidCursor } from '../../lib/pagination.js';
import { flagsService } from './flags.service.js';
import { CreateFlagSchema, FlagEnvironmentConfigSchema, FlagVariantSchema } from '@switchyard/eval-core';

export const flagsRouter = Router({ mergeParams: true });

flagsRouter.use(requireAuth);

flagsRouter.get('/', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey } = req.params;
    const { search, kind, tag, archived, cursor, limit } = req.query;

    const validatedCursor = parseUuidCursor(cursor);
    const validatedLimit = parseLimitParam(limit, 50, 100);

    const result = await flagsService.listFlags(req.orgId!, projectKey!, {
      search: typeof search === 'string' ? search : undefined,
      kind: typeof kind === 'string' ? kind : undefined,
      tag: typeof tag === 'string' ? tag : undefined,
      archived: archived === 'true',
      cursor: validatedCursor,
      limit: validatedLimit,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

flagsRouter.get('/lifecycle', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey } = req.params;
    const staleDays = req.query.staleDays !== undefined ? parseLimitParam(req.query.staleDays, 30, 365) : 30;
    const result = await flagsService.getFlagLifecycle(req.orgId!, projectKey!, staleDays);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

flagsRouter.post('/', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey } = req.params;
    const validated = CreateFlagSchema.parse(req.body);
    const result = await flagsService.createFlag(req.orgId!, projectKey!, validated, req.userId!, req.id);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

flagsRouter.get('/:flagKey', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, flagKey } = req.params;
    const result = await flagsService.getFlag(req.orgId!, projectKey!, flagKey!);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

const UpdateFlagSchema = z.object({
  name: z.string().min(2).optional(),
  description: z.string().max(500).optional(),
  tags: z.array(z.string()).optional(),
  archived: z.boolean().optional(),
  clientVisible: z.boolean().optional(),
  variants: z.array(FlagVariantSchema).optional(),
});

flagsRouter.patch('/:flagKey', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectKey, flagKey } = req.params;
    const validated = UpdateFlagSchema.parse(req.body);
    const result = await flagsService.updateFlag(
      req.orgId!,
      projectKey!,
      flagKey!,
      validated,
      req.userId!,
      req.id
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

const UpdateConfigBodySchema = z.object({
  expectedVersion: z.number().int().min(1),
  enabled: z.boolean(),
  config: FlagEnvironmentConfigSchema,
  comment: z.string().max(200).optional(),
});

flagsRouter.put(
  '/:flagKey/environments/:envKey',
  requireRole('editor'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { projectKey, flagKey, envKey } = req.params;
      const validated = UpdateConfigBodySchema.parse(req.body);
      const result = await flagsService.updateEnvironmentConfig(
        req.orgId!,
        projectKey!,
        flagKey!,
        envKey!,
        validated,
        req.userId!,
        req.id
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

const ToggleBodySchema = z.object({
  expectedVersion: z.number().int().min(1),
  enabled: z.boolean(),
  emergencyDisable: z.boolean().optional(),
  reason: z.string().trim().min(5).max(200).optional(),
  comment: z.string().max(200).optional(),
});

flagsRouter.post(
  '/:flagKey/environments/:envKey/toggle',
  requireRole('editor'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { projectKey, flagKey, envKey } = req.params;
      const validated = ToggleBodySchema.parse(req.body);
      const result = await flagsService.toggleFlag(
        req.orgId!,
        projectKey!,
        flagKey!,
        envKey!,
        validated,
        req.userId!,
        req.id
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

flagsRouter.get(
  '/:flagKey/environments/:envKey/revisions',
  requireRole('viewer'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { projectKey, flagKey, envKey } = req.params;
      const { cursor, limit } = req.query;
      const validatedCursor = parseUuidCursor(cursor);
      const validatedLimit = parseLimitParam(limit, 20, 50);

      const result = await flagsService.getRevisions(req.orgId!, projectKey!, flagKey!, envKey!, {
        cursor: validatedCursor,
        limit: validatedLimit,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

flagsRouter.get(
  '/:flagKey/environments/:envKey/revisions/:version',
  requireRole('viewer'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { projectKey, flagKey, envKey, version } = req.params;
      const parsedVersion = parsePositiveIntParam(version, 'version');

      const result = await flagsService.getRevisionByVersion(
        req.orgId!,
        projectKey!,
        flagKey!,
        envKey!,
        parsedVersion
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

const RestoreBodySchema = z.object({
  expectedVersion: z.number().int().min(1),
  fromVersion: z.number().int().min(1),
  comment: z.string().max(200).optional(),
});

flagsRouter.post(
  '/:flagKey/environments/:envKey/restore',
  requireRole('editor'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { projectKey, flagKey, envKey } = req.params;
      const validated = RestoreBodySchema.parse(req.body);
      const result = await flagsService.restoreRevision(
        req.orgId!,
        projectKey!,
        flagKey!,
        envKey!,
        validated,
        req.userId!,
        req.id
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

flagsRouter.post(
  '/:flagKey/environments/:envKey/test',
  requireRole('viewer'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { projectKey, flagKey, envKey } = req.params;
      const { context } = z.object({ context: z.record(z.string(), z.unknown()) }).parse(req.body);
      const result = await flagsService.testContext(req.orgId!, projectKey!, flagKey!, envKey!, context);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);
