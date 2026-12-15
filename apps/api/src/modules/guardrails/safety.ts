import { z } from 'zod';
import { FlagEnvironmentConfigSchema } from '@switchyard/eval-core';
import { HistogramBucketsSchema, TelemetryMetricSchema } from './ddsketch.js';

export const IngestTelemetrySchema = z.object({
  flagKey: z.string().min(1).max(100),
  metricName: TelemetryMetricSchema,
  reporterId: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9._:-]+$/, 'Invalid reporterId format')
    .default('default'),
  variantKey: z.string().trim().min(1).max(100).optional(),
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

export const CreateGuardrailSchema = z
  .object({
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
    staleAction: z.enum(['none', 'pause', 'rollback']).default('none'),
    staleTimeoutMinutes: z.number().int().min(1).max(1440).nullable().optional(),
    enabled: z.boolean().default(true),
  })
  .refine(
    (data) =>
      data.staleAction === 'none' ||
      (typeof data.staleTimeoutMinutes === 'number' && data.staleTimeoutMinutes >= 1),
    {
      message: 'staleTimeoutMinutes (>= 1) is required when staleAction is pause or rollback',
      path: ['staleTimeoutMinutes'],
    }
  );

export const UpdateGuardrailSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  metricName: TelemetryMetricSchema.optional(),
  operator: z.enum(['gt', 'gte']).optional(),
  threshold: z.number().min(0).optional(),
  minSampleSize: z.number().int().min(5).max(1_000_000).optional(),
  windowMinutes: z.number().int().min(1).max(1440).optional(),
  action: z.enum(['pause', 'rollback']).optional(),
  rollbackTarget: RollbackTargetSchema.nullable().optional(),
  staleAction: z.enum(['none', 'pause', 'rollback']).optional(),
  staleTimeoutMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  enabled: z.boolean().optional(),
});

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
    if (
      !isPlainJsonEqual(targetRule.clauses, matchingCurrent.clauses) ||
      !isPlainJsonEqual(targetRule.serve, matchingCurrent.serve)
    ) {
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
