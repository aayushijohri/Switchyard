import { createApp } from './app.js';
import { getConfig } from './lib/config.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/db.js';
import { runRetentionCleanup } from './lib/retention.js';
import { guardrailsService } from './modules/guardrails/guardrails.service.js';
import { schedulesService } from './modules/schedules/schedules.service.js';

const config = getConfig();
const app = createApp();

const server = app.listen(config.PORT, () => {
  logger.info(`Switchyard API control plane running on port ${config.PORT} [${config.NODE_ENV}]`);
});

// Background worker for scheduled flag changes & stale-telemetry guardrails
const schedulePollTimer = setInterval(() => {
  schedulesService.runDueSchedules().catch((err) => {
    logger.error({ err }, 'Scheduled flag execution worker failed');
  });
  guardrailsService.evaluateDueStaleGuardrails().catch((err) => {
    logger.error({ err }, 'Stale guardrail evaluation sweep failed');
  });
}, 15000);
schedulePollTimer.unref();

// Periodic bounded retention cleanup of expired tokens, rate-limit buckets, and aged telemetry
const housekeepingTimer = setInterval(() => {
  runRetentionCleanup().catch((err) => logger.warn({ err }, 'Retention cleanup tick failed'));
}, 15 * 60 * 1000);
housekeepingTimer.unref();

const SHUTDOWN_TIMEOUT_MS = 10000;
let isShuttingDown = false;

const handleShutdown = async (signal: string) => {
  if (isShuttingDown) return;
  isShuttingDown = true;

  clearInterval(schedulePollTimer);
  clearInterval(housekeepingTimer);
  logger.info({ signal }, 'Received shutdown signal. Starting bounded graceful shutdown...');

  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown exceeded 10s bound; forcing process exit.');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExitTimer.unref();

  try {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
      server.closeIdleConnections?.();
    });
    logger.info('HTTP server closed.');

    await Promise.race([
      prisma.$disconnect(),
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
    ]);
    logger.info('Database disconnected cleanly. Exiting.');
    clearTimeout(forceExitTimer);
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Error during graceful shutdown');
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
};

process.on('SIGTERM', () => void handleShutdown('SIGTERM'));
process.on('SIGINT', () => void handleShutdown('SIGINT'));
