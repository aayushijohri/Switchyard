import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/db.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { auditService } from '../audit/audit.service.js';
import { flagsService } from '../flags/flags.service.js';
import { invalidateSnapshotCache } from '../sdk/snapshotCache.js';
import { FlagEnvironmentConfigSchema } from '@switchyard/eval-core';

const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAX_TELEMETRY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_TELEMETRY_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export const TelemetryMetricSchema = z.enum(['error_rate', 'latency_p95_ms', 'evaluation_error_rate']);

export const HistogramBucketsSchema = z.object({
  alpha: z.number().min(0.005).max(0.1).default(0.02),
  buckets: z.record(z.number().int().min(1).max(10_000_000)),
});

export type LatencySketch = z.infer<typeof HistogramBucketsSchema>;

/**
 * Encodes raw latency observations (in ms) into a mergeable logarithmic DDSketch.
 * Bin k represents [gamma^(k-1), gamma^k] where gamma = (1 + alpha) / (1 - alpha).
 */
export function buildLatencyHistogram(latenciesMs: number[], alpha = 0.02): LatencySketch {
  const gamma = (1 + alpha) / (1 - alpha);
  const logGamma = Math.log(gamma);
  const buckets: Record<string, number> = {};
  for (const raw of latenciesMs) {
    if (!Number.isFinite(raw) || raw < 0) continue;
    const key = raw < 0.001 ? 'zero' : String(Math.ceil(Math.log(raw) / logGamma));
    buckets[key] = (buckets[key] || 0) + 1;
  }
  return { alpha, buckets };
}

/**
 * Merges multiple non-overlapping DDSketch histograms and computes an exact quantile (e.g. p95)
 * across the combined distribution without ever averaging percentile values.
 */
export function computeQuantileFromSketches(sketches: LatencySketch[], quantile = 0.95): {
  value: number;
  totalSamples: number;
} {
  if (sketches.length === 0) {
    return { value: 0, totalSamples: 0 };
  }
  const alpha = sketches[0]!.alpha;
  const gamma = (1 + alpha) / (1 - alpha);
  const merged = new Map<string, number>();
  let totalSamples = 0;

  for (const sketch of sketches) {
    if (Math.abs(sketch.alpha - alpha) > 1e-6) {
      throw new ValidationError('Cannot merge DDSketch histograms with mismatched alpha parameters');
    }
    for (const [bin, count] of Object.entries(sketch.buckets)) {
      merged.set(bin, (merged.get(bin) || 0) + count);
      totalSamples += count;
    }
  }

  if (totalSamples === 0) {
    return { value: 0, totalSamples: 0 };
  }

  const targetRank = Math.ceil(quantile * totalSamples);
  const zeroCount = merged.get('zero') || 0;
  if (zeroCount >= targetRank) {
    return { value: 0, totalSamples };
  }

  const numericBins = Array.from(merged.entries())
    .filter(([k]) => k !== 'zero')
    .map(([k, count]) => ({ index: Number(k), count }))
    .filter((entry) => Number.isFinite(entry.index))
    .sort((a, b) => a.index - b.index);

  let running = zeroCount;
  for (const bin of numericBins) {
    running += bin.count;
    if (running >= targetRank) {
      const value = (2 * Math.pow(gamma, bin.index)) / (gamma + 1);
      return { value: Number(value.toFixed(4)), totalSamples };
    }
  }

  const last = numericBins[numericBins.length - 1];
  const fallback = last ? (2 * Math.pow(gamma, last.index)) / (gamma + 1) : 0;
  return { value: Number(fallback.toFixed(4)), totalSamples };
}

export const IngestTelemetrySchema = z.object({
  flagKey: z.string().min(1).max(100),
  metricName: TelemetryMetricSchema,
  value: z.number().min(0).max(1_000_000),
  sampleSize: z.number().int().min(1).max(10_000_000),
  histogramBuckets: HistogramBucketsSchema.optional(),
  idempotencyKey: z
    .string()
    .min(4)
    .max(128)
    .regex(/^[a-zA-Z0-9._:-]+$/, 'Invalid idempotencyKey format')
    .optional(),
  windowStart: z.string().datetime(),
  windowEnd: z.string().datetime(),
});

