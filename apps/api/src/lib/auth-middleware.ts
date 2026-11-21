import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { UnauthenticatedError } from './errors.js';
import { verifyAccessToken } from '../modules/auth/tokens.js';

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new UnauthenticatedError('Missing or malformed Authorization header');
  }

  const token = authHeader.substring(7).trim();
  try {
    const payload = verifyAccessToken(token);
    req.userId = payload.sub;
    req.orgId = payload.org;
    req.role = payload.role;
    next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      throw new UnauthenticatedError('Access token expired', 'TOKEN_EXPIRED');
    }
    throw new UnauthenticatedError('Invalid access token');
  }
}
