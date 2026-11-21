import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../lib/auth-middleware.js';
import { requireRole } from '../../lib/rbac.js';
import { orgsService } from './orgs.service.js';

export const orgsRouter = Router();

orgsRouter.use(requireAuth);

orgsRouter.get('/', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const org = await orgsService.getOrg(req.orgId!);
    res.json(org);
  } catch (err) {
    next(err);
  }
});

const UpdateOrgSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(50),
});

orgsRouter.patch('/', requireRole('owner'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name } = UpdateOrgSchema.parse(req.body);
    const updated = await orgsService.updateOrg(req.orgId!, name, req.userId!, req.id);
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

orgsRouter.get('/members', requireRole('viewer'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await orgsService.getMembers(req.orgId!);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

const UpdateMemberSchema = z.object({
  role: z.enum(['viewer', 'editor', 'owner']),
});

orgsRouter.patch('/members/:memberId', requireRole('owner'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { role } = UpdateMemberSchema.parse(req.body);
    const updated = await orgsService.updateMemberRole(req.orgId!, req.params.memberId, role, req.userId!, req.id);
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

orgsRouter.delete('/members/:memberId', requireRole('owner'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    await orgsService.removeMember(req.orgId!, req.params.memberId, req.userId!, req.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
