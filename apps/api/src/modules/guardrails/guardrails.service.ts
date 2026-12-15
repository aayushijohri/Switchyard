import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/db.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { parseLimitParam, parseUuidCursor } from '../../lib/pagination.js';
import { auditService } from '../audit/audit.service.js';
import { flagsService } from '../flags/flags.service.js';
import { invalidateSnapshotCache } from '../sdk/snapshotCache.js';
import { FlagEnvironmentConfigSchema } from '@switchyard/eval-core';
import {
  buildLatencyHistogram,
  computeQuantileFromSketches,
  computeTelemetryMetricFromCandidates,
  HistogramBucketsSchema,
  LatencySketch,
  MAX_FUTURE_CLOCK_SKEW_MS,
  MAX_TELEMETRY_LATE_ARRIVAL_MS,
  MAX_TELEMETRY_WINDOW_MS,
  TelemetryCandidateSample,
  TelemetryMetricSchema,
  TelemetryWindowMetricResult,
} from './ddsketch.js';
import {
  CreateGuardrailSchema,
  evaluateRollbackSafety,
  IngestTelemetrySchema,
  RollbackTarget,
  RollbackTargetSchema,
  UpdateGuardrailSchema,
} from './safety.js';

export {
  buildLatencyHistogram,
  computeQuantileFromSketches,
  CreateGuardrailSchema,
  evaluateRollbackSafety,
  HistogramBucketsSchema,
  IngestTelemetrySchema,
  RollbackTargetSchema,
  TelemetryMetricSchema,
  UpdateGuardrailSchema,
};
export type { LatencySketch, RollbackTarget, TelemetryCandidateSample, TelemetryWindowMetricResult };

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
        reporterId: string;
        variantKey: string | null;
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
        staleAction: g.staleAction,
        staleTimeoutMinutes: g.staleTimeoutMinutes,
        armedAt: g.armedAt.toISOString(),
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
    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      let persistedRollbackEnabled: boolean | null = null;
      let persistedRollbackConfig: unknown = null;

      if (input.action === 'rollback' || input.staleAction === 'rollback') {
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
          staleAction: input.staleAction,
          staleTimeoutMinutes: input.staleAction === 'none' ? null : (input.staleTimeoutMinutes ?? null),
          armedAt: now,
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
          staleAction: created.staleAction,
          staleTimeoutMinutes: created.staleTimeoutMinutes,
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
      const nextStaleAction = input.staleAction ?? fresh.staleAction;
      const nextStaleTimeout =
        input.staleTimeoutMinutes !== undefined ? input.staleTimeoutMinutes : fresh.staleTimeoutMinutes;
      if (nextStaleAction !== 'none' && (typeof nextStaleTimeout !== 'number' || nextStaleTimeout < 1)) {
        throw new ValidationError('staleTimeoutMinutes (>= 1) is required when staleAction is pause or rollback');
      }

      let rollbackUpdate: Record<string, unknown> = {};
      if (nextAction === 'pause' && nextStaleAction !== 'rollback' && input.action === 'pause') {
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
      } else if ((nextAction === 'rollback' || nextStaleAction === 'rollback') && !fresh.rollbackConfig) {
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
      const now = new Date();
      const nextStatusUpdate =
        fresh.status === 'triggered'
          ? { status: 'triggered', enabled: false }
          : input.enabled !== undefined
          ? {
              enabled: input.enabled,
              status: input.enabled ? 'armed' : 'paused',
              ...(input.enabled ? { armedAt: now } : {}),
            }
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
          ...(input.staleAction !== undefined && { staleAction: input.staleAction }),
          ...(input.staleTimeoutMinutes !== undefined && {
            staleTimeoutMinutes: nextStaleAction === 'none' ? null : input.staleTimeoutMinutes,
          }),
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
          armedAt: now,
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
    candidateSamples: TelemetryCandidateSample[],
    nowMs = Date.now(),
    rearmedAt?: Date | null
  ): TelemetryWindowMetricResult {
    return computeTelemetryMetricFromCandidates(metricName, windowMinutes, candidateSamples, nowMs, rearmedAt);
  }

  public async computeObservedWindowMetric(
    flagId: string,
    environmentId: string,
    metricName: string,
    windowMinutes: number,
    db: Prisma.TransactionClient | typeof prisma = prisma,
    rearmedAt?: Date | null
  ): Promise<TelemetryWindowMetricResult> {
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

      const executeFailSafeAction = async (
        actionToRun: 'pause' | 'rollback',
        triggerReason: 'METRIC_THRESHOLD_BREACHED' | 'TELEMETRY_STALE_TIMEOUT',
        comment: string,
        extraDetails: Record<string, unknown>
      ): Promise<typeof resultPayload> => {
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
          return {
            guardrailId: freshGuardrail.id,
            outcome: 'FLAG_ALREADY_OFF',
            triggered: false,
            appliedVersion: null,
            sampleSize: telemetry.sampleSize,
            observedValue: telemetry.observedValue,
          };
        }

        let nextEnabled = false;
        let nextConfig = configRow.config as any;

        if (actionToRun === 'rollback') {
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
                triggerReason,
                observedValue: telemetry.observedValue,
                threshold: freshGuardrail.threshold,
                sampleSize: telemetry.sampleSize,
              },
            });
            return {
              guardrailId: freshGuardrail.id,
              outcome: 'ROLLBACK_REFUSED',
              triggered: false,
              appliedVersion: null,
              sampleSize: telemetry.sampleSize,
              observedValue: telemetry.observedValue,
              reason: 'No explicit persisted rollback target configured',
            };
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
                triggerReason,
                observedValue: telemetry.observedValue,
                threshold: freshGuardrail.threshold,
                sampleSize: telemetry.sampleSize,
              },
            });
            return {
              guardrailId: freshGuardrail.id,
              outcome: 'ROLLBACK_REFUSED',
              triggered: false,
              appliedVersion: null,
              sampleSize: telemetry.sampleSize,
              observedValue: telemetry.observedValue,
              reason: safety.reason,
            };
          }

          nextEnabled = freshGuardrail.rollbackEnabled;
          nextConfig = targetCfg;
        }

        const systemMetadata = {
          systemActor: 'rollout_guardrail',
          guardrailId: freshGuardrail.id,
          guardrailName: freshGuardrail.name,
          configuredBy: freshGuardrail.createdBy,
          triggerReason,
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
          comment,
          auditAction: actionToRun === 'rollback' ? 'flag.guardrail.rolled_back' : 'flag.guardrail.paused',
          auditMetadata: systemMetadata,
          systemActor: 'rollout_guardrail',
        });

        invalidatedEnv = freshGuardrail.environmentId;

        const triggerDetails = {
          executedAction: actionToRun,
          triggerReason,
          metricName: freshGuardrail.metricName,
          operator: freshGuardrail.operator,
          windowMinutes: freshGuardrail.windowMinutes,
          minSampleSize: freshGuardrail.minSampleSize,
          observedValue: telemetry.observedValue,
          aggregationMethod: telemetry.aggregationMethod,
          ...(telemetry.variantBreakdown ? { variantBreakdown: telemetry.variantBreakdown } : {}),
          threshold: freshGuardrail.threshold,
          sampleSize: telemetry.sampleSize,
          source: telemetry.source,
          appliedVersion: updatedConfig.version,
          systemActor: 'rollout_guardrail',
          configuredBy: freshGuardrail.createdBy,
          ...extraDetails,
        };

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
          action:
            triggerReason === 'TELEMETRY_STALE_TIMEOUT' ? 'guardrail.stale_triggered' : 'guardrail.triggered',
          entityType: 'rollout_guardrail',
          entityId: freshGuardrail.id,
          before: { status: 'armed', enabled: true },
          after: { status: 'triggered', enabled: false, ...triggerDetails },
          comment: `${comment} (configured by user ${freshGuardrail.createdBy})`,
        });

        return {
          guardrailId: freshGuardrail.id,
          outcome: 'TRIGGERED',
          triggered: true,
          appliedVersion: updatedConfig.version,
          sampleSize: telemetry.sampleSize,
          observedValue: telemetry.observedValue,
          ...(triggerReason === 'TELEMETRY_STALE_TIMEOUT' ? { reason: 'TELEMETRY_STALE_TIMEOUT' } : {}),
        };
      };

      if (telemetry.sampleSize === 0 || telemetry.observedValue === null) {
        if (freshGuardrail.staleAction !== 'none' && freshGuardrail.staleTimeoutMinutes) {
          const latestAccepted = await tx.telemetrySample.findFirst({
            where: {
              flagId: freshGuardrail.flagId,
              environmentId: freshGuardrail.environmentId,
              metricName: freshGuardrail.metricName,
              windowStart: { gte: freshGuardrail.armedAt },
            },
            orderBy: { windowEnd: 'desc' },
            select: { windowEnd: true },
          });

          const baseline = latestAccepted ? latestAccepted.windowEnd : freshGuardrail.armedAt;
          const silenceMs = now.getTime() - baseline.getTime();
          if (silenceMs >= freshGuardrail.staleTimeoutMinutes * 60 * 1000) {
            const actionToRun = freshGuardrail.staleAction === 'rollback' ? 'rollback' : 'pause';
            resultPayload = await executeFailSafeAction(
              actionToRun,
              'TELEMETRY_STALE_TIMEOUT',
              `[System Guardrail] '${freshGuardrail.name}' stale-telemetry failsafe (${actionToRun}): no valid ${freshGuardrail.metricName} telemetry received within ${freshGuardrail.staleTimeoutMinutes}m`,
              {
                staleAction: freshGuardrail.staleAction,
                staleTimeoutMinutes: freshGuardrail.staleTimeoutMinutes,
                lastTelemetryAt: latestAccepted ? latestAccepted.windowEnd.toISOString() : null,
                baselineAt: baseline.toISOString(),
              }
            );
            return;
          }
        }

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

      const actionToRun = freshGuardrail.action === 'rollback' ? 'rollback' : 'pause';
      resultPayload = await executeFailSafeAction(
        actionToRun,
        'METRIC_THRESHOLD_BREACHED',
        `[System Guardrail] '${freshGuardrail.name}' triggered (${actionToRun}): ${freshGuardrail.metricName}=${telemetry.observedValue} ${freshGuardrail.operator} ${freshGuardrail.threshold} across ${telemetry.sampleSize} samples`,
        {}
      );
    });

    if (invalidatedEnv) {
      invalidateSnapshotCache(invalidatedEnv);
    }

    return resultPayload!;
  }

  /**
   * Periodic bounded sweep for armed guardrails with explicit `staleAction !== 'none'`.
   * Ensures fail-safe pause/rollback still executes when application telemetry stops arriving.
   */
  public async evaluateDueStaleGuardrails(maxBatch = 25): Promise<number> {
    const candidates = await prisma.rolloutGuardrail.findMany({
      where: {
        status: 'armed',
        enabled: true,
        staleAction: { in: ['pause', 'rollback'] },
        staleTimeoutMinutes: { not: null },
      },
      orderBy: [{ lastCheckedAt: 'asc' }, { id: 'asc' }],
      take: maxBatch,
      select: { id: true },
    });

    let evaluated = 0;
    for (const c of candidates) {
      await this.evaluateGuardrail(c.id);
      evaluated++;
    }
    return evaluated;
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

    if (input.variantKey !== undefined) {
      const flagVariants = Array.isArray(configRow.flag.variants) ? (configRow.flag.variants as Array<{ key?: unknown }>) : [];
      const validKeys = new Set(flagVariants.map((v) => (typeof v?.key === 'string' ? v.key : '')));
      if (!validKeys.has(input.variantKey)) {
        throw new ValidationError(`Unknown variantKey '${input.variantKey}' for flag '${input.flagKey}'`);
      }
    }

    const reporterId = input.reporterId || 'default';
    const variantKey = input.variantKey ?? null;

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
            reporterId,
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
          reporterId,
          variantKey,
          windowStart: { lt: end },
          windowEnd: { gt: start },
        },
        select: { id: true, windowStart: true, windowEnd: true },
      });

      if (overlapping) {
        throw new ConflictError(
          `Telemetry window [${start.toISOString()}, ${end.toISOString()}] for reporter '${reporterId}' overlaps existing window [${overlapping.windowStart.toISOString()}, ${overlapping.windowEnd.toISOString()}]`,
          'OVERLAPPING_TELEMETRY_WINDOW'
        );
      }

      const sample = await tx.telemetrySample.create({
        data: {
          environmentId,
          flagId: configRow.flagId,
          metricName: input.metricName,
          reporterId,
          variantKey,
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
