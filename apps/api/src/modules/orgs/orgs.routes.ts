import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../lib/auth-middleware.js';
import { parseUuidParam } from '../../lib/params.js';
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
    const cursor = typeof req.query.cursor === 'string' && req.query.cursor ? req.query.cursor : undefined;
    const result = await orgsService.getMembers(req.orgId!, { cursor, limit: req.query.limit });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

orgsRouter.get('/invitations', requireRole('admin'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const cursor = typeof req.query.cursor === 'string' && req.query.cursor ? req.query.cursor : undefined;
    const result = await orgsService.listInvitations(req.orgId!, { cursor, limit: req.query.limit });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

const CreateInvitationSchema = z.object({
  email: z.string().email('Valid email is required'),
  role: z.enum(['viewer', 'editor', 'admin', 'owner']).default('editor'),
  expiresInHours: z.number().int().min(1).max(720).optional().default(168),
});

orgsRouter.post('/invitations', requireRole('admin'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = CreateInvitationSchema.parse(req.body);
    const created = await orgsService.createInvitation(req.orgId!, body, req.userId!, req.role!, req.id);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

orgsRouter.post('/invitations/:id/revoke', requireRole('admin'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseUuidParam(req.params.id, 'id');
    const result = await orgsService.revokeInvitation(req.orgId!, id, req.userId!, req.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

const UpdateMemberSchema = z.object({
  role: z.enum(['viewer', 'editor', 'admin', 'owner']),
});

orgsRouter.patch('/members/:memberId', requireRole('owner'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const memberId = parseUuidParam(req.params.memberId, 'memberId');
    const { role } = UpdateMemberSchema.parse(req.body);
    const updated = await orgsService.updateMemberRole(req.orgId!, memberId, role, req.userId!, req.id);
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

orgsRouter.delete('/members/:memberId', requireRole('owner'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const memberId = parseUuidParam(req.params.memberId, 'memberId');
    await orgsService.removeMember(req.orgId!, memberId, req.userId!, req.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
