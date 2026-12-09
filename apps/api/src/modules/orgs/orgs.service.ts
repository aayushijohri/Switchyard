import { prisma } from '../../lib/db.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { auditService } from '../audit/audit.service.js';

export class OrgsService {
  public async getOrg(orgId: string) {
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true, name: true, slug: true, createdAt: true },
    });
    if (!org) throw new NotFoundError('Organization not found');
    return org;
  }

  public async updateOrg(orgId: string, name: string, actorId: string, reqId?: string) {
    const existing = await this.getOrg(orgId);
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({
        where: { id: orgId },
        data: { name: name.trim() },
      });

      await auditService.record(tx, {
        orgId,
        actorUserId: actorId,
        action: 'org.updated',
        entityType: 'organization',
        entityId: orgId,
        before: { name: existing.name },
        after: { name: updated.name },
        requestId: reqId,
      });

      return updated;
    });
  }

  public async getMembers(orgId: string) {
    const memberships = await prisma.membership.findMany({
      where: { orgId },
      include: { user: true },
      orderBy: { createdAt: 'asc' },
    });

    return {
      items: memberships.map((m) => ({
        id: m.id,
        userId: m.userId,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        joinedAt: m.createdAt.toISOString(),
      })),
    };
  }

  public async updateMemberRole(orgId: string, memberId: string, newRole: string, actorId: string, reqId?: string) {
    return await prisma.$transaction(async (tx) => {
      // Lock the parent organization row to serialize concurrent owner role mutations
      await tx.$executeRaw`SELECT id FROM organizations WHERE id = ${orgId}::uuid FOR UPDATE;`;

      const member = await tx.membership.findFirst({
        where: { id: memberId, orgId },
      });
      if (!member) throw new NotFoundError('Member not found');

      if (member.role === 'owner' && newRole !== 'owner') {
        const ownerCount = await tx.membership.count({
          where: { orgId, role: 'owner' },
        });
        if (ownerCount <= 1) {
          throw new ConflictError('Cannot demote the last owner of the organization');
        }
      }

      const updated = await tx.membership.update({
        where: { id: memberId },
        data: { role: newRole },
      });

      await auditService.record(tx, {
        orgId,
        actorUserId: actorId,
        action: 'org.member.role_updated',
        entityType: 'membership',
        entityId: memberId,
        before: { role: member.role },
        after: { role: newRole },
        requestId: reqId,
      });

      return updated;
    });
  }

  public async removeMember(orgId: string, memberId: string, actorId: string, reqId?: string) {
    await prisma.$transaction(async (tx) => {
      // Lock the parent organization row to serialize concurrent owner removals
      await tx.$executeRaw`SELECT id FROM organizations WHERE id = ${orgId}::uuid FOR UPDATE;`;

      const member = await tx.membership.findFirst({
        where: { id: memberId, orgId },
      });
      if (!member) throw new NotFoundError('Member not found');

      if (member.role === 'owner') {
        const ownerCount = await tx.membership.count({
          where: { orgId, role: 'owner' },
        });
        if (ownerCount <= 1) {
          throw new ConflictError('Cannot remove the last owner of the organization');
        }
      }

      await tx.membership.delete({
        where: { id: memberId },
      });

      await auditService.record(tx, {
        orgId,
        actorUserId: actorId,
        action: 'org.member.removed',
        entityType: 'membership',
        entityId: memberId,
        before: { userId: member.userId, role: member.role },
        requestId: reqId,
      });
    });
  }
}

export const orgsService = new OrgsService();
