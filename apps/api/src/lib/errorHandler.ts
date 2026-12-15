import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError, ConflictError } from './errors.js';
import { logger } from './logger.js';

function isZodErrorLike(err: unknown): err is { issues: Array<{ path: Array<string | number>; message: string }> } {
  return (
    err instanceof ZodError ||
    (typeof err === 'object' &&
      err !== null &&
      (err as { name?: unknown }).name === 'ZodError' &&
      Array.isArray((err as { issues?: unknown }).issues))
  );
}

function isPrismaKnownErrorLike(
  err: unknown
): err is { code: string; meta?: { target?: unknown; cause?: unknown } } {
  return (
    typeof err === 'object' &&
    err !== null &&
    typeof (err as { code?: unknown }).code === 'string' &&
    (err as { code: string }).code.startsWith('P')
  );
}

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

  if (isZodErrorLike(err)) {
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

  if (
    typeof err === 'object' &&
    err !== null &&
    ((err as { type?: unknown }).type === 'entity.too.large' ||
      (err as { name?: unknown }).name === 'PayloadTooLargeError' ||
      (err as { status?: unknown }).status === 413)
  ) {
    res.status(413).json({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the maximum allowed size',
        requestId,
      },
    });
    return;
  }

  if (isPrismaKnownErrorLike(err)) {
    if (err.code === 'P2002') {
      res.status(409).json({
        error: {
          code: 'CONFLICT',
          message: 'A resource with the same unique identifier already exists',
          requestId,
        },
      });
      return;
    }
    if (err.code === 'P2003') {
      res.status(409).json({
        error: {
          code: 'RESOURCE_IN_USE',
          message: 'Operation conflicts with dependent records',
          requestId,
        },
      });
      return;
    }
    if (err.code === 'P2023') {
      res.status(422).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid identifier format',
          requestId,
        },
      });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Requested record was not found',
          requestId,
        },
      });
      return;
    }
  }

  // SyntaxError from body-parser
  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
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
