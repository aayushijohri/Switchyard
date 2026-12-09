import express, { Express, Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { getAllowedOrigins, getConfig, parseTrustProxy } from './lib/config.js';
import { requestIdMiddleware } from './lib/requestId.js';
import { errorHandler } from './lib/errorHandler.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/db.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { orgsRouter } from './modules/orgs/orgs.routes.js';
import { projectsRouter } from './modules/projects/projects.routes.js';
import { flagsRouter } from './modules/flags/flags.routes.js';
import { apiKeysRouter } from './modules/apikeys/apikeys.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { sdkRouter } from './modules/sdk/sdk.routes.js';
import { segmentsRouter } from './modules/segments/segments.routes.js';
import { approvalsRouter } from './modules/approvals/approvals.routes.js';
import { schedulesRouter } from './modules/schedules/schedules.routes.js';
import { guardrailsRouter } from './modules/guardrails/guardrails.routes.js';
import { analyticsRouter } from './modules/analytics/analytics.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(): Express {
  const app = express();
  const config = getConfig();

  // Explicit proxy trust configuration matching deployment topology
  app.set('trust proxy', parseTrustProxy(config.TRUST_PROXY));

  const configuredOrigins = getAllowedOrigins(config.APP_ORIGIN);
  const connectSources = ["'self'", ...configuredOrigins];
  if (config.NODE_ENV !== 'production') {
    connectSources.push('http://localhost:*', 'http://127.0.0.1:*');
  }

  // Security Headers with practical CSP
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: connectSources,
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  // Strict CORS Configuration for control-plane APIs
  app.use(
    cors({
      origin: (origin, callback) => {
        // Non-browser requests (server SDKs, curl, supertest) have no Origin header
        if (!origin) return callback(null, true);

        if (configuredOrigins.includes(origin)) {
          return callback(null, true);
        }

        // Allow local dev origins only outside production
        if (
          config.NODE_ENV !== 'production' &&
          (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'))
        ) {
          return callback(null, true);
        }

        return callback(null, false);
      },
      credentials: true,
    })
  );

  // Cookie Parser
  app.use(cookieParser());

  // JSON Body Parser with 64KB safety limit
  app.use(express.json({ limit: '64kb' }));

  // Request ID middleware (validates or generates server-controlled ID)
  app.use(requestIdMiddleware);

  // Request logger
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = Date.now();
    res.on('finish', () => {
      const duration = Date.now() - start;
      if (req.path === '/healthz' || req.path === '/readyz') return;
      logger.info(
        {
          method: req.method,
          path: req.path,
          status: res.statusCode,
          duration: `${duration}ms`,
          requestId: req.id,
        },
        'HTTP Request'
      );
    });
    next();
  });

  // Health and Readiness Endpoints
  app.get('/healthz', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/readyz', async (_req: Request, res: Response) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ status: 'ready' });
    } catch (err) {
      logger.error({ err }, 'Readiness check failed');
      res.status(503).json({ status: 'error', error: 'Database service unavailable' });
    }
  });

  // SDK APIs (Data Plane)
  app.use('/sdk/v1', sdkRouter);

  // Dashboard Control Plane APIs
  app.use('/api/auth', authRouter);
  app.use('/api/org', orgsRouter);
  app.use('/api/projects', projectsRouter);
  app.use('/api/projects/:projectKey/flags', flagsRouter);
  app.use('/api/projects/:projectKey/segments', segmentsRouter);
  app.use('/api/projects/:projectKey/approvals', approvalsRouter);
  app.use('/api/projects/:projectKey/schedules', schedulesRouter);
  app.use('/api/projects/:projectKey/guardrails', guardrailsRouter);
  app.use('/api/projects/:projectKey/analytics', analyticsRouter);
  app.use('/api/projects/:projectKey/environments/:envKey/api-keys', apiKeysRouter);
  app.use('/api/audit', auditRouter);

  // Production SPA Static Serving
  const dashboardDist = path.resolve(__dirname, '../../../apps/dashboard/dist');
  if (fs.existsSync(dashboardDist)) {
    app.use(express.static(dashboardDist));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/sdk')) {
        return next();
      }
      res.sendFile(path.join(dashboardDist, 'index.html'));
    });
  }

  // 404 handler for unmatched API routes
  app.use((req: Request, res: Response) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: `Route ${req.method} ${req.path} not found`,
        requestId: req.id,
      },
    });
  });

  // Centralized Error Handler
  app.use(errorHandler);

  return app;
}
