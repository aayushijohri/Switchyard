import { Request, Response, NextFunction } from 'express';
import { ForbiddenError, UnauthenticatedError } from './errors.js';

export type Role = 'viewer' | 'editor' | 'admin' | 'owner';

const ROLE_RANK: Record<Role, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
  owner: 4,
};

export function hasAdminOrOwnerRole(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'owner';
}

export function requireRole(minRole: Role) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.role) {
      throw new UnauthenticatedError('Authentication required to verify permissions');
    }

    const userRole = req.role as Role;
    const userRank = ROLE_RANK[userRole] || 0;
    const requiredRank = ROLE_RANK[minRole] || 99;

    if (userRank < requiredRank) {
      throw new ForbiddenError(`Action requires at least '${minRole}' role (current: '${userRole}')`);
    }

    next();
  };
}
