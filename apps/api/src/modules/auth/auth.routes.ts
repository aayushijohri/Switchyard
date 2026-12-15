import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authService } from './auth.service.js';
import { orgsService } from '../orgs/orgs.service.js';
import { requireAuth } from '../../lib/auth-middleware.js';
import { authRateLimiter } from '../../lib/rateLimiter.js';

import { BCRYPT_MAX_PASSWORD_BYTES } from './tokens.js';

export const authRouter = Router();

const SignupSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().email('Valid email is required'),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .refine(
      (pw) => Buffer.byteLength(pw, 'utf8') <= BCRYPT_MAX_PASSWORD_BYTES,
      `Password must be at most ${BCRYPT_MAX_PASSWORD_BYTES} bytes`
    ),
  orgName: z.string().min(2, 'Organization name must be 2-50 characters').max(50),
  inviteToken: z.string().min(16).max(256).optional(),
});

const LoginSchema = z.object({
  email: z.string().email('Valid email is required'),
  password: z
    .string()
    .min(1, 'Password is required')
    .refine(
      (pw) => Buffer.byteLength(pw, 'utf8') <= BCRYPT_MAX_PASSWORD_BYTES,
      `Password must be at most ${BCRYPT_MAX_PASSWORD_BYTES} bytes`
    ),
  orgId: z.string().uuid().optional(),
});

const isProduction = process.env.NODE_ENV === 'production';

function setRefreshCookie(res: Response, token: string): void {
  res.cookie('switchyard_refresh_token', token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict',
    path: '/api/auth',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie('switchyard_refresh_token', {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict',
    path: '/api/auth',
  });
}

authRouter.post('/signup', authRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validated = SignupSchema.parse(req.body);
    const result = await authService.signup(validated);
    setRefreshCookie(res, result.refreshToken);

    res.status(201).json({
      user: result.user,
      organization: result.organization,
      accessToken: result.accessToken,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validated = LoginSchema.parse(req.body);
    const result = await authService.login(validated);
    setRefreshCookie(res, result.refreshToken);

    res.json({
      user: result.user,
      organization: result.organization,
      role: result.role,
      accessToken: result.accessToken,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = req.cookies?.switchyard_refresh_token;
    const result = await authService.refresh(token);
    setRefreshCookie(res, result.refreshToken);

    res.json({
      accessToken: result.accessToken,
    });
  } catch (err) {
    clearRefreshCookie(res);
    next(err);
  }
});

authRouter.post('/logout', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = req.cookies?.switchyard_refresh_token;
    await authService.logout(token);
    clearRefreshCookie(res);
    res.status(204).end();
  } catch (err) {
    clearRefreshCookie(res);
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await authService.getMe(req.userId!, req.orgId!);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

const AcceptInviteSchema = z.object({
  token: z.string().min(16).max(256),
});

authRouter.post('/accept-invite', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { token } = AcceptInviteSchema.parse(req.body);
    const result = await orgsService.acceptInvitation(req.userId!, token, req.id);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});
