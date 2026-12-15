import { randomUUID, createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/db.js';
import { ConflictError, ForbiddenError, UnauthenticatedError, ValidationError } from '../../lib/errors.js';
import {
  comparePassword,
  generateRefreshTokenString,
  getDummyBcryptHash,
  hashPassword,
  hashRefreshToken,
  signAccessToken,
  signOrgSelectionToken,
  verifyOrgSelectionToken,
} from './tokens.js';

export interface SignupInput {
  name: string;
  email: string;
  password: string;
  orgName: string;
  inviteToken?: string;
}

export interface LoginInput {
  email: string;
  password: string;
  orgId?: string;
}

export interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  role: string;
}

export type LoginResult =
  | {
      requiresOrgSelection: true;
      selectionToken: string;
      user: { id: string; name: string; email: string };
      organizations: OrgSummary[];
    }
  | {
      requiresOrgSelection: false;
      user: { id: string; name: string; email: string };
      organization: { id: string; name: string; slug: string };
      organizations: OrgSummary[];
      role: string;
      accessToken: string;
      refreshToken: string;
    };

export const REFRESH_GRACE_WINDOW_SECONDS = 10;

export class AuthService {
  private async listUserOrgs(
    db: Prisma.TransactionClient | typeof prisma,
    userId: string
  ): Promise<OrgSummary[]> {
    const memberships = await db.membership.findMany({
      where: { userId },
      include: { organization: true },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((m) => ({
      id: m.organization.id,
      name: m.organization.name,
      slug: m.organization.slug,
      role: m.role,
    }));
  }

  public async signup(input: SignupInput) {
    const email = input.email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({
      where: { email },
    });

    if (existing) {
      throw new ConflictError('An account with this email already exists', 'EMAIL_TAKEN');
    }

    const passwordHash = await hashPassword(input.password);

    if (input.inviteToken) {
      const tokenHash = createHash('sha256').update(input.inviteToken).digest('hex');
      const refreshTokenPlain = generateRefreshTokenString();
      const refreshTokenHash = hashRefreshToken(refreshTokenPlain);
      const familyId = randomUUID();
      const refreshExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      const inviteOutcome = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM org_invitations WHERE token_hash = ${tokenHash} FOR UPDATE;`;
        const invite = await tx.organizationInvitation.findUnique({
          where: { tokenHash },
          include: { organization: true },
        });
        if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt < new Date()) {
          throw new ValidationError('Invitation is invalid, revoked, or expired');
        }
        if (invite.email.toLowerCase() !== email) {
          throw new ValidationError('Invitation email does not match signup email');
        }

        const user = await tx.user.create({
          data: { name: input.name.trim(), email, passwordHash },
        });
        await tx.membership.create({
          data: { userId: user.id, orgId: invite.orgId, role: invite.role },
        });
        await tx.organizationInvitation.update({
          where: { id: invite.id },
          data: { acceptedAt: new Date() },
        });
        await tx.refreshToken.create({
          data: {
            userId: user.id,
            orgId: invite.orgId,
            tokenHash: refreshTokenHash,
            familyId,
            expiresAt: refreshExpiresAt,
          },
        });
        return { user, organization: invite.organization, role: invite.role };
      });

      const accessToken = signAccessToken({
        sub: inviteOutcome.user.id,
        org: inviteOutcome.organization.id,
        role: inviteOutcome.role,
      });
      return {
        user: { id: inviteOutcome.user.id, name: inviteOutcome.user.name, email: inviteOutcome.user.email },
        organization: {
          id: inviteOutcome.organization.id,
          name: inviteOutcome.organization.name,
          slug: inviteOutcome.organization.slug,
        },
        organizations: [
          {
            id: inviteOutcome.organization.id,
            name: inviteOutcome.organization.name,
            slug: inviteOutcome.organization.slug,
            role: inviteOutcome.role,
          },
        ],
        role: inviteOutcome.role,
        accessToken,
        refreshToken: refreshTokenPlain,
      };
    }

    const slugBase =
      input.orgName
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'org';
    const slug = `${slugBase}-${randomUUID().slice(0, 6)}`;

    const refreshTokenPlain = generateRefreshTokenString();
    const refreshTokenHash = hashRefreshToken(refreshTokenPlain);
    const familyId = randomUUID();
    const refreshExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: input.name.trim(),
          email,
          passwordHash,
        },
      });

      const organization = await tx.organization.create({
        data: {
          name: input.orgName.trim(),
          slug,
        },
      });

      await tx.membership.create({
        data: {
          userId: user.id,
          orgId: organization.id,
          role: 'owner',
        },
      });

      const project = await tx.project.create({
        data: {
          orgId: organization.id,
          key: 'my-first-project',
          name: 'My First Project',
        },
      });

      await tx.environment.createMany({
        data: [
          { projectId: project.id, key: 'development', name: 'Development', color: '#6B7280' },
          { projectId: project.id, key: 'staging', name: 'Staging', color: '#F5A524' },
          { projectId: project.id, key: 'production', name: 'Production', color: '#F2555A' },
        ],
      });

      await tx.refreshToken.create({
        data: {
          userId: user.id,
          orgId: organization.id,
          tokenHash: refreshTokenHash,
          familyId,
          expiresAt: refreshExpiresAt,
        },
      });

      return { user, organization };
    });

    const accessToken = signAccessToken({
      sub: result.user.id,
      org: result.organization.id,
      role: 'owner',
    });

    return {
      user: {
        id: result.user.id,
        name: result.user.name,
        email: result.user.email,
      },
      organization: {
        id: result.organization.id,
        name: result.organization.name,
        slug: result.organization.slug,
      },
      organizations: [
        {
          id: result.organization.id,
          name: result.organization.name,
          slug: result.organization.slug,
          role: 'owner',
        },
      ],
      role: 'owner',
      accessToken,
      refreshToken: refreshTokenPlain,
    };
  }

  public async login(input: LoginInput): Promise<LoginResult> {
    const email = input.email.trim().toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        memberships: {
          include: { organization: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user) {
      // Constant-cost mitigation matching configured BCRYPT_COST to defeat user-enumeration timing
      await comparePassword(input.password, getDummyBcryptHash());
      throw new UnauthenticatedError('Incorrect email or password');
    }

    const passwordMatch = await comparePassword(input.password, user.passwordHash);
    if (!passwordMatch) {
      throw new UnauthenticatedError('Incorrect email or password');
    }

    if (user.memberships.length === 0) {
      throw new UnauthenticatedError('User has no active organization memberships');
    }

    const organizations: OrgSummary[] = user.memberships.map((m) => ({
      id: m.organization.id,
      name: m.organization.name,
      slug: m.organization.slug,
      role: m.role,
    }));

    // Multi-org users without an explicit `orgId` must select an organization rather than silently
    // binding to their oldest membership.
    if (!input.orgId && user.memberships.length > 1) {
      return {
        requiresOrgSelection: true,
        selectionToken: signOrgSelectionToken(user.id),
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
        },
        organizations,
      };
    }

    const membership = input.orgId
      ? user.memberships.find((m) => m.orgId === input.orgId)
      : user.memberships[0];

    if (!membership) {
      throw new ForbiddenError('User does not belong to the requested organization');
    }

    return await this.issueSessionForMembership(user, membership, organizations);
  }

  public async completeOrgLogin(selectionToken: string, orgId: string) {
    let userId: string;
    try {
      userId = verifyOrgSelectionToken(selectionToken).userId;
    } catch {
      throw new UnauthenticatedError('Invalid or expired organization selection token');
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          include: { organization: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!user) {
      throw new UnauthenticatedError('User not found');
    }

    const membership = user.memberships.find((m) => m.orgId === orgId);
    if (!membership) {
      throw new ForbiddenError('User does not belong to the requested organization');
    }

    const organizations: OrgSummary[] = user.memberships.map((m) => ({
      id: m.organization.id,
      name: m.organization.name,
      slug: m.organization.slug,
      role: m.role,
    }));

    return await this.issueSessionForMembership(user, membership, organizations);
  }

  public async switchOrg(userId: string, targetOrgId: string, currentRefreshTokenPlain?: string) {
    const refreshTokenPlain = generateRefreshTokenString();
    const refreshTokenHash = hashRefreshToken(refreshTokenPlain);
    const familyId = randomUUID();
    const refreshExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const switched = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true },
      });
      if (!user) {
        throw new UnauthenticatedError('User not found');
      }

      const membership = await tx.membership.findUnique({
        where: { userId_orgId: { userId, orgId: targetOrgId } },
        include: { organization: true },
      });
      if (!membership) {
        throw new ForbiddenError('You are not a member of the selected organization');
      }

      if (currentRefreshTokenPlain) {
        const currentHash = hashRefreshToken(currentRefreshTokenPlain);
        const existing = await tx.refreshToken.findUnique({
          where: { tokenHash: currentHash },
          select: { familyId: true, userId: true },
        });
        if (existing && existing.userId === userId) {
          await tx.refreshToken.updateMany({
            where: { familyId: existing.familyId, revokedAt: null },
            data: { revokedAt: new Date(), replacedByTokenHash: null },
          });
        }
      }

      await tx.refreshToken.create({
        data: {
          userId,
          orgId: membership.orgId,
          tokenHash: refreshTokenHash,
          familyId,
          expiresAt: refreshExpiresAt,
        },
      });

      const organizations = await this.listUserOrgs(tx, userId);

      return { user, membership, organizations };
    });

    const accessToken = signAccessToken({
      sub: switched.user.id,
      org: switched.membership.orgId,
      role: switched.membership.role,
    });

    return {
      user: switched.user,
      organization: {
        id: switched.membership.organization.id,
        name: switched.membership.organization.name,
        slug: switched.membership.organization.slug,
      },
      organizations: switched.organizations,
      role: switched.membership.role,
      accessToken,
      refreshToken: refreshTokenPlain,
    };
  }

  private async issueSessionForMembership(
    user: { id: string; name: string; email: string },
    membership: { orgId: string; role: string; organization: { id: string; name: string; slug: string } },
    organizations: OrgSummary[]
  ): Promise<Extract<LoginResult, { requiresOrgSelection: false }>> {
    const refreshTokenPlain = generateRefreshTokenString();
    const refreshTokenHash = hashRefreshToken(refreshTokenPlain);
    const familyId = randomUUID();
    const refreshExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        orgId: membership.orgId,
        tokenHash: refreshTokenHash,
        familyId,
        expiresAt: refreshExpiresAt,
      },
    });

    const accessToken = signAccessToken({
      sub: user.id,
      org: membership.orgId,
      role: membership.role,
    });

    return {
      requiresOrgSelection: false,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
      organization: {
        id: membership.organization.id,
        name: membership.organization.name,
        slug: membership.organization.slug,
      },
      organizations,
      role: membership.role,
      accessToken,
      refreshToken: refreshTokenPlain,
    };
  }

  /**
   * Atomically rotates a refresh token using conditional `UPDATE ... WHERE revoked_at IS NULL RETURNING *`.
   * Preserves and re-validates the refresh token's bound `orgId` on every rotation.
   */
  public async refresh(refreshTokenPlain: string) {
    if (!refreshTokenPlain) {
      throw new UnauthenticatedError('Missing refresh token');
    }

    const tokenHash = hashRefreshToken(refreshTokenPlain);
    const nextRefreshTokenPlain = generateRefreshTokenString();
    const nextTokenHash = hashRefreshToken(nextRefreshTokenPlain);
    const nextExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const outcome = await prisma.$transaction(async (tx) => {
      const consumed = await tx.$queryRaw<
        Array<{ id: string; user_id: string; org_id: string; family_id: string; expires_at: Date }>
      >`
        UPDATE refresh_tokens
        SET revoked_at = NOW(),
            replaced_by_token_hash = ${nextTokenHash}
        WHERE token_hash = ${tokenHash} AND revoked_at IS NULL
        RETURNING id, user_id, org_id, family_id, expires_at;
      `;

      let rotatedRow: { id: string; user_id: string; org_id: string; family_id: string; expires_at: Date } | null =
        consumed[0] ?? null;

      if (!rotatedRow) {
        const existing = await tx.refreshToken.findUnique({
          where: { tokenHash },
          select: { id: true, familyId: true, revokedAt: true, replacedByTokenHash: true, graceUsed: true },
        });

        if (!existing) {
          return { status: 'invalid' as const };
        }

        const familyCompromised = await tx.refreshToken.findFirst({
          where: {
            familyId: existing.familyId,
            revokedAt: { not: null },
            replacedByTokenHash: null,
          },
          select: { id: true },
        });

        if (!familyCompromised) {
          const graceClaimed = await tx.$queryRaw<
            Array<{ id: string; user_id: string; org_id: string; family_id: string; expires_at: Date }>
          >`
            UPDATE refresh_tokens
            SET grace_used = true
            WHERE token_hash = ${tokenHash}
              AND grace_used = false
              AND replaced_by_token_hash IS NOT NULL
              AND revoked_at >= NOW() - (${REFRESH_GRACE_WINDOW_SECONDS} * INTERVAL '1 second')
              AND expires_at > NOW()
            RETURNING id, user_id, org_id, family_id, expires_at;
          `;
          if (graceClaimed.length > 0) {
            rotatedRow = graceClaimed[0]!;
          }
        }

        if (!rotatedRow) {
          await tx.refreshToken.updateMany({
            where: { familyId: existing.familyId },
            data: { revokedAt: new Date(), replacedByTokenHash: null },
          });
          return { status: 'reused' as const };
        }
      }

      if (rotatedRow.expires_at < new Date()) {
        return { status: 'expired' as const };
      }

      const membership = await tx.membership.findUnique({
        where: {
          userId_orgId: {
            userId: rotatedRow.user_id,
            orgId: rotatedRow.org_id,
          },
        },
        include: { organization: true },
      });

      if (!membership) {
        await tx.refreshToken.updateMany({
          where: { familyId: rotatedRow.family_id },
          data: { revokedAt: new Date(), replacedByTokenHash: null },
        });
        return { status: 'no_membership' as const };
      }

      await tx.refreshToken.create({
        data: {
          userId: rotatedRow.user_id,
          orgId: rotatedRow.org_id,
          tokenHash: nextTokenHash,
          familyId: rotatedRow.family_id,
          expiresAt: nextExpiresAt,
        },
      });

      const organizations = await this.listUserOrgs(tx, rotatedRow.user_id);

      return {
        status: 'rotated' as const,
        userId: rotatedRow.user_id,
        orgId: membership.orgId,
        organization: {
          id: membership.organization.id,
          name: membership.organization.name,
          slug: membership.organization.slug,
        },
        organizations,
        role: membership.role,
      };
    });

    if (outcome.status === 'invalid') {
      throw new UnauthenticatedError('Invalid refresh token');
    }
    if (outcome.status === 'reused') {
      throw new UnauthenticatedError('Reused refresh token detected. Session revoked.');
    }
    if (outcome.status === 'expired') {
      throw new UnauthenticatedError('Refresh token expired');
    }
    if (outcome.status === 'no_membership') {
      throw new UnauthenticatedError('Organization membership has been revoked');
    }

    const accessToken = signAccessToken({
      sub: outcome.userId,
      org: outcome.orgId,
      role: outcome.role,
    });

    return {
      accessToken,
      refreshToken: nextRefreshTokenPlain,
      organization: outcome.organization,
      organizations: outcome.organizations,
      role: outcome.role,
    };
  }

  public async logout(refreshTokenPlain?: string) {
    if (refreshTokenPlain) {
      const tokenHash = hashRefreshToken(refreshTokenPlain);
      const existing = await prisma.refreshToken.findUnique({
        where: { tokenHash },
        select: { familyId: true },
      });
      if (existing) {
        await prisma.refreshToken.updateMany({
          where: { familyId: existing.familyId, revokedAt: null },
          data: { revokedAt: new Date(), replacedByTokenHash: null },
        });
      }
    }
  }

  public async getMe(userId: string, orgId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true },
    });

    if (!user) {
      throw new UnauthenticatedError('User not found');
    }

    const membership = await prisma.membership.findUnique({
      where: { userId_orgId: { userId, orgId } },
      include: { organization: true },
    });

    if (!membership) {
      throw new UnauthenticatedError('Membership not found');
    }

    const organizations = await this.listUserOrgs(prisma, userId);

    return {
      user,
      organization: {
        id: membership.organization.id,
        name: membership.organization.name,
        slug: membership.organization.slug,
      },
      organizations,
      role: membership.role,
    };
  }
}

export const authService = new AuthService();
