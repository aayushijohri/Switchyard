import { Request, Response, NextFunction } from 'express';
import { randomBytes } from 'node:crypto';

declare global {
  namespace Express {
    interface Request {
      id: string;
      userId?: string;
      orgId?: string;
      role?: string;
    }
  }
}

const VALID_REQUEST_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incomingId = req.header('X-Request-Id')?.trim();
  const reqId =
    incomingId && VALID_REQUEST_ID_REGEX.test(incomingId)
      ? incomingId
      : `req_${randomBytes(8).toString('hex')}`;
  req.id = reqId;
  res.setHeader('X-Request-Id', reqId);
  next();
}
