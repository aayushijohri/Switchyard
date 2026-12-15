import { prisma } from './db.js';
import { logger } from './logger.js';

export interface RetentionCleanupOptions {
  now?: Date;
  batchSize?: number;
  refreshTokenGraceDays?: number;
  telemetryRetentionDays?: number;
  analyticsRetentionDays?: number;
}

export interface RetentionCleanupSummary {
  rateLimitBucketsDeleted: number;
  refreshTokensDeleted: number;
  telemetrySamplesDeleted: number;
  analyticsBatchesDeleted: number;
  evaluationCountsDeleted: number;
}

function subtractDays(from: Date, days: number): Date {
  return new Date(from.getTime() - days * 24 * 60 * 60 * 1000);
}

/**
 * Bounded batch retention cleanup for ephemeral operational tables.
 * Preserves immutable `audit_logs` and never exceeds `batchSize` deletions per table per tick.
 */
export async function runRetentionCleanup(options: RetentionCleanupOptions = {}): Promise<RetentionCleanupSummary> {
  const now = options.now ?? new Date();
  const batchSize = Math.max(10, Math.min(10000, options.batchSize ?? 1000));

  const refreshCutoff = subtractDays(now, options.refreshTokenGraceDays ?? 7);
  const telemetryCutoff = subtractDays(now, options.telemetryRetentionDays ?? 30);
  const analyticsBatchCutoff = subtractDays(now, options.telemetryRetentionDays ?? 30);
  const evaluationCountCutoff = subtractDays(now, options.analyticsRetentionDays ?? 90);

  const [rateRows, tokenRows, telemetryRows, batchRows, evalRows] = await Promise.all([
    prisma.rateLimitBucket.findMany({
      where: { resetAt: { lt: now } },
      select: { key: true },
      take: batchSize,
    }),
    prisma.refreshToken.findMany({
      where: {
        OR: [
          { expiresAt: { lt: refreshCutoff } },
          { revokedAt: { not: null, lt: refreshCutoff } },
        ],
      },
      select: { id: true },
      take: batchSize,
    }),
    prisma.telemetrySample.findMany({
      where: { windowEnd: { lt: telemetryCutoff } },
      select: { id: true },
      take: batchSize,
    }),
    prisma.analyticsIngestionBatch.findMany({
      where: { createdAt: { lt: analyticsBatchCutoff } },
      select: { id: true },
      take: batchSize,
    }),
    prisma.$executeRaw`
      DELETE FROM evaluation_counts
      WHERE ctid IN (
        SELECT ctid FROM evaluation_counts
        WHERE hour_bucket < ${evaluationCountCutoff}
        LIMIT ${batchSize}
      )
    `,
  ]);

  let rateLimitBucketsDeleted = 0;
  let refreshTokensDeleted = 0;
  let telemetrySamplesDeleted = 0;
  let analyticsBatchesDeleted = 0;

  if (rateRows.length > 0) {
    const res = await prisma.rateLimitBucket.deleteMany({
      where: { key: { in: rateRows.map((r) => r.key) } },
    });
    rateLimitBucketsDeleted = res.count;
  }

  if (tokenRows.length > 0) {
    const res = await prisma.refreshToken.deleteMany({
      where: { id: { in: tokenRows.map((r) => r.id) } },
    });
    refreshTokensDeleted = res.count;
  }

  if (telemetryRows.length > 0) {
    const res = await prisma.telemetrySample.deleteMany({
      where: { id: { in: telemetryRows.map((r) => r.id) } },
    });
    telemetrySamplesDeleted = res.count;
  }

  if (batchRows.length > 0) {
    const res = await prisma.analyticsIngestionBatch.deleteMany({
      where: { id: { in: batchRows.map((r) => r.id) } },
    });
    analyticsBatchesDeleted = res.count;
  }

  const evaluationCountsDeleted = typeof evalRows === 'number' ? evalRows : Number(evalRows || 0);

  const summary: RetentionCleanupSummary = {
    rateLimitBucketsDeleted,
    refreshTokensDeleted,
    telemetrySamplesDeleted,
    analyticsBatchesDeleted,
    evaluationCountsDeleted,
  };

  if (
    rateLimitBucketsDeleted > 0 ||
    refreshTokensDeleted > 0 ||
    telemetrySamplesDeleted > 0 ||
    analyticsBatchesDeleted > 0 ||
    evaluationCountsDeleted > 0
  ) {
    logger.info({ retention: summary }, 'Completed bounded retention cleanup tick');
  }

  return summary;
}
