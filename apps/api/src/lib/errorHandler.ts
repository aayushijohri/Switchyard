import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError, ConflictError } from './errors.js';
import { logger } from './logger.js';

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = req.id || 'req_unknown';

  if (err instanceof ConflictError) {
    res.status(409).json({
      error: {
        code: err.code,
        message: err.message,
        currentVersion: err.currentVersion,
        current: err.current,
        requestId,
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));

    res.status(422).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request body or parameters',
        details,
        requestId,
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
        requestId,
      },
    });
    return;
  }

  // SyntaxError from body-parser
  if (err instanceof SyntaxError && 'status' in err && (err as any).status === 400) {
    res.status(400).json({
      error: {
        code: 'BAD_REQUEST',
        message: 'Malformed JSON payload',
        requestId,
      },
    });
    return;
  }

  logger.error({ err, requestId, url: req.originalUrl, method: req.method }, 'Unhandled Exception');

  res.status(500).json({
    error: {
      code: 'INTERNAL',
      message: 'An unexpected internal error occurred',
      requestId,
    },
  });
}
