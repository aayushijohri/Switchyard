import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../lib/auth-middleware.js';
import { requireRole } from '../../lib/rbac.js';
import { ForbiddenError } from '../../lib/errors.js';
import { projectsService } from './projects.service.js';

export const projectsRouter = Router();

projectsRouter.use(requireAuth);

const CreateProjectSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(50),
  key: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,30}$/, 'Key must be lowercase letters, digits, and hyphens (2-31 characters)'),
});

projectsRouter.get('/', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const cursor = typeof req.query.cursor === 'string' && req.query.cursor ? req.query.cursor : undefined;
    const result = await projectsService.listProjects(req.orgId!, {
      cursor,
      limit: req.query.limit,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

projectsRouter.post('/', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validated = CreateProjectSchema.parse(req.body);
    const result = await projectsService.createProject(req.orgId!, validated, req.userId!, req.id);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

projectsRouter.get('/:projectKey', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const project = await projectsService.getProject(req.orgId!, req.params.projectKey);
    res.json(project);
  } catch (err) {
    next(err);
  }
});

projectsRouter.patch('/:projectKey', requireRole('editor'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name } = z.object({ name: z.string().min(2) }).parse(req.body);
    const updated = await projectsService.updateProject(req.orgId!, req.params.projectKey, name, req.userId!, req.id);
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Environments endpoints under /api/projects/:p/environments
projectsRouter.get(
  '/:projectKey/environments',
  requireRole('viewer'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await projectsService.listEnvironments(req.orgId!, req.params.projectKey);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

const CreateEnvironmentSchema = z.object({
  name: z.string().min(2).max(50),
  key: z.string().regex(/^[a-z0-9][a-z0-9-]{1,30}$/),
  color: z.string().default('#6B7280'),
});

projectsRouter.post(
  '/:projectKey/environments',
  requireRole('editor'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const validated = CreateEnvironmentSchema.parse(req.body);
      const result = await projectsService.createEnvironment(
        req.orgId!,
        req.params.projectKey,
        validated,
        req.userId!,
        req.id
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

projectsRouter.patch(
  '/:projectKey/environments/:envKey',
  requireRole('editor'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = z
        .object({
          name: z.string().min(2).optional(),
          color: z.string().optional(),
          requireApproval: z.boolean().optional(),
          requireSelfApprovalBlock: z.boolean().optional(),
        })
        .parse(req.body);

      if (
        (body.requireApproval !== undefined || body.requireSelfApprovalBlock !== undefined) &&
        req.role !== 'owner'
      ) {
        throw new ForbiddenError('Only organization owners can modify environment approval policies');
      }

      const result = await projectsService.updateEnvironment(
        req.orgId!,
        req.params.projectKey,
        req.params.envKey,
        body,
        req.userId!,
        req.id
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

projectsRouter.delete(
  '/:projectKey/environments/:envKey',
  requireRole('owner'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await projectsService.deleteEnvironment(
        req.orgId!,
        req.params.projectKey,
        req.params.envKey,
        req.userId!,
        req.id
      );
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  }
);
