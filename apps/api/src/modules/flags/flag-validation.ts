import { Prisma } from '@prisma/client';
import { FlagEnvironmentConfigInput } from '@switchyard/eval-core';
import { ValidationError } from '../../lib/errors.js';

export interface CommitConfigInternalParams {
  tx: Prisma.TransactionClient;
  orgId: string;
  projectId: string;
  flagId: string;
  environmentId: string;
  configId: string;
  expectedVersion: number;
  enabled: boolean;
  config: FlagEnvironmentConfigInput;
  actorId: string | null;
  comment?: string;
  reqId?: string;
  auditAction?: string;
  auditMetadata?: Record<string, unknown>;
  approvalRequestId?: string;
  systemActor?: string;
  emergencyDisable?: {
    reason: string;
  };
}

export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`)
    .join(',')}}`;
}

export async function validateFlagConfigReferencesInTx(
  tx: Prisma.TransactionClient,
  projectId: string,
  validatedConfig: FlagEnvironmentConfigInput,
  validVariantKeys: Set<string>
): Promise<void> {
  if (!validVariantKeys.has(validatedConfig.offVariant)) {
    throw new ValidationError(`offVariant '${validatedConfig.offVariant}' does not exist on flag`);
  }

  if (validatedConfig.fallthrough.type === 'variant') {
    if (!validVariantKeys.has(validatedConfig.fallthrough.variant)) {
      throw new ValidationError(
        `fallthrough variant '${validatedConfig.fallthrough.variant}' does not exist on flag`
      );
    }
  } else if (validatedConfig.fallthrough.type === 'rollout') {
    for (const v of validatedConfig.fallthrough.variations) {
      if (!validVariantKeys.has(v.variant)) {
        throw new ValidationError(`fallthrough rollout contains non-existent variant '${v.variant}'`);
      }
    }
  }

  const referencedSegments = new Set<string>();

  for (const rule of validatedConfig.rules) {
    if (rule.serve.type === 'variant' && !validVariantKeys.has(rule.serve.variant)) {
      throw new ValidationError(`Rule '${rule.id}' serves non-existent variant '${rule.serve.variant}'`);
    }
    if (rule.serve.type === 'rollout') {
      for (const v of rule.serve.variations) {
        if (!validVariantKeys.has(v.variant)) {
          throw new ValidationError(`Rule '${rule.id}' rollout contains non-existent variant '${v.variant}'`);
        }
      }
    }
    for (const clause of rule.clauses) {
      if (clause.operator === 'segmentMatch' || clause.operator === 'segmentNotMatch') {
        for (const val of clause.values) {
          if (typeof val !== 'string' || !val) {
            throw new ValidationError(`Rule '${rule.id}' segment operator requires valid segment key strings`);
          }
          referencedSegments.add(val);
        }
      }
    }
  }

  if (referencedSegments.size > 0) {
    const keys = Array.from(referencedSegments);
    const foundSegments = await tx.segment.findMany({
      where: {
        projectId,
        key: { in: keys },
        archivedAt: null,
      },
      select: { key: true },
    });
    const foundSet = new Set(foundSegments.map((s) => s.key));
    for (const key of keys) {
      if (!foundSet.has(key)) {
        throw new ValidationError(`Referenced targeting segment '${key}' does not exist or is archived`);
      }
    }
  }
}

export function collectMissingVariantReferencesFromConfigs(
  configs: Array<{ config: unknown; environment?: { key: string } }>,
  validKeys: Set<string>
): string[] {
  const issues: string[] = [];

  for (const configRow of configs) {
    const envPrefix = configRow.environment?.key ? `[${configRow.environment.key}] ` : '';
    const configData = configRow.config as FlagEnvironmentConfigInput | null | undefined;
    if (!configData) continue;

    if (configData.offVariant && !validKeys.has(configData.offVariant)) {
      issues.push(`${envPrefix}offVariant references removed '${configData.offVariant}'`);
    }

    if (configData.fallthrough?.type === 'variant' && !validKeys.has(configData.fallthrough.variant)) {
      issues.push(`${envPrefix}fallthrough references removed '${configData.fallthrough.variant}'`);
    } else if (configData.fallthrough?.type === 'rollout') {
      for (const v of configData.fallthrough.variations || []) {
        if (!validKeys.has(v.variant)) {
          issues.push(`${envPrefix}fallthrough rollout references removed '${v.variant}'`);
        }
      }
    }

    for (const rule of configData.rules || []) {
      if (rule.serve?.type === 'variant' && !validKeys.has(rule.serve.variant)) {
        issues.push(`${envPrefix}Rule '${rule.name || rule.id}' references removed '${rule.serve.variant}'`);
      } else if (rule.serve?.type === 'rollout') {
        for (const v of rule.serve.variations || []) {
          if (!validKeys.has(v.variant)) {
            issues.push(
              `${envPrefix}Rule '${rule.name || rule.id}' rollout references removed '${v.variant}'`
            );
          }
        }
      }
    }
  }

  return issues;
}
