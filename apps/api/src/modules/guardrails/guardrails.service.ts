import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/db.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { parseLimitParam, parseUuidCursor } from '../../lib/pagination.js';
import { auditService } from '../audit/audit.service.js';
import { flagsService } from '../flags/flags.service.js';
import { invalidateSnapshotCache } from '../sdk/snapshotCache.js';
import { FlagEnvironmentConfigSchema } from '@switchyard/eval-core';

const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAX_TELEMETRY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_TELEMETRY_LATE_ARRIVAL_MS = 6 * 60 * 60 * 1000; // 6-hour explicit late-arrival tolerance

export const TelemetryMetricSchema = z.enum(['error_rate', 'latency_p95_ms', 'evaluation_error_rate']);

export const HistogramBucketsSchema = z.object({
  alpha: z.number().finite().min(0.005).max(0.1).default(0.02),
  buckets: z
    .record(z.string(), z.number().int().min(1).max(10_000_000))
    .refine(
      (buckets) =>
        Object.keys(buckets).every((k) => {
          if (k === 'zero') return true;
          if (!/^-?\d+$/.test(k)) return false;
          const idx = Number(k);
          return Number.isSafeInteger(idx) && idx >= -10_000 && idx <= 10_000;
        }),
      'Histogram bucket keys must be "zero" or bounded integer bin indices [-10000, 10000]'
    ),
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

export const RollbackTargetSchema = z.object({
  enabled: z.boolean(),
  config: FlagEnvironmentConfigSchema,
});

export type RollbackTarget = z.infer<typeof RollbackTargetSchema>;

function isPlainJsonEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function getNonOffExposureWeight(config: z.infer<typeof FlagEnvironmentConfigSchema>): number | null {
  if (config.fallthrough.type === 'variant') {
    return config.fallthrough.variant === config.offVariant ? 0 : 10000;
  }
  if (config.fallthrough.type === 'rollout') {
    let weight = 0;
    for (const v of config.fallthrough.variations) {
      if (v.variant !== config.offVariant) {
        weight += v.weight;
      }
    }
    return weight;
  }
  return null;
}

/**
 * Establishes mathematically whether applying `target` over `current` is guaranteed
 * not to increase exposure. If safety cannot be established strictly, refuses rollback.
 */
export function evaluateRollbackSafety(
  current: { enabled: boolean; config: z.infer<typeof FlagEnvironmentConfigSchema> },
  target: { enabled: boolean; config: z.infer<typeof FlagEnvironmentConfigSchema> }
): { safe: true } | { safe: false; reason: string } {
  if (!current.enabled) {
    return { safe: false, reason: 'Target flag is already disabled' };
  }
  if (!target.enabled) {
    return { safe: true };
  }
  if (target.config.offVariant !== current.config.offVariant) {
    return { safe: false, reason: 'Rollback changes offVariant while remaining enabled' };
  }
  if (target.config.rules.length > current.config.rules.length) {
    return { safe: false, reason: 'Rollback introduces additional enabled targeting rules' };
  }
  for (const targetRule of target.config.rules) {
    const matchingCurrent = current.config.rules.find((r) => r.id === targetRule.id);
    if (!matchingCurrent) {
      return { safe: false, reason: `Rollback rule '${targetRule.id}' was not present in active config` };
    }
    if (!targetRule.enabled) continue;
    if (!matchingCurrent.enabled) {
      return { safe: false, reason: `Rollback re-enables disabled rule '${targetRule.id}'` };
    }
    if (!isPlainJsonEqual(targetRule.clauses, matchingCurrent.clauses) || !isPlainJsonEqual(targetRule.serve, matchingCurrent.serve)) {
      return { safe: false, reason: `Rollback alters active rule '${targetRule.id}' semantics` };
    }
  }

  const currentExposure = getNonOffExposureWeight(current.config);
  const targetExposure = getNonOffExposureWeight(target.config);
  if (currentExposure === null || targetExposure === null) {
    return { safe: false, reason: 'Unable to establish fallthrough exposure bounds' };
  }
  if (targetExposure > currentExposure) {
    return {
      safe: false,
      reason: `Rollback would increase non-off exposure from ${currentExposure / 100}% to ${targetExposure / 100}%`,
    };
  }

  if (
    current.config.fallthrough.type === 'rollout' &&
    target.config.fallthrough.type === 'rollout'
  ) {
    const currentByVariant = new Map(current.config.fallthrough.variations.map((v) => [v.variant, v.weight]));
    for (const tv of target.config.fallthrough.variations) {
      if (tv.variant === current.config.offVariant) continue;
      const cw = currentByVariant.get(tv.variant) ?? 0;
      if (tv.weight > cw) {
        return {
          safe: false,
          reason: `Rollback would increase variant '${tv.variant}' allocation from ${cw / 100}% to ${tv.weight / 100}%`,
        };
      }
    }
  }

  return { safe: true };
}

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
  rollbackTarget: RollbackTargetSchema.optional(),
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
  rollbackTarget: RollbackTargetSchema.nullable().optional(),
  enabled: z.boolean().optional(),
});

