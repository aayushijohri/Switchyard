import { createApp } from './app.js';
import { getConfig } from './lib/config.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/db.js';

const config = getConfig();
const app = createApp();

const server = app.listen(config.PORT, () => {
  logger.info(`Switchyard API control plane running on port ${config.PORT} [${config.NODE_ENV}]`);
});

// Graceful shutdown handling
const handleShutdown = async (signal: string) => {
  logger.info(`Received ${signal}. Gracefully shutting down...`);
  server.close(async () => {
    logger.info('HTTP server closed.');
    await prisma.$disconnect();
    logger.info('Database disconnected. Exiting.');
    process.exit(0);
  });
};

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));
