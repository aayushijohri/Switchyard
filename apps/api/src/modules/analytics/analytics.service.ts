import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../lib/db.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';

const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAX_PAST_EVENT_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SINGLE_EVENT_COUNT = 100_000;
const MAX_BATCH_TOTAL_COUNT = 1_000_000;

export const EvaluationEventSchema = z.object({
  flagKey: z
    .string()
    .min(2)
    .max(63)
    .regex(/^[a-z0-9][a-z0-9-]{1,62}$/, 'Invalid flagKey format'),
  variantKey: z.string().min(1).max(100).default('__default__'),
  reasonKind: z.enum(['OFF', 'RULE_MATCH', 'FALLTHROUGH', 'ERROR', 'UNKNOWN']).default('FALLTHROUGH'),
  hourBucket: z.string().datetime().optional(),
  count: z.number().int().min(1).max(MAX_SINGLE_EVENT_COUNT).default(1),
});

export const IngestEventsBatchSchema = z.object({
  batchId: z
    .string()
    .min(8, 'batchId must be at least 8 characters')
    .max(128, 'batchId must be at most 128 characters')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid batchId format'),
  events: z.array(EvaluationEventSchema).min(1).max(500),
});

function truncateToHour(date: Date): Date {
  const d = new Date(date);
  d.setUTCMinutes(0, 0, 0);
  return d;
}

export class AnalyticsService {
  /**
   * Ingests a mandatory-idempotent server SDK batch (`batchId` required) into `evaluation_counts`.
   */
  public async ingestEvents(
    environmentId: string,
    events: Array<z.infer<typeof EvaluationEventSchema>>,
    batchId: string
  ): Promise<{ accepted: number; ignored: number; duplicate?: boolean }> {
    if (!batchId || typeof batchId !== 'string') {
      throw new ValidationError('batchId is required for idempotent event batch ingestion');
    }
    return await this.persistEvaluationEvents(environmentId, events, batchId);
  }

  /**
   * Trusted server-internal counter recorder used by `POST /sdk/v1/evaluate` when browser client keys evaluate remotely.
   */
  public async recordRemoteEvaluations(
    environmentId: string,
    events: Array<z.infer<typeof EvaluationEventSchema>>
  ): Promise<{ accepted: number; ignored: number }> {
    return await this.persistEvaluationEvents(environmentId, events);
  }

