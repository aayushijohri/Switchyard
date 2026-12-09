import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from './db.js';
import { UnauthenticatedError } from './errors.js';
import { verifyAccessToken } from '../modules/auth/tokens.js';

/**
 * Membership freshness policy:
 * Every authenticated control-plane request verifies the caller's live membership and role
 * against PostgreSQL via the unique (user_id, org_id) index.
 * Demotions and membership removals take effect immediately across all API instances,
 * rather than trusting stale JWT claims until token expiry.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthenticatedError('Missing or malformed Authorization header');
    }

    const token = authHeader.substring(7).trim();
    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) {
        throw new UnauthenticatedError('Access token expired', 'TOKEN_EXPIRED');
      }
      throw new UnauthenticatedError('Invalid access token');
    }

    const membership = await prisma.membership.findUnique({
      where: {
        userId_orgId: {
          userId: payload.sub,
          orgId: payload.org,
        },
      },
      select: { role: true },
    });

    if (!membership) {
      throw new UnauthenticatedError('Organization membership has been revoked or removed', 'MEMBERSHIP_REVOKED');
    }

    req.userId = payload.sub;
    req.orgId = payload.org;
    req.role = membership.role;
    next();
  } catch (err) {
    next(err);
  }
}
