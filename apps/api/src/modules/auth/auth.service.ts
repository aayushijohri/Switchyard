import { randomUUID } from 'node:crypto';
import { prisma } from '../../lib/db.js';
import { ConflictError, UnauthenticatedError } from '../../lib/errors.js';
import {
  comparePassword,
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
}

export interface LoginInput {
  email: string;
  password: string;
}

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
    const slugBase = input.orgName
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'org';
    const slug = `${slugBase}-${randomUUID().slice(0, 6)}`;

    const refreshTokenPlain = generateRefreshTokenString();
    const refreshTokenHash = hashRefreshToken(refreshTokenPlain);
    const familyId = randomUUID();
    const refreshExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days

    // Transactional creation of user, organization, owner membership, default project & environments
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

      // Default project with development, staging, production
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
          take: 1,
        },
      },
    });

    // Timing-safe response message for invalid credentials
    if (!user) {
      throw new UnauthenticatedError('Incorrect email or password');
    }

    const passwordMatch = await comparePassword(input.password, user.passwordHash);
    if (!passwordMatch) {
      throw new UnauthenticatedError('Incorrect email or password');
    }

    const membership = user.memberships[0];
    if (!membership) {
      throw new UnauthenticatedError('User has no organization memberships');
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

  public async refresh(refreshTokenPlain: string) {
    if (!refreshTokenPlain) {
      throw new UnauthenticatedError('Missing refresh token');
    }

    const tokenHash = hashRefreshToken(refreshTokenPlain);
    const tokenRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            memberships: {
              include: { organization: true },
              take: 1,
            },
          },
        },
      },
    });

    if (!tokenRecord) {
      throw new UnauthenticatedError('Invalid refresh token');
    }

    // Reuse detection: If token was already revoked, revoke the entire family!
    if (tokenRecord.revokedAt !== null) {
      await prisma.refreshToken.updateMany({
        where: { familyId: tokenRecord.familyId },
        data: { revokedAt: new Date() },
      });
      throw new UnauthenticatedError('Reused refresh token detected. Session revoked.');
    }

    if (tokenRecord.expiresAt < new Date()) {
      throw new UnauthenticatedError('Refresh token expired');
    }

    const membership = tokenRecord.user.memberships[0];
    if (!membership) {
      throw new UnauthenticatedError('User has no active organization membership');
    }

    // Rotate token: revoke current, issue new one in same family
    const nextRefreshTokenPlain = generateRefreshTokenString();
    const nextTokenHash = hashRefreshToken(nextRefreshTokenPlain);

    await prisma.$transaction([
      prisma.refreshToken.update({
        where: { id: tokenRecord.id },
        data: { revokedAt: new Date() },
      }),
      prisma.refreshToken.create({
        data: {
          userId: tokenRecord.userId,
          tokenHash: nextTokenHash,
          familyId: tokenRecord.familyId,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      }),
    ]);

    const accessToken = signAccessToken({
      sub: tokenRecord.userId,
      org: membership.orgId,
      role: membership.role,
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