  private async persistEvaluationEvents(
    environmentId: string,
    events: Array<z.infer<typeof EvaluationEventSchema>>,
    batchId?: string
  ): Promise<{ accepted: number; ignored: number; duplicate?: boolean }> {
    if (events.length === 0) return { accepted: 0, ignored: 0 };

    const nowMs = Date.now();
    let totalBatchCount = 0;

    for (const evt of events) {
      totalBatchCount += evt.count;
      if (totalBatchCount > MAX_BATCH_TOTAL_COUNT) {
        throw new ValidationError(`Batch total evaluation count cannot exceed ${MAX_BATCH_TOTAL_COUNT}`);
      }
      if (evt.hourBucket) {
        const ts = new Date(evt.hourBucket).getTime();
        if (Number.isNaN(ts)) {
          throw new ValidationError('Invalid hourBucket timestamp');
        }
        if (ts > nowMs + MAX_FUTURE_CLOCK_SKEW_MS) {
          throw new ValidationError('hourBucket cannot be in the future beyond 5 minutes of clock skew');
        }
        if (ts < nowMs - MAX_PAST_EVENT_AGE_MS) {
          throw new ValidationError('hourBucket cannot be older than 30 days');
        }
      }
    }

    const uniqueKeys = Array.from(new Set(events.map((e) => e.flagKey)));
    const flags = await prisma.flag.findMany({
      where: {
        key: { in: uniqueKeys },
        configs: { some: { environmentId } },
      },
      select: { id: true, key: true, variants: true },
    });

    const flagByKey = new Map(
      flags.map((f) => {
        const variantKeys = new Set(
          Array.isArray(f.variants) ? (f.variants as Array<{ key?: unknown }>).map((v) => String(v.key)) : []
        );
        return [f.key, { id: f.id, variantKeys }];
      })
    );

    const strictValidation = Boolean(batchId);
    // Aggregate duplicate buckets within the batch first
    const aggregated = new Map<
      string,
      { flagId: string; variantKey: string; reasonKind: string; hourBucket: Date; count: number }
    >();

    let accepted = 0;
    let ignored = 0;
    const touchedFlagIds = new Set<string>();

    for (const evt of events) {
      const flagMeta = flagByKey.get(evt.flagKey);
      if (!flagMeta) {
        if (strictValidation) {
          throw new ValidationError(`Unknown flagKey '${evt.flagKey}' in analytics batch`);
        }
        ignored++;
        continue;
      }

      const allowDefaultVariant =
        evt.variantKey === '__default__' && (evt.reasonKind === 'ERROR' || evt.reasonKind === 'UNKNOWN');
      if (!allowDefaultVariant && !flagMeta.variantKeys.has(evt.variantKey)) {
        if (strictValidation) {
          throw new ValidationError(
            `Unknown variantKey '${evt.variantKey}' for flag '${evt.flagKey}' in analytics batch`
          );
        }
        ignored++;
        continue;
      }

      accepted += evt.count;
      touchedFlagIds.add(flagMeta.id);
      const bucketDate = truncateToHour(evt.hourBucket ? new Date(evt.hourBucket) : new Date(nowMs));
      const aggKey = `${flagMeta.id}|${evt.variantKey}|${evt.reasonKind}|${bucketDate.toISOString()}`;
      const existing = aggregated.get(aggKey);
      if (existing) {
        existing.count += evt.count;
      } else {
        aggregated.set(aggKey, {
          flagId: flagMeta.id,
          variantKey: evt.variantKey || '__default__',
          reasonKind: evt.reasonKind,
          hourBucket: bucketDate,
          count: evt.count,
        });
      }
    }

    if (aggregated.size === 0 && !batchId) {
      return { accepted: 0, ignored };
    }

    const txResult = await prisma.$transaction(async (tx) => {
      if (batchId) {
        const insertedBatch: Array<{ id: string }> = await tx.$queryRaw`
          INSERT INTO analytics_ingestion_batches (id, environment_id, batch_id, accepted_count, ignored_count, created_at)
          VALUES (${randomUUID()}::uuid, ${environmentId}::uuid, ${batchId}, ${accepted}, ${ignored}, NOW())
          ON CONFLICT (environment_id, batch_id) DO NOTHING
          RETURNING id;
        `;
        if (insertedBatch.length === 0) {
          return { accepted: 0, ignored: 0, duplicate: true as const };
        }
      }

      for (const row of aggregated.values()) {
        await tx.$executeRaw`
          INSERT INTO evaluation_counts (flag_id, environment_id, variant_key, reason_kind, hour_bucket, count)
          VALUES (${row.flagId}::uuid, ${environmentId}::uuid, ${row.variantKey}, ${row.reasonKind}, ${row.hourBucket}, ${BigInt(row.count)})
          ON CONFLICT (flag_id, environment_id, variant_key, reason_kind, hour_bucket)
          DO UPDATE SET count = evaluation_counts.count + EXCLUDED.count;
        `;
      }

      // Record evaluation activity strictly in the decoupled `flag_evaluation_activity` table
      // so high-frequency evaluations NEVER lock or mutate `flag_environment_configs.updated_at`.
      if (touchedFlagIds.size > 0) {
        const nowTs = new Date();
        for (const fId of touchedFlagIds) {
          await tx.$executeRaw`
            INSERT INTO flag_evaluation_activity (flag_id, environment_id, last_evaluated_at)
            VALUES (${fId}::uuid, ${environmentId}::uuid, ${nowTs})
            ON CONFLICT (flag_id, environment_id)
            DO UPDATE SET last_evaluated_at = GREATEST(flag_evaluation_activity.last_evaluated_at, EXCLUDED.last_evaluated_at);
          `;
        }
      }

      return { accepted, ignored };
    });

    return txResult;
  }

