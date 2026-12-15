import { randomUUID, createHash } from 'node:crypto';
import { prisma } from '../../lib/db.js';
import { ConflictError, UnauthenticatedError, ValidationError } from '../../lib/errors.js';
import {
  comparePassword,
  DUMMY_BCRYPT_HASH,
  generateRefreshTokenString,
  hashPassword,
  hashRefreshToken,
  signAccessToken,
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

export const REFRESH_GRACE_WINDOW_SECONDS = 10;

export class AuthService {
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
          data: { userId: user.id, tokenHash: refreshTokenHash, familyId, expiresAt: refreshExpiresAt },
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
      role: 'owner',
      accessToken,
      refreshToken: refreshTokenPlain,
    };
  }

  public async login(input: LoginInput) {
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
      // Constant-time mitigation against user email timing enumeration
      await comparePassword(input.password, DUMMY_BCRYPT_HASH);
      throw new UnauthenticatedError('Incorrect email or password');
    }

    const passwordMatch = await comparePassword(input.password, user.passwordHash);
    if (!passwordMatch) {
      throw new UnauthenticatedError('Incorrect email or password');
    }

    const membership = input.orgId
      ? user.memberships.find((m) => m.orgId === input.orgId)
      : user.memberships[0];
    if (!membership) {
      throw new UnauthenticatedError('Incorrect email or password');
    }

    const refreshTokenPlain = generateRefreshTokenString();
    const refreshTokenHash = hashRefreshToken(refreshTokenPlain);
    const familyId = randomUUID();
    const refreshExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await prisma.refreshToken.create({
      data: {
        userId: user.id,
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
      role: membership.role,
      accessToken,
      refreshToken: refreshTokenPlain,
    };
  }

  /**
   * Atomically rotates a refresh token using conditional UPDATE ... WHERE revoked_at IS NULL RETURNING *.
   * Allows a single bounded concurrent-tab grace rotation within REFRESH_GRACE_WINDOW_SECONDS (10s)
   * when `replaced_by_token_hash IS NOT NULL` and `grace_used = false`, preventing simultaneous browser
   * tabs from revoking valid sessions while detecting and revoking genuine token replay attacks.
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
        Array<{ id: string; user_id: string; family_id: string; expires_at: Date }>
      >`
        UPDATE refresh_tokens
        SET revoked_at = NOW(),
            replaced_by_token_hash = ${nextTokenHash}
        WHERE token_hash = ${tokenHash} AND revoked_at IS NULL
        RETURNING id, user_id, family_id, expires_at;
      `;

      let rotatedRow: { id: string; user_id: string; family_id: string; expires_at: Date } | null =
        consumed[0] ?? null;

      if (!rotatedRow) {
        const existing = await tx.refreshToken.findUnique({
          where: { tokenHash },
          select: { id: true, familyId: true, revokedAt: true, replacedByTokenHash: true, graceUsed: true },
        });

        if (!existing) {
          return { status: 'invalid' as const };
        }

        // Check whether family already suffered a logout or replay revocation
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
            Array<{ id: string; user_id: string; family_id: string; expires_at: Date }>
          >`
            UPDATE refresh_tokens
            SET grace_used = true
            WHERE token_hash = ${tokenHash}
              AND grace_used = false
              AND replaced_by_token_hash IS NOT NULL
              AND revoked_at >= NOW() - (${REFRESH_GRACE_WINDOW_SECONDS} * INTERVAL '1 second')
              AND expires_at > NOW()
            RETURNING id, user_id, family_id, expires_at;
          `;
          if (graceClaimed.length > 0) {
            rotatedRow = graceClaimed[0]!;
          }
        }

        if (!rotatedRow) {
          // Genuine replay after grace / 3rd replay / logged-out family: revoke entire token family!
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

      const membership = await tx.membership.findFirst({
        where: { userId: rotatedRow.user_id },
        orderBy: { createdAt: 'asc' },
      });

      if (!membership) {
        return { status: 'no_membership' as const };
      }

      await tx.refreshToken.create({
        data: {
          userId: rotatedRow.user_id,
          tokenHash: nextTokenHash,
          familyId: rotatedRow.family_id,
          expiresAt: nextExpiresAt,
        },
      });

      return {
        status: 'rotated' as const,
        userId: rotatedRow.user_id,
        orgId: membership.orgId,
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
      throw new UnauthenticatedError('User has no active organization membership');
    }

    const accessToken = signAccessToken({
      sub: outcome.userId,
      org: outcome.orgId,
      role: outcome.role,
    });

    return {
      accessToken,
      refreshToken: nextRefreshTokenPlain,
    };
  }

  public async logout(refreshTokenPlain?: string) {
    if (refreshTokenPlain) {
      const tokenHash = hashRefreshToken(refreshTokenPlain);
      await prisma.refreshToken.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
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

    return {
      user,
      organization: {
        id: membership.organization.id,
        name: membership.organization.name,
        slug: membership.organization.slug,
      },
      role: membership.role,
    };
  }
}

export const authService = new AuthService();