export class GuardrailsService {
  public async listGuardrails(
    orgId: string,
    projectKey: string,
    envKey?: string,
    options?: { cursor?: string; limit?: unknown }
  ) {
    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
    });
    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    const limit = parseLimitParam(options?.limit, 50, 100);
    const cursorId = parseUuidCursor(options?.cursor);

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
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursorId && { cursor: { id: cursorId }, skip: 1 }),
    });

    const hasMore = guardrails.length > limit;
    const sliced = hasMore ? guardrails.slice(0, limit) : guardrails;
    const nextCursor = hasMore && sliced.length > 0 ? sliced[sliced.length - 1]!.id : null;

    // Eliminate N+1 queries by loading candidate telemetry samples in a single batched query
    const nowMs = Date.now();
    const groupedSamples = new Map<
      string,
      Array<{
        flagId: string;
        environmentId: string;
        metricName: string;
        value: number;
        sampleSize: number;
        histogramBuckets: unknown;
        windowStart: Date;
        windowEnd: Date;
      }>
    >();

    if (sliced.length > 0) {
      const maxWindowMs = Math.max(...sliced.map((g) => g.windowMinutes * 60 * 1000));
      const earliestCutoff = new Date(nowMs - maxWindowMs - 2000);
      const futureCutoff = new Date(nowMs + MAX_FUTURE_CLOCK_SKEW_MS);

      const batchSamples = await prisma.telemetrySample.findMany({
        where: {
          flagId: { in: Array.from(new Set(sliced.map((g) => g.flagId))) },
          environmentId: { in: Array.from(new Set(sliced.map((g) => g.environmentId))) },
          metricName: { in: Array.from(new Set(sliced.map((g) => g.metricName))) },
          windowEnd: { gte: earliestCutoff, lte: futureCutoff },
        },
        orderBy: [{ windowEnd: 'desc' }, { createdAt: 'desc' }],
      });

      for (const s of batchSamples) {
        const key = `${s.flagId}:${s.environmentId}:${s.metricName}`;
        const list = groupedSamples.get(key) ?? [];
        list.push(s);
        groupedSamples.set(key, list);
      }
    }

    const items = sliced.map((g) => {
      const candidates = groupedSamples.get(`${g.flagId}:${g.environmentId}:${g.metricName}`) ?? [];
      const telemetry = this.computeMetricFromCandidates(
        g.metricName,
        g.windowMinutes,
        candidates,
        nowMs,
        g.rearmedAt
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
        rollbackTarget:
          g.action === 'rollback' && g.rollbackConfig
            ? { enabled: Boolean(g.rollbackEnabled), config: g.rollbackConfig }
            : null,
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
    });

    return { items, nextCursor };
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
      let persistedRollbackEnabled: boolean | null = null;
      let persistedRollbackConfig: unknown = null;

      if (input.action === 'rollback') {
        if (input.rollbackTarget) {
          const flagVariants = (configRow.flag.variants as any[]) || [];
          const validKeys = new Set(flagVariants.map((v) => v.key));
          await flagsService.validateConfigReferencesInTx(
            tx,
            configRow.flag.projectId,
            input.rollbackTarget.config,
            validKeys
          );
          persistedRollbackEnabled = input.rollbackTarget.enabled;
          persistedRollbackConfig = input.rollbackTarget.config;
        } else {
          // Explicit safe disabled target when no rollbackTarget override is specified;
          // never fall back to an arbitrary historical revision.
          const currentCfg = FlagEnvironmentConfigSchema.parse(configRow.config);
          persistedRollbackEnabled = false;
          persistedRollbackConfig = {
            offVariant: currentCfg.offVariant,
            rules: [],
            fallthrough: { type: 'variant', variant: currentCfg.offVariant },
          };
        }
      }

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
          rollbackEnabled: persistedRollbackEnabled,
          rollbackConfig: persistedRollbackConfig === null ? Prisma.JsonNull : (persistedRollbackConfig as any),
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
          rollbackEnabled: created.rollbackEnabled,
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
        include: { flag: true },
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

      const nextAction = input.action ?? fresh.action;
      let rollbackUpdate: Record<string, unknown> = {};
      if (nextAction === 'pause' && input.action === 'pause') {
        rollbackUpdate = { rollbackEnabled: null, rollbackConfig: Prisma.JsonNull };
      } else if (input.rollbackTarget !== undefined) {
        if (input.rollbackTarget === null) {
          rollbackUpdate = { rollbackEnabled: null, rollbackConfig: Prisma.JsonNull };
        } else {
          const flagVariants = (fresh.flag.variants as any[]) || [];
          const validKeys = new Set(flagVariants.map((v) => v.key));
          await flagsService.validateConfigReferencesInTx(
            tx,
            fresh.projectId,
            input.rollbackTarget.config,
            validKeys
          );
          rollbackUpdate = {
            rollbackEnabled: input.rollbackTarget.enabled,
            rollbackConfig: input.rollbackTarget.config,
          };
        }
      } else if (input.action === 'rollback' && !fresh.rollbackConfig) {
        const cfgRow = await tx.flagEnvironmentConfig.findUnique({
          where: { flagId_environmentId: { flagId: fresh.flagId, environmentId: fresh.environmentId } },
        });
        if (cfgRow) {
          const parsedCfg = FlagEnvironmentConfigSchema.parse(cfgRow.config);
          rollbackUpdate = {
            rollbackEnabled: false,
            rollbackConfig: {
              offVariant: parsedCfg.offVariant,
              rules: [],
              fallthrough: { type: 'variant', variant: parsedCfg.offVariant },
            },
          };
        }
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
          ...rollbackUpdate,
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
  public computeMetricFromCandidates(
    metricName: string,
    windowMinutes: number,
    candidateSamples: Array<{
      value: number;
      sampleSize: number;
      histogramBuckets: unknown;
      windowStart: Date;
      windowEnd: Date;
    }>,
    nowMs = Date.now(),
    rearmedAt?: Date | null
  ): {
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
  } {
    const windowDurationMs = windowMinutes * 60 * 1000;
    const windowCutoff = new Date(nowMs - windowDurationMs);
    const futureCutoff = new Date(nowMs + MAX_FUTURE_CLOCK_SKEW_MS);

    const rearmBoundaryActive = Boolean(rearmedAt && rearmedAt > windowCutoff);
    const effectiveCutoff = rearmBoundaryActive ? rearmedAt! : windowCutoff;
    const startToleranceCutoff = rearmBoundaryActive ? effectiveCutoff : new Date(windowCutoff.getTime() - 2000);

    const samples = candidateSamples.filter((s) => {
      if (s.windowStart < startToleranceCutoff) return false;
      if (s.windowEnd < effectiveCutoff || s.windowEnd > futureCutoff) return false;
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

  public async computeObservedWindowMetric(
    flagId: string,
    environmentId: string,
    metricName: string,
    windowMinutes: number,
    db: Prisma.TransactionClient | typeof prisma = prisma,
    rearmedAt?: Date | null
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

    // Persisted re-arm telemetry boundary: any telemetry sample whose windowStart precedes `rearmedAt`
    // belongs to the previous incident/cycle and is strictly ignored.
    const rearmBoundaryActive = Boolean(rearmedAt && rearmedAt > windowCutoff);
    const effectiveCutoff = rearmBoundaryActive ? rearmedAt! : windowCutoff;
    // Allow tiny dispatch jitter (<= 2s) when re-arm boundary is not constraining the start
    const startToleranceCutoff = rearmBoundaryActive ? effectiveCutoff : new Date(windowCutoff.getTime() - 2000);

    const candidateSamples = await db.telemetrySample.findMany({
      where: {
        flagId,
        environmentId,
        metricName,
        windowStart: { gte: startToleranceCutoff },
        windowEnd: { gte: effectiveCutoff, lte: futureCutoff },
      },
      orderBy: [{ windowEnd: 'desc' }, { createdAt: 'desc' }],
    });

    return this.computeMetricFromCandidates(metricName, windowMinutes, candidateSamples, nowMs, rearmedAt);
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
      outcome:
        | 'TRIGGERED'
        | 'ALREADY_TRIGGERED'
        | 'PAUSED_BY_USER'
        | 'NO_DATA'
        | 'INSUFFICIENT_DATA'
        | 'HEALTHY'
        | 'FLAG_ALREADY_OFF'
        | 'ROLLBACK_REFUSED';
      triggered: boolean;
      appliedVersion?: number | null;
      sampleSize: number;
      observedValue: number | null;
      reason?: string;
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
        tx,
        freshGuardrail.rearmedAt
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
        if (freshGuardrail.rollbackEnabled === null || !freshGuardrail.rollbackConfig) {
          await tx.rolloutGuardrail.update({
            where: { id: freshGuardrail.id },
            data: { lastCheckedAt: now },
          });
          await auditService.record(tx, {
            orgId: freshGuardrail.project.orgId,
            projectId: freshGuardrail.projectId,
            environmentId: freshGuardrail.environmentId,
            actorUserId: undefined,
            action: 'guardrail.rollback_refused',
            entityType: 'rollout_guardrail',
            entityId: freshGuardrail.id,
            after: {
              reason: 'No explicit persisted rollback target configured',
              observedValue: telemetry.observedValue,
              threshold: freshGuardrail.threshold,
              sampleSize: telemetry.sampleSize,
            },
          });
          resultPayload = {
            guardrailId: freshGuardrail.id,
            outcome: 'ROLLBACK_REFUSED',
            triggered: false,
            appliedVersion: null,
            sampleSize: telemetry.sampleSize,
            observedValue: telemetry.observedValue,
            reason: 'No explicit persisted rollback target configured',
          };
          return;
        }

        const currentCfg = FlagEnvironmentConfigSchema.parse(configRow.config);
        const targetCfg = FlagEnvironmentConfigSchema.parse(freshGuardrail.rollbackConfig);
        const safety = evaluateRollbackSafety(
          { enabled: configRow.enabled, config: currentCfg },
          { enabled: freshGuardrail.rollbackEnabled, config: targetCfg }
        );

        if (!safety.safe) {
          await tx.rolloutGuardrail.update({
            where: { id: freshGuardrail.id },
            data: { lastCheckedAt: now },
          });
          await auditService.record(tx, {
            orgId: freshGuardrail.project.orgId,
            projectId: freshGuardrail.projectId,
            environmentId: freshGuardrail.environmentId,
            actorUserId: undefined,
            action: 'guardrail.rollback_refused',
            entityType: 'rollout_guardrail',
            entityId: freshGuardrail.id,
            after: {
              reason: safety.reason,
              observedValue: telemetry.observedValue,
              threshold: freshGuardrail.threshold,
              sampleSize: telemetry.sampleSize,
            },
          });
          resultPayload = {
            guardrailId: freshGuardrail.id,
            outcome: 'ROLLBACK_REFUSED',
            triggered: false,
            appliedVersion: null,
            sampleSize: telemetry.sampleSize,
            observedValue: telemetry.observedValue,
            reason: safety.reason,
          };
          return;
        }

        nextEnabled = freshGuardrail.rollbackEnabled;
        nextConfig = targetCfg;
        executedAction = 'rollback';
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
        systemActor: 'rollout_guardrail',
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
    if (end.getTime() < nowMs - MAX_TELEMETRY_LATE_ARRIVAL_MS) {
      throw new ValidationError('Telemetry window is outside maximum late-arrival tolerance (6 hours)');
    }
    if (end.getTime() - start.getTime() > MAX_TELEMETRY_WINDOW_MS) {
      throw new ValidationError('Telemetry measurement window duration cannot exceed 24 hours');
    }
    if ((input.metricName === 'error_rate' || input.metricName === 'evaluation_error_rate') && input.value > 1) {
      throw new ValidationError(`${input.metricName} must be a ratio between 0 and 1`);
    }

    if (input.histogramBuckets) {
      if (!Number.isFinite(input.histogramBuckets.alpha) || input.histogramBuckets.alpha < 0.005 || input.histogramBuckets.alpha > 0.1) {
        throw new ValidationError('histogramBuckets.alpha must be a finite number between 0.005 and 0.1');
      }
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

      if (input.histogramBuckets) {
        const recentSketch = await tx.telemetrySample.findFirst({
          where: {
            environmentId,
            flagId: configRow.flagId,
            metricName: input.metricName,
            windowEnd: { gte: new Date(nowMs - MAX_TELEMETRY_LATE_ARRIVAL_MS) },
            histogramBuckets: { not: Prisma.DbNull },
          },
          orderBy: { windowEnd: 'desc' },
          select: { histogramBuckets: true },
        });
        if (recentSketch?.histogramBuckets && typeof recentSketch.histogramBuckets === 'object') {
          const existingAlpha = (recentSketch.histogramBuckets as { alpha?: unknown }).alpha;
          if (
            typeof existingAlpha === 'number' &&
            Math.abs(existingAlpha - input.histogramBuckets.alpha) > 1e-6
          ) {
            throw new ValidationError(
              `histogramBuckets.alpha (${input.histogramBuckets.alpha}) must match existing telemetry alpha (${existingAlpha})`
            );
          }
        }
      }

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