export const CreateGuardrailSchema = z.object({
  flagKey: z.string().min(1),
  envKey: z.string().min(1),
  name: z.string().min(2).max(80),
  metricName: TelemetryMetricSchema,
  operator: z.enum(['gt', 'gte']).default('gt'),
  threshold: z.number().min(0),
  minSampleSize: z.number().int().min(5).max(1_000_000).default(50),
  windowMinutes: z.number().int().min(1).max(1440).default(15),
  action: z.enum(['pause', 'rollback']).default('pause'),
  enabled: z.boolean().default(true),
});

export const UpdateGuardrailSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  metricName: TelemetryMetricSchema.optional(),
  operator: z.enum(['gt', 'gte']).optional(),
  threshold: z.number().min(0).optional(),
  minSampleSize: z.number().int().min(5).max(1_000_000).optional(),
  windowMinutes: z.number().int().min(1).max(1440).optional(),
  action: z.enum(['pause', 'rollback']).optional(),
  enabled: z.boolean().optional(),
});

export class GuardrailsService {
  public async listGuardrails(orgId: string, projectKey: string, envKey?: string) {
    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
    });
    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    const guardrails = await prisma.rolloutGuardrail.findMany({
      where: {
        projectId: project.id,
        ...(envKey && { environment: { key: envKey } }),
      },
      include: {
        flag: { select: { key: true, name: true } },
        environment: { select: { key: true, name: true } },
        creator: { select: { id: true, name: true, email: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    const items = await Promise.all(
      guardrails.map(async (g) => {
        const telemetry = await this.computeObservedWindowMetric(
          g.flagId,
          g.environmentId,
          g.metricName,
          g.windowMinutes
        );
        return {
          id: g.id,
          name: g.name,
          flagKey: g.flag.key,
          flagName: g.flag.name,
          envKey: g.environment.key,
          envName: g.environment.name,
          metricName: g.metricName,
          operator: g.operator,
          threshold: g.threshold,
          minSampleSize: g.minSampleSize,
          windowMinutes: g.windowMinutes,
          action: g.action,
          enabled: g.enabled,
          status: g.status, // lifecycle: armed | triggered | paused
          createdBy: g.creator,
          rearmedAt: g.rearmedAt?.toISOString() || null,
          lastCheckedAt: g.lastCheckedAt?.toISOString() || null,
          lastTriggeredAt: g.lastTriggeredAt?.toISOString() || null,
          lastTriggerDetails: g.lastTriggerDetails,
          telemetry,
          createdAt: g.createdAt.toISOString(),
        };
      })
    );

    return { items };
  }

  public async createGuardrail(
    orgId: string,
    projectKey: string,
    input: z.infer<typeof CreateGuardrailSchema>,
    actorId: string,
    reqId?: string
  ) {
    const configRow = await prisma.flagEnvironmentConfig.findFirst({
      where: {
        flag: { key: input.flagKey, project: { key: projectKey, orgId, archivedAt: null } },
        environment: { key: input.envKey },
      },
      include: { flag: true, environment: true },
    });

    if (!configRow) {
      throw new NotFoundError(`Flag '${input.flagKey}' in environment '${input.envKey}' not found`);
    }

    const initialStatus = input.enabled ? 'armed' : 'paused';

    return await prisma.$transaction(async (tx) => {
      const created = await tx.rolloutGuardrail.create({
        data: {
          projectId: configRow.flag.projectId,
          environmentId: configRow.environmentId,
          flagId: configRow.flagId,
          name: input.name.trim(),
          metricName: input.metricName,
          operator: input.operator,
          threshold: input.threshold,
          minSampleSize: input.minSampleSize,
          windowMinutes: input.windowMinutes,
          action: input.action,
          enabled: input.enabled,
          status: initialStatus,
          createdBy: actorId,
        },
      });

      await auditService.record(tx, {
        orgId,
        projectId: configRow.flag.projectId,
        environmentId: configRow.environmentId,
        actorUserId: actorId,
        action: 'guardrail.created',
        entityType: 'rollout_guardrail',
        entityId: created.id,
        after: {
          flagKey: input.flagKey,
          envKey: input.envKey,
          metricName: created.metricName,
          threshold: created.threshold,
          minSampleSize: created.minSampleSize,
          action: created.action,
          status: created.status,
        },
        requestId: reqId,
      });

      return created;
    });
  }

  public async updateGuardrail(
    orgId: string,
    projectKey: string,
    guardrailId: string,
    input: z.infer<typeof UpdateGuardrailSchema>,
    actorId: string,
    reqId?: string
  ) {
    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
    });
    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM rollout_guardrails WHERE id = ${guardrailId}::uuid FOR UPDATE;`;

      const fresh = await tx.rolloutGuardrail.findUnique({
        where: { id: guardrailId },
      });
      if (!fresh || fresh.projectId !== project.id) {
        throw new NotFoundError('Guardrail not found');
      }

      if (fresh.status === 'triggered' && input.enabled === true) {
        throw new ConflictError(
          'Triggered guardrails must be explicitly re-armed via the rearm action after verifying rollout health',
          'REARM_REQUIRED'
        );
      }

      // A triggered guardrail preserves status='triggered' & enabled=false on ordinary PATCH updates;
      // only explicit rearmGuardrail() may transition triggered -> armed.
      const nextStatusUpdate =
        fresh.status === 'triggered'
          ? { status: 'triggered', enabled: false }
          : input.enabled !== undefined
          ? { enabled: input.enabled, status: input.enabled ? 'armed' : 'paused' }
          : {};

      const updated = await tx.rolloutGuardrail.update({
        where: { id: guardrailId },
        data: {
          ...(input.name !== undefined && { name: input.name.trim() }),
          ...(input.metricName !== undefined && { metricName: input.metricName }),
          ...(input.operator !== undefined && { operator: input.operator }),
          ...(input.threshold !== undefined && { threshold: input.threshold }),
          ...(input.minSampleSize !== undefined && { minSampleSize: input.minSampleSize }),
          ...(input.windowMinutes !== undefined && { windowMinutes: input.windowMinutes }),
          ...(input.action !== undefined && { action: input.action }),
          ...nextStatusUpdate,
        },
      });

      await auditService.record(tx, {
        orgId,
        projectId: fresh.projectId,
        environmentId: fresh.environmentId,
        actorUserId: actorId,
        action: 'guardrail.updated',
        entityType: 'rollout_guardrail',
        entityId: guardrailId,
        before: {
          name: fresh.name,
          metricName: fresh.metricName,
          operator: fresh.operator,
          threshold: fresh.threshold,
          minSampleSize: fresh.minSampleSize,
          windowMinutes: fresh.windowMinutes,
          enabled: fresh.enabled,
          status: fresh.status,
          action: fresh.action,
        },
        after: {
          name: updated.name,
          metricName: updated.metricName,
          operator: updated.operator,
          threshold: updated.threshold,
          minSampleSize: updated.minSampleSize,
          windowMinutes: updated.windowMinutes,
          enabled: updated.enabled,
          status: updated.status,
          action: updated.action,
        },
        requestId: reqId,
      });

      return updated;
    });
  }

  /**
   * Explicit re-arming policy: once a guardrail fires (`status = 'triggered'`), automatic execution stops
   * until an engineer reviews the flag/telemetry and explicitly calls re-arm.
   */
  public async rearmGuardrail(
    orgId: string,
    projectKey: string,
    guardrailId: string,
    actorId: string,
    reqId?: string
  ) {
    const existing = await prisma.rolloutGuardrail.findFirst({
      where: {
        id: guardrailId,
        project: { key: projectKey, orgId, archivedAt: null },
      },
    });
    if (!existing) {
      throw new NotFoundError('Guardrail not found');
    }

    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM rollout_guardrails WHERE id = ${guardrailId}::uuid FOR UPDATE;`;
      const fresh = await tx.rolloutGuardrail.findUniqueOrThrow({ where: { id: guardrailId } });

      if (fresh.status === 'armed' && fresh.enabled) {
        return fresh;
      }

      const now = new Date();
      const updated = await tx.rolloutGuardrail.update({
        where: { id: guardrailId },
        data: {
          status: 'armed',
          enabled: true,
          rearmedAt: now,
          rearmedBy: actorId,
        },
      });

      await auditService.record(tx, {
        orgId,
        projectId: existing.projectId,
        environmentId: existing.environmentId,
        actorUserId: actorId,
        action: 'guardrail.rearmed',
        entityType: 'rollout_guardrail',
        entityId: guardrailId,
        before: { status: fresh.status, enabled: fresh.enabled },
        after: { status: 'armed', enabled: true, rearmedAt: now.toISOString(), createdBy: fresh.createdBy },
        requestId: reqId,
      });

      return updated;
    });
  }

  public async deleteGuardrail(
    orgId: string,
    projectKey: string,
    guardrailId: string,
    actorId: string,
    reqId?: string
  ) {
    const existing = await prisma.rolloutGuardrail.findFirst({
      where: {
        id: guardrailId,
        project: { key: projectKey, orgId, archivedAt: null },
      },
    });
    if (!existing) {
      throw new NotFoundError('Guardrail not found');
    }

    await prisma.$transaction(async (tx) => {
      await tx.rolloutGuardrail.delete({ where: { id: guardrailId } });
      await auditService.record(tx, {
        orgId,
        projectId: existing.projectId,
        environmentId: existing.environmentId,
        actorUserId: actorId,
        action: 'guardrail.deleted',
        entityType: 'rollout_guardrail',
        entityId: guardrailId,
        before: { name: existing.name, metricName: existing.metricName },
        requestId: reqId,
      });
    });
  }

  /**
   * Computes statistically defensible metric aggregates inside [now - windowMinutes, now]
   * strictly from verified non-overlapping granular `telemetry_samples` (`windowStart` & `windowEnd`
   * bounded inside the observation window).
   * - error_rate / evaluation_error_rate: exact sample-weighted Bernoulli rate across contained windows.
   * - latency_p95_ms: exact merged DDSketch quantile when histogramBuckets are provided; otherwise uses only
   *   the latest single authoritative non-overlapping window (NEVER averages raw p95 values).
   *
   * NOTE: Coarse hourly `evaluation_counts` (used by dashboard analytics) cannot establish exact
   * arbitrary rolling-window coverage or distinguish missing flushes from zero evaluations, so they
   * are intentionally separated and never used for automated guardrail rollback decisions.
   */
  public async computeObservedWindowMetric(
    flagId: string,
    environmentId: string,
    metricName: string,
    windowMinutes: number,
    db: Prisma.TransactionClient | typeof prisma = prisma
  ): Promise<{
    source: 'sdk_telemetry' | 'none';
    aggregationMethod:
      | 'ddsketch_merged'
      | 'single_window_authoritative'
      | 'latest_non_overlapping_window'
      | 'sample_weighted_rate'
      | 'none';
    observedValue: number | null;
    sampleSize: number;
    latestSampleAt: string | null;
  }> {
    const nowMs = Date.now();
    const windowDurationMs = windowMinutes * 60 * 1000;
    const windowCutoff = new Date(nowMs - windowDurationMs);
    const futureCutoff = new Date(nowMs + MAX_FUTURE_CLOCK_SKEW_MS);

    // Allow tiny dispatch jitter (<= 2s) when an exact-duration sample is ingested right before evaluation,
    // while strictly rejecting samples whose duration exceeds `windowMinutes` or start earlier than the cutoff.
    const startToleranceCutoff = new Date(windowCutoff.getTime() - 2000);

    const candidateSamples = await db.telemetrySample.findMany({
      where: {
        flagId,
        environmentId,
        metricName,
        windowStart: { gte: startToleranceCutoff },
        windowEnd: { gte: windowCutoff, lte: futureCutoff },
      },
      orderBy: [{ windowEnd: 'desc' }, { createdAt: 'desc' }],
    });

    const samples = candidateSamples.filter((s) => {
      const spanMs = s.windowEnd.getTime() - s.windowStart.getTime();
      return spanMs > 0 && spanMs <= windowDurationMs + 1000;
    });

    if (samples.length > 0) {
      if (metricName === 'latency_p95_ms') {
        const parsedSketches: LatencySketch[] = [];
        let allHaveSketches = true;

        for (const s of samples) {
          if (s.histogramBuckets && typeof s.histogramBuckets === 'object') {
            const parsed = HistogramBucketsSchema.safeParse(s.histogramBuckets);
            if (parsed.success) {
              parsedSketches.push(parsed.data);
              continue;
            }
          }
          allHaveSketches = false;
          break;
        }

        if (allHaveSketches && parsedSketches.length > 0) {
          const { value, totalSamples } = computeQuantileFromSketches(parsedSketches, 0.95);
          return {
            source: 'sdk_telemetry',
            aggregationMethod: 'ddsketch_merged',
            observedValue: value,
            sampleSize: totalSamples,
            latestSampleAt: samples[0]!.windowEnd.toISOString(),
          };
        }

        // Fallback without averaging percentiles: single authoritative latest window only
        const latest = samples[0]!;
        return {
          source: 'sdk_telemetry',
          aggregationMethod:
            samples.length === 1 ? 'single_window_authoritative' : 'latest_non_overlapping_window',
          observedValue: latest.value,
          sampleSize: latest.sampleSize,
          latestSampleAt: latest.windowEnd.toISOString(),
        };
      }

      // Bernoulli rates (error_rate / evaluation_error_rate): weighted sum of rates is exact total errors / total samples
      let totalSamples = 0;
      let totalErrors = 0;
      for (const s of samples) {
        totalSamples += s.sampleSize;
        totalErrors += s.value * s.sampleSize;
      }
      return {
        source: 'sdk_telemetry',
        aggregationMethod: 'sample_weighted_rate',
        observedValue: totalSamples > 0 ? Number((totalErrors / totalSamples).toFixed(4)) : null,
        sampleSize: totalSamples,
        latestSampleAt: samples[0]!.windowEnd.toISOString(),
      };
    }

    return {
      source: 'none',
      aggregationMethod: 'none',
      observedValue: null,
      sampleSize: 0,
      latestSampleAt: null,
    };
  }

  /**
   * Evaluates a single armed guardrail safely:
   * - Acquires `FOR UPDATE` on the guardrail row BEFORE computing the final telemetry window and policy decision,
   *   preventing TOCTOU races where threshold, windowMinutes, minSampleSize, metricName, operator, or action
   *   are concurrently updated mid-evaluation.
   * - Lock order is strictly `rollout_guardrails` -> `flag_environment_configs` to prevent deadlocks.
   * - Never runs when paused or already triggered (`status !== 'armed'`).
   * - Never fires on missing, stale, coarse hourly, or insufficient sample sizes.
   * - Atomically transitions `armed` -> `triggered` so concurrent invocations trigger at most once.
   * - Records automated actions with `actorId: null` (System Guardrail), preserving `createdBy` separately.
   */
  public async evaluateGuardrail(guardrailId: string, scope?: { orgId: string; projectKey: string }) {
    const preCheck = await prisma.rolloutGuardrail.findFirst({
      where: {
        id: guardrailId,
        ...(scope && { project: { key: scope.projectKey, orgId: scope.orgId, archivedAt: null } }),
      },
      select: { id: true },
    });
    if (!preCheck) throw new NotFoundError('Guardrail not found');

    let invalidatedEnv: string | null = null;
    let resultPayload: {
      guardrailId: string;
      outcome: 'TRIGGERED' | 'ALREADY_TRIGGERED' | 'PAUSED_BY_USER' | 'NO_DATA' | 'INSUFFICIENT_DATA' | 'HEALTHY' | 'FLAG_ALREADY_OFF';
      triggered: boolean;
      appliedVersion?: number | null;
      sampleSize: number;
      observedValue: number | null;
    } | null = null;

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM rollout_guardrails WHERE id = ${guardrailId}::uuid FOR UPDATE;`;

      const freshGuardrail = await tx.rolloutGuardrail.findFirst({
        where: {
          id: guardrailId,
          ...(scope && { project: { key: scope.projectKey, orgId: scope.orgId, archivedAt: null } }),
        },
        include: {
          project: true,
        },
      });
      if (!freshGuardrail) {
        throw new NotFoundError('Guardrail not found');
      }

      if (freshGuardrail.status === 'triggered') {
        resultPayload = {
          guardrailId: freshGuardrail.id,
          outcome: 'ALREADY_TRIGGERED',
          triggered: false,
          sampleSize: 0,
          observedValue: null,
        };
        return;
      }

      if (!freshGuardrail.enabled || freshGuardrail.status === 'paused') {
        resultPayload = {
          guardrailId: freshGuardrail.id,
          outcome: 'PAUSED_BY_USER',
          triggered: false,
          sampleSize: 0,
          observedValue: null,
        };
        return;
      }

      const now = new Date();
      const telemetry = await this.computeObservedWindowMetric(
        freshGuardrail.flagId,
        freshGuardrail.environmentId,
        freshGuardrail.metricName,
        freshGuardrail.windowMinutes,
        tx
      );

      if (telemetry.sampleSize === 0 || telemetry.observedValue === null) {
        await tx.rolloutGuardrail.update({
          where: { id: freshGuardrail.id },
          data: { lastCheckedAt: now },
        });
        resultPayload = {
          guardrailId: freshGuardrail.id,
          outcome: 'NO_DATA',
          triggered: false,
          sampleSize: 0,
          observedValue: null,
        };
        return;
      }

      if (telemetry.sampleSize < freshGuardrail.minSampleSize) {
        await tx.rolloutGuardrail.update({
          where: { id: freshGuardrail.id },
          data: { lastCheckedAt: now },
        });
        resultPayload = {
          guardrailId: freshGuardrail.id,
          outcome: 'INSUFFICIENT_DATA',
          triggered: false,
          sampleSize: telemetry.sampleSize,
          observedValue: telemetry.observedValue,
        };
        return;
      }

      const breached =
        freshGuardrail.operator === 'gte'
          ? telemetry.observedValue >= freshGuardrail.threshold
          : telemetry.observedValue > freshGuardrail.threshold;

      if (!breached) {
        await tx.rolloutGuardrail.update({
          where: { id: freshGuardrail.id },
          data: { lastCheckedAt: now },
        });
        resultPayload = {
          guardrailId: freshGuardrail.id,
          outcome: 'HEALTHY',
          triggered: false,
          sampleSize: telemetry.sampleSize,
          observedValue: telemetry.observedValue,
        };
        return;
      }

      const configRow = await tx.flagEnvironmentConfig.findUnique({
        where: {
          flagId_environmentId: {
            flagId: freshGuardrail.flagId,
            environmentId: freshGuardrail.environmentId,
          },
        },
      });

      if (!configRow || !configRow.enabled) {
        await tx.rolloutGuardrail.update({
          where: { id: freshGuardrail.id },
          data: { lastCheckedAt: now },
        });
        resultPayload = {
          guardrailId: freshGuardrail.id,
          outcome: 'FLAG_ALREADY_OFF',
          triggered: false,
          appliedVersion: null,
          sampleSize: telemetry.sampleSize,
          observedValue: telemetry.observedValue,
        };
        return;
      }

      let nextEnabled = false;
      let nextConfig = configRow.config as any;
      let executedAction: 'pause' | 'rollback' = 'pause';

      if (freshGuardrail.action === 'rollback') {
        const previousRev = await tx.flagConfigRevision.findFirst({
          where: {
            flagEnvConfigId: configRow.id,
            version: { lt: configRow.version },
          },
          orderBy: { version: 'desc' },
        });
        if (previousRev) {
          const snap = previousRev.snapshot as Record<string, unknown>;
          nextEnabled = typeof snap.enabled === 'boolean' ? snap.enabled : false;
          nextConfig = FlagEnvironmentConfigSchema.parse({
            offVariant: snap.offVariant,
            fallthrough: snap.fallthrough,
            rules: snap.rules ?? [],
          });
          executedAction = 'rollback';
        }
      }

      const systemMetadata = {
        systemActor: 'rollout_guardrail',
        guardrailId: freshGuardrail.id,
        guardrailName: freshGuardrail.name,
        configuredBy: freshGuardrail.createdBy,
      };

      const updatedConfig = await flagsService.commitConfigInTx({
        tx,
        orgId: freshGuardrail.project.orgId,
        projectId: freshGuardrail.projectId,
        flagId: freshGuardrail.flagId,
        environmentId: freshGuardrail.environmentId,
        configId: configRow.id,
        expectedVersion: configRow.version,
        enabled: nextEnabled,
        config: nextConfig,
        actorId: null,
        comment: `[System Guardrail] '${freshGuardrail.name}' triggered (${executedAction}): ${freshGuardrail.metricName}=${telemetry.observedValue} ${freshGuardrail.operator} ${freshGuardrail.threshold} across ${telemetry.sampleSize} samples`,
        auditAction: executedAction === 'rollback' ? 'flag.guardrail.rolled_back' : 'flag.guardrail.paused',
        auditMetadata: systemMetadata,
      });

      invalidatedEnv = freshGuardrail.environmentId;

      const triggerDetails = {
        executedAction,
        metricName: freshGuardrail.metricName,
        operator: freshGuardrail.operator,
        windowMinutes: freshGuardrail.windowMinutes,
        minSampleSize: freshGuardrail.minSampleSize,
        observedValue: telemetry.observedValue,
        aggregationMethod: telemetry.aggregationMethod,
        threshold: freshGuardrail.threshold,
        sampleSize: telemetry.sampleSize,
        source: telemetry.source,
        appliedVersion: updatedConfig.version,
        systemActor: 'rollout_guardrail',
        configuredBy: freshGuardrail.createdBy,
      };

      // Atomic transition armed -> triggered & disable until explicit re-arm
      const claimed = await tx.rolloutGuardrail.updateMany({
        where: { id: freshGuardrail.id, status: 'armed', enabled: true },
        data: {
          status: 'triggered',
          enabled: false,
          lastCheckedAt: now,
          lastTriggeredAt: now,
          lastTriggerDetails: triggerDetails as any,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictError('Guardrail state changed concurrently');
      }

      await auditService.record(tx, {
        orgId: freshGuardrail.project.orgId,
        projectId: freshGuardrail.projectId,
        environmentId: freshGuardrail.environmentId,
        actorUserId: undefined,
        action: 'guardrail.triggered',
        entityType: 'rollout_guardrail',
        entityId: freshGuardrail.id,
        before: { status: 'armed', enabled: true },
        after: { status: 'triggered', enabled: false, ...triggerDetails },
        comment: `Triggered by system guardrail '${freshGuardrail.name}' (configured by user ${freshGuardrail.createdBy})`,
      });

      resultPayload = {
        guardrailId: freshGuardrail.id,
        outcome: 'TRIGGERED',
        triggered: true,
        appliedVersion: updatedConfig.version,
        sampleSize: telemetry.sampleSize,
        observedValue: telemetry.observedValue,
      };
    });

    if (invalidatedEnv) {
      invalidateSnapshotCache(invalidatedEnv);
    }

    return resultPayload!;
  }

  public async ingestTelemetry(environmentId: string, input: z.infer<typeof IngestTelemetrySchema>) {
    const start = new Date(input.windowStart);
    const end = new Date(input.windowEnd);
    const nowMs = Date.now();

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new ValidationError('Invalid windowStart or windowEnd timestamp');
    }
    if (end <= start) {
      throw new ValidationError('windowEnd must be strictly after windowStart');
    }
    if (end.getTime() > nowMs + MAX_FUTURE_CLOCK_SKEW_MS) {
      throw new ValidationError('windowEnd cannot be in the future beyond 5 minutes of clock skew');
    }
    if (end.getTime() < nowMs - MAX_TELEMETRY_AGE_MS) {
      throw new ValidationError('Telemetry window is older than maximum retention (30 days)');
    }
    if (end.getTime() - start.getTime() > MAX_TELEMETRY_WINDOW_MS) {
      throw new ValidationError('Telemetry measurement window duration cannot exceed 24 hours');
    }
    if ((input.metricName === 'error_rate' || input.metricName === 'evaluation_error_rate') && input.value > 1) {
      throw new ValidationError(`${input.metricName} must be a ratio between 0 and 1`);
    }

    if (input.histogramBuckets) {
      const sum = Object.values(input.histogramBuckets.buckets).reduce((acc, c) => acc + c, 0);
      if (sum !== input.sampleSize) {
        throw new ValidationError(
          `histogramBuckets total sample count (${sum}) must equal sampleSize (${input.sampleSize})`
        );
      }
    }

    const configRow = await prisma.flagEnvironmentConfig.findFirst({
      where: {
        environmentId,
        flag: { key: input.flagKey, archivedAt: null },
      },
      include: { flag: true },
    });

    if (!configRow) {
      throw new NotFoundError(`Flag '${input.flagKey}' not found in this environment`);
    }

    const txResult = await prisma.$transaction(async (tx) => {
      // Serialize concurrent telemetry ingestions for the same flag+env to prevent overlapping races
      await tx.$executeRaw`SELECT id FROM flag_environment_configs WHERE id = ${configRow.id}::uuid FOR UPDATE;`;

      if (input.idempotencyKey) {
        const existingIdem = await tx.telemetrySample.findFirst({
          where: {
            environmentId,
            flagId: configRow.flagId,
            metricName: input.metricName,
            idempotencyKey: input.idempotencyKey,
          },
        });
        if (existingIdem) {
          return { duplicate: true as const, sample: existingIdem };
        }
      }

      const overlapping = await tx.telemetrySample.findFirst({
        where: {
          environmentId,
          flagId: configRow.flagId,
          metricName: input.metricName,
          windowStart: { lt: end },
          windowEnd: { gt: start },
        },
        select: { id: true, windowStart: true, windowEnd: true },
      });

      if (overlapping) {
        throw new ConflictError(
          `Telemetry window [${start.toISOString()}, ${end.toISOString()}] overlaps existing window [${overlapping.windowStart.toISOString()}, ${overlapping.windowEnd.toISOString()}]`,
          'OVERLAPPING_TELEMETRY_WINDOW'
        );
      }

      const sample = await tx.telemetrySample.create({
        data: {
          environmentId,
          flagId: configRow.flagId,
          metricName: input.metricName,
          value: input.value,
          sampleSize: input.sampleSize,
          histogramBuckets: input.histogramBuckets ? (input.histogramBuckets as any) : undefined,
          idempotencyKey: input.idempotencyKey,
          windowStart: start,
          windowEnd: end,
          source: 'sdk',
        },
      });

      return { duplicate: false as const, sample };
    });

    if (txResult.duplicate) {
      return {
        sampleId: txResult.sample.id,
        duplicate: true,
        guardrailsEvaluated: [],
      };
    }

    const guardrails = await prisma.rolloutGuardrail.findMany({
      where: {
        flagId: configRow.flagId,
        environmentId,
        metricName: input.metricName,
        enabled: true,
        status: 'armed',
      },
    });

    const evaluations = [];
    for (const g of guardrails) {
      evaluations.push(await this.evaluateGuardrail(g.id));
    }

    return {
      sampleId: txResult.sample.id,
      duplicate: false,
      guardrailsEvaluated: evaluations,
    };
  }
}

export const guardrailsService = new GuardrailsService();
