import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '../../lib/db.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { parseLimitParam, parseUuidCursor } from '../../lib/pagination.js';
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

  public async getMembers(orgId: string, options?: { cursor?: string; limit?: unknown }) {
    const limit = parseLimitParam(options?.limit, 50, 100);
    const cursorId = parseUuidCursor(options?.cursor);

    const memberships = await prisma.membership.findMany({
      where: { orgId },
      include: { user: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
      ...(cursorId && { cursor: { id: cursorId }, skip: 1 }),
    });

    const hasMore = memberships.length > limit;
    const pageRows = hasMore ? memberships.slice(0, limit) : memberships;
    const nextCursor = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1]!.id : null;

    return {
      items: pageRows.map((m) => ({
        id: m.id,
        userId: m.userId,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        joinedAt: m.createdAt.toISOString(),
      })),
      nextCursor,
    };
  }

  public async listInvitations(orgId: string, options?: { cursor?: string; limit?: unknown }) {
    const limit = parseLimitParam(options?.limit, 25, 100);
    const cursorId = parseUuidCursor(options?.cursor);

    const invites = await prisma.organizationInvitation.findMany({
      where: { orgId },
      include: { inviter: { select: { name: true, email: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursorId && { cursor: { id: cursorId }, skip: 1 }),
    });

    const hasMore = invites.length > limit;
    const pageRows = hasMore ? invites.slice(0, limit) : invites;
    const nextCursor = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1]!.id : null;
    const now = Date.now();

    return {
      items: pageRows.map((inv) => {
        const status = inv.acceptedAt
          ? 'accepted'
          : inv.revokedAt
          ? 'revoked'
          : inv.expiresAt.getTime() < now
          ? 'expired'
          : 'pending';
        return {
          id: inv.id,
          email: inv.email,
          role: inv.role,
          status,
          expiresAt: inv.expiresAt.toISOString(),
          acceptedAt: inv.acceptedAt?.toISOString() || null,
          revokedAt: inv.revokedAt?.toISOString() || null,
          createdAt: inv.createdAt.toISOString(),
          invitedBy: inv.inviter,
        };
      }),
      nextCursor,
    };
  }

  public async createInvitation(
    orgId: string,
    input: { email: string; role: 'viewer' | 'editor' | 'admin' | 'owner'; expiresInHours?: number },
    actorId: string,
    actorRole: string,
    reqId?: string
  ) {
    if (input.role === 'owner' && actorRole !== 'owner') {
      throw new ForbiddenError('Only an organization owner can invite another owner');
    }

    const email = input.email.trim().toLowerCase();
    const existingMember = await prisma.membership.findFirst({
      where: { orgId, user: { email } },
      select: { id: true },
    });
    if (existingMember) {
      throw new ConflictError(`User '${email}' is already a member of this organization`, 'ALREADY_MEMBER');
    }

    const rawToken = `sy_inv_${randomBytes(24).toString('hex')}`;
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + (input.expiresInHours ?? 168) * 60 * 60 * 1000);

    const created = await prisma.$transaction(async (tx) => {
      const activeDuplicate = await tx.organizationInvitation.findFirst({
        where: {
          orgId,
          email,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      if (activeDuplicate) {
        throw new ConflictError(`An active invitation already exists for '${email}'`, 'INVITATION_EXISTS');
      }

      const inv = await tx.organizationInvitation.create({
        data: {
          orgId,
          email,
          role: input.role,
          tokenHash,
          invitedBy: actorId,
          expiresAt,
        },
      });

      await auditService.record(tx, {
        orgId,
        actorUserId: actorId,
        action: 'org.invitation.created',
        entityType: 'org_invitation',
        entityId: inv.id,
        after: { email: inv.email, role: inv.role, expiresAt: inv.expiresAt.toISOString() },
        requestId: reqId,
      });

      return inv;
    });

    return {
      id: created.id,
      email: created.email,
      role: created.role,
      expiresAt: created.expiresAt.toISOString(),
      inviteToken: rawToken,
      invitePath: `/accept-invite?token=${encodeURIComponent(rawToken)}`,
      createdAt: created.createdAt.toISOString(),
    };
  }

  public async revokeInvitation(orgId: string, invitationId: string, actorId: string, reqId?: string) {
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM org_invitations WHERE id = ${invitationId}::uuid FOR UPDATE;`;

      const inv = await tx.organizationInvitation.findFirst({
        where: { id: invitationId, orgId },
      });
      if (!inv) {
        throw new NotFoundError('Invitation not found');
      }
      if (inv.acceptedAt) {
        throw new ConflictError('Cannot revoke an invitation that has already been accepted');
      }
      if (inv.revokedAt) {
        return { id: inv.id, revokedAt: inv.revokedAt.toISOString() };
      }

      const updated = await tx.organizationInvitation.update({
        where: { id: invitationId },
        data: { revokedAt: new Date() },
      });

      await auditService.record(tx, {
        orgId,
        actorUserId: actorId,
        action: 'org.invitation.revoked',
        entityType: 'org_invitation',
        entityId: invitationId,
        before: { status: 'pending' },
        after: { status: 'revoked', email: inv.email },
        requestId: reqId,
      });

      return { id: updated.id, revokedAt: updated.revokedAt?.toISOString() };
    });
  }

  public async acceptInvitation(userId: string, rawToken: string, reqId?: string) {
    if (!rawToken || rawToken.length < 16) {
      throw new ValidationError('Invalid invitation token');
    }

    const tokenHash = createHash('sha256').update(rawToken.trim()).digest('hex');

    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM org_invitations WHERE token_hash = ${tokenHash} FOR UPDATE;`;

      const invite = await tx.organizationInvitation.findUnique({
        where: { tokenHash },
        include: { organization: true },
      });
      if (!invite) {
        throw new NotFoundError('Invitation not found');
      }
      if (invite.revokedAt) {
        throw new ConflictError('Invitation has been revoked', 'INVITATION_REVOKED');
      }
      if (invite.acceptedAt) {
        throw new ConflictError('Invitation has already been accepted', 'INVITATION_ACCEPTED');
      }
      if (invite.expiresAt < new Date()) {
        throw new ConflictError('Invitation has expired', 'INVITATION_EXPIRED');
      }

      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (user.email.toLowerCase() !== invite.email.toLowerCase()) {
        throw new ForbiddenError('Invitation email does not match your signed-in account');
      }

      const existingMembership = await tx.membership.findUnique({
        where: { userId_orgId: { userId, orgId: invite.orgId } },
      });
      if (existingMembership) {
        throw new ConflictError('You are already a member of this organization', 'ALREADY_MEMBER');
      }

      const membership = await tx.membership.create({
        data: {
          userId,
          orgId: invite.orgId,
          role: invite.role,
        },
      });

      await tx.organizationInvitation.update({
        where: { id: invite.id },
        data: { acceptedAt: new Date() },
      });

      await auditService.record(tx, {
        orgId: invite.orgId,
        actorUserId: userId,
        action: 'org.invitation.accepted',
        entityType: 'membership',
        entityId: membership.id,
        after: { email: user.email, role: invite.role },
        requestId: reqId,
      });

      return {
        organization: {
          id: invite.organization.id,
          name: invite.organization.name,
          slug: invite.organization.slug,
        },
        role: membership.role,
      };
    });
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