  /**
   * Queries genuine evaluation analytics using database-level GROUP BY / SUM aggregations
   * (never loads raw unbounded hourly rows into application memory).
   */
  public async getProjectAnalytics(
    orgId: string,
    projectKey: string,
    options: { envKey?: string; flagKey?: string; hours?: number }
  ) {
    const hours = options.hours ?? 24;
    if (!Number.isInteger(hours) || hours < 1 || hours > 24 * 90) {
      throw new ValidationError('hours must be between 1 and 2160');
    }

    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
      include: { environments: true },
    });

    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    let envFilterId: string | undefined;
    if (options.envKey) {
      const env = project.environments.find((e) => e.key === options.envKey);
      if (!env) throw new NotFoundError(`Environment '${options.envKey}' not found`);
      envFilterId = env.id;
    }

    let flagFilterId: string | undefined;
    if (options.flagKey) {
      const flag = await prisma.flag.findUnique({
        where: { projectId_key: { projectId: project.id, key: options.flagKey } },
      });
      if (!flag) throw new NotFoundError(`Flag '${options.flagKey}' not found`);
      flagFilterId = flag.id;
    }

    const since = new Date(Date.now() - hours * 60 * 60 * 1000);
    const envIds = envFilterId ? [envFilterId] : project.environments.map((e) => e.id);
    const envKeyById = new Map(project.environments.map((e) => [e.id, e.key]));

    const baseWhere = {
      environmentId: { in: envIds },
      ...(flagFilterId && { flagId: flagFilterId }),
      hourBucket: { gte: since },
    };

    const [activeKeyCount, timeSeriesGroups, byFlagReasonVariantGroups, byReasonGroups, byEnvGroups] =
      await Promise.all([
        prisma.apiKey.count({
          where: {
            environmentId: { in: project.environments.map((e) => e.id) },
            revokedAt: null,
          },
        }),
        prisma.evaluationCount.groupBy({
          by: ['hourBucket'],
          where: baseWhere,
          _sum: { count: true },
          orderBy: { hourBucket: 'asc' },
        }),
        prisma.evaluationCount.groupBy({
          by: ['flagId', 'variantKey', 'reasonKind'],
          where: baseWhere,
          _sum: { count: true },
        }),
        prisma.evaluationCount.groupBy({
          by: ['reasonKind'],
          where: baseWhere,
          _sum: { count: true },
        }),
        prisma.evaluationCount.groupBy({
          by: ['environmentId'],
          where: baseWhere,
          _sum: { count: true },
        }),
      ]);

    const referencedFlagIds = Array.from(new Set(byFlagReasonVariantGroups.map((g) => g.flagId)));
    const flagRecords =
      referencedFlagIds.length > 0
        ? await prisma.flag.findMany({
            where: { id: { in: referencedFlagIds } },
            select: { id: true, key: true, name: true },
          })
        : [];
    const flagById = new Map(flagRecords.map((f) => [f.id, f]));

    let totalEvaluations = 0;
    const timeSeries = timeSeriesGroups.map((g) => {
      const c = Number(g._sum.count || 0n);
      totalEvaluations += c;
      return { hourBucket: g.hourBucket.toISOString(), count: c };
    });

    const byReason: Record<string, number> = {};
    for (const r of byReasonGroups) {
      byReason[r.reasonKind] = Number(r._sum.count || 0n);
    }

    const byEnvironment: Record<string, number> = {};
    for (const e of byEnvGroups) {
      const key = envKeyById.get(e.environmentId) || e.environmentId;
      byEnvironment[key] = Number(e._sum.count || 0n);
    }

    const byFlagMap = new Map<
      string,
      { flagKey: string; name: string; total: number; variants: Record<string, number>; reasons: Record<string, number> }
    >();
    for (const g of byFlagReasonVariantGroups) {
      const flag = flagById.get(g.flagId);
      if (!flag) continue;
      const count = Number(g._sum.count || 0n);
      let agg = byFlagMap.get(flag.key);
      if (!agg) {
        agg = { flagKey: flag.key, name: flag.name, total: 0, variants: {}, reasons: {} };
        byFlagMap.set(flag.key, agg);
      }
      agg.total += count;
      agg.variants[g.variantKey] = (agg.variants[g.variantKey] || 0) + count;
      agg.reasons[g.reasonKind] = (agg.reasons[g.reasonKind] || 0) + count;
    }

    return {
      windowHours: hours,
      since: since.toISOString(),
      telemetryConfigured: activeKeyCount > 0 || totalEvaluations > 0,
      hasData: totalEvaluations > 0,
      totalEvaluations,
      timeSeries,
      byFlag: Array.from(byFlagMap.values()).sort((a, b) => b.total - a.total),
      byReason,
      byEnvironment,
      collectionNotes: {
        remoteEvaluations: 'Server records /sdk/v1/evaluate calls into evaluation_counts.',
        localEvaluations:
          'Node SDK records local in-memory evaluations when analytics.enabled=true and flushes aggregated counters to POST /sdk/v1/events using server keys with zero PII.',
      },
    };
  }
}

export const analyticsService = new AnalyticsService();
