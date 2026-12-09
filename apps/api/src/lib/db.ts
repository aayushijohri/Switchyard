import { PrismaClient } from '@prisma/client';
import { logger } from './logger.js';

let prismaInstance: PrismaClient | null = null;

export function getPrisma(): PrismaClient {
  if (!prismaInstance) {
    const logQueries = process.env.NODE_ENV === 'development' && process.env.LOG_DB_QUERIES === 'true';
    prismaInstance = new PrismaClient({
      log: logQueries
        ? [
            { emit: 'event', level: 'query' },
            { emit: 'stdout', level: 'error' },
            { emit: 'stdout', level: 'warn' },
          ]
        : [{ emit: 'stdout', level: 'error' }],
    });

    if (logQueries) {
      // Log only target & duration; never log parameter payloads or raw SQL containing credentials
      (prismaInstance as any).$on('query', (e: any) => {
        logger.debug({ target: e.target, duration: `${e.duration}ms` }, 'Prisma Query');
      });
    }
  }

  return prismaInstance;
}

export const prisma = getPrisma();
