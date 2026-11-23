import express, { Express, Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { getConfig } from './lib/config.js';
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(): Express {
  const app = express();

  // Trust proxy for secure cookies and accurate IPs on reverse proxies (e.g. Render)
  app.set('trust proxy', 1);

  // Security Headers
  app.use(
    helmet({
      contentSecurityPolicy: false, // Allows flexible dashboard assets
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  // CORS Configuration
  const config = getConfig();
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (e.g. mobile apps, curl, server-to-server SDK)
        if (!origin) return callback(null, true);
        const allowed = [config.APP_ORIGIN, 'http://localhost:5173', 'http://127.0.0.1:5173'];
        if (allowed.includes(origin) || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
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

  // Request ID middleware
  app.use(requestIdMiddleware);

  // Request logger
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = Date.now();
    res.on('finish', () => {
      const duration = Date.now() - start;
      // Skip logging noise for health checks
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
