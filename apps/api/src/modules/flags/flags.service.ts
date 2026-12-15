import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/db.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { auditService } from '../audit/audit.service.js';
import {
  assertEnvironmentMutationAuthorizedInTx,
  assertProtectedFlagMutationAuthorizedInTx,
} from '../approvals/approvalPolicy.js';
import { invalidateSnapshotCache } from '../sdk/snapshotCache.js';
import {
  CreateFlagInput,
  evaluate,
  FlagDefinition,
  FlagEnvironmentConfigInput,
  FlagEnvironmentConfigSchema,
  FlagKindSchema,
  FlagVariantSchema,
  getVariantValidationIssues,
  SegmentDefinition,
} from '@switchyard/eval-core';
import { z } from 'zod';

const VariantsUpdateArraySchema = z.array(FlagVariantSchema);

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
}

export class FlagsService {
  public async listFlags(
    orgId: string,
    projectKey: string,
    options: {
      search?: string;
      kind?: string;
      tag?: string;
      archived?: boolean;
      cursor?: string;
      limit?: number;
    }
  ) {
    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
    });

    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    const where: Record<string, unknown> = {
      projectId: project.id,
      archivedAt: options.archived ? { not: null } : null,
    };

    if (options.kind) where.kind = options.kind;
    if (options.tag) where.tags = { has: options.tag };
    if (options.search) {
      where.OR = [
        { key: { contains: options.search, mode: 'insensitive' } },
        { name: { contains: options.search, mode: 'insensitive' } },
      ];
    }

    const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);

    const flags = await prisma.flag.findMany({
      where: where as any,
      include: {
        configs: {
          include: { environment: { select: { key: true, name: true, color: true } } },
        },
        evalActivity: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
    });

    const hasMore = flags.length > limit;
    const pageFlags = hasMore ? flags.slice(0, limit) : flags;
    const nextCursor = hasMore && pageFlags.length > 0 ? pageFlags[pageFlags.length - 1]!.id : null;

    return {
      items: pageFlags.map((f) => {
        const activityByEnv = new Map(f.evalActivity.map((a) => [a.environmentId, a.lastEvaluatedAt]));
        return {
          id: f.id,
          key: f.key,
          name: f.name,
          description: f.description,
          kind: f.kind,
          tags: f.tags,
          clientVisible: f.clientVisible,
          variants: f.variants,
          createdAt: f.createdAt.toISOString(),
          archivedAt: f.archivedAt?.toISOString() || null,
          environments: f.configs.reduce((acc: Record<string, unknown>, c) => {
            const evalTs = activityByEnv.get(c.environmentId) ?? c.lastEvaluatedAt;
            acc[c.environment.key] = {
              enabled: c.enabled,
              version: c.version,
              lastEvaluatedAt: evalTs?.toISOString() || null,
              summary: this.getRolloutSummary(c.enabled, c.config as any),
            };
            return acc;
          }, {}),
        };
      }),
      nextCursor,
    };
  }

  private getRolloutSummary(enabled: boolean, config: any): string {
    if (!enabled) return 'Off';
    const rulesCount = config?.rules?.length || 0;
    if (rulesCount > 0) return `${rulesCount} rule${rulesCount > 1 ? 's' : ''}`;
    if (config?.fallthrough?.type === 'rollout') {
      const activeVariation = config.fallthrough.variations?.find((v: any) => v.variant === 'true');
      if (activeVariation) {
        return `On for ${(activeVariation.weight / 100).toFixed(0)}%`;
      }
      return 'Percentage rollout';
    }
    return config?.fallthrough?.variant ? `Serves ${config.fallthrough.variant}` : 'On';
  }

  public async createFlag(orgId: string, projectKey: string, input: CreateFlagInput, actorId: string, reqId?: string) {
    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
      include: { environments: true },
    });

    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    const existing = await prisma.flag.findUnique({
      where: { projectId_key: { projectId: project.id, key: input.key } },
    });

    if (existing) {
      throw new ConflictError(`Flag with key '${input.key}' already exists in project '${projectKey}'`);
    }

    const salt = randomBytes(4).toString('hex');
    const defaultOffVariant = input.kind === 'boolean' ? 'false' : input.variants[0]!.key;
    const initialConfigData = {
      offVariant: defaultOffVariant,
      rules: [],
      fallthrough: { type: 'variant' as const, variant: defaultOffVariant },
    };

    const flag = await prisma.$transaction(async (tx) => {
      const createdFlag = await tx.flag.create({
        data: {
          projectId: project.id,
          key: input.key,
          name: input.name,
          description: input.description,
          kind: input.kind,
          variants: input.variants as any,
          salt,
          tags: input.tags || [],
          clientVisible: input.clientVisible ?? true,
          createdBy: actorId,
        },
      });

      for (const env of project.environments) {
        const cfg = await tx.flagEnvironmentConfig.create({
          data: {
            flagId: createdFlag.id,
            environmentId: env.id,
            enabled: false,
            version: 1,
            config: initialConfigData,
          },
        });

        await tx.flagConfigRevision.create({
          data: {
            flagEnvConfigId: cfg.id,
            version: 1,
            snapshot: { enabled: false, ...initialConfigData } as any,
            actorId,
            comment: 'Initial flag creation',
          },
        });
      }

      await tx.$executeRaw`
        UPDATE environments
        SET snapshot_version = snapshot_version + 1
        WHERE project_id = ${project.id}::uuid;
      `;

      await auditService.record(tx, {
        orgId,
        projectId: project.id,
        actorUserId: actorId,
        action: 'flag.created',
        entityType: 'flag',
        entityId: createdFlag.id,
        after: { key: createdFlag.key, name: createdFlag.name, kind: createdFlag.kind },
        requestId: reqId,
      });

      return createdFlag;
    });

    for (const env of project.environments) {
      invalidateSnapshotCache(env.id);
    }

    return flag;
  }

  public async getFlag(orgId: string, projectKey: string, flagKey: string) {
    const flag = await prisma.flag.findFirst({
      where: {
        key: flagKey,
        project: { key: projectKey, orgId, archivedAt: null },
      },
      include: {
        configs: {
          include: {
            environment: {
              select: { key: true, name: true, color: true, requireApproval: true, requireSelfApprovalBlock: true },
            },
          },
        },
        evalActivity: true,
      },
    });

    if (!flag) {
      throw new NotFoundError(`Flag '${flagKey}' not found`);
    }

    const activityByEnv = new Map(flag.evalActivity.map((a) => [a.environmentId, a.lastEvaluatedAt]));
    const environmentsMap: Record<string, any> = {};
    for (const c of flag.configs) {
      const evalTs = activityByEnv.get(c.environmentId) ?? c.lastEvaluatedAt;
      environmentsMap[c.environment.key] = {
        enabled: c.enabled,
        version: c.version,
        config: c.config,
        requireApproval: c.environment.requireApproval,
        requireSelfApprovalBlock: c.environment.requireSelfApprovalBlock,
        lastEvaluatedAt: evalTs?.toISOString() || null,
        updatedAt: c.updatedAt.toISOString(),
      };
    }

    return {
      flag: {
        id: flag.id,
        key: flag.key,
        name: flag.name,
        description: flag.description,
        kind: flag.kind,
        variants: flag.variants,
        tags: flag.tags,
        clientVisible: flag.clientVisible,
        salt: flag.salt,
        archivedAt: flag.archivedAt?.toISOString() || null,
        createdAt: flag.createdAt.toISOString(),
      },
      environments: environmentsMap,
    };
  }

  private collectMissingVariantReferences(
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

  public async updateFlag(
    orgId: string,
    projectKey: string,
    flagKey: string,
    input: {
      name?: string;
      description?: string;
      tags?: string[];
      archived?: boolean;
      clientVisible?: boolean;
      variants?: any[];
    },
    actorId: string,
    reqId?: string
  ) {
    const initialFlag = await prisma.flag.findFirst({
      where: {
        key: flagKey,
        project: { key: projectKey, orgId, archivedAt: null },
      },
      include: { project: { include: { environments: true } } },
    });

    if (!initialFlag) {
      throw new NotFoundError(`Flag '${flagKey}' not found`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM flags WHERE id = ${initialFlag.id}::uuid FOR UPDATE;`;

      const flag = await tx.flag.findUnique({
        where: { id: initialFlag.id },
        include: {
          configs: {
            include: { environment: { select: { key: true } } },
          },
        },
      });

      if (!flag) {
        throw new NotFoundError(`Flag '${flagKey}' not found`);
      }

      const affectsSnapshot =
        input.variants !== undefined ||
        input.archived !== undefined ||
        input.clientVisible !== undefined;
      if (affectsSnapshot) {
        await assertProtectedFlagMutationAuthorizedInTx(tx, {
          orgId,
          projectId: flag.projectId,
          actorId,
          mutationLabel:
            input.variants !== undefined
              ? 'modify flag variants'
              : input.clientVisible !== undefined
              ? 'modify flag client SDK visibility'
              : input.archived
              ? 'archive flag'
              : 'restore flag',
        });
      }

      if (input.variants !== undefined) {
        const parsedVariants = VariantsUpdateArraySchema.parse(input.variants);
        const parsedKind = FlagKindSchema.parse(flag.kind);
        const variantIssues = getVariantValidationIssues(parsedKind, parsedVariants);
        if (variantIssues.length > 0) {
          throw new ValidationError(variantIssues[0]!.message, variantIssues);
        }

        const newKeys = new Set(parsedVariants.map((v) => v.key));
        const referencingRules = this.collectMissingVariantReferences(flag.configs, newKeys);
        if (referencingRules.length > 0) {
          throw new ValidationError('Cannot update variants: some variants are in active use by configurations', {
            referencingRules,
          });
        }
      }

      const nextFlag = await tx.flag.update({
        where: { id: flag.id },
        data: {
          ...(input.name && { name: input.name.trim() }),
          ...(input.description !== undefined && { description: input.description }),
          ...(input.tags && { tags: input.tags }),
          ...(input.clientVisible !== undefined && { clientVisible: input.clientVisible }),
          ...(input.variants && { variants: input.variants as any }),
          ...(input.archived !== undefined && { archivedAt: input.archived ? new Date() : null }),
        },
      });

      if (affectsSnapshot) {
        await tx.$executeRaw`
          UPDATE environments
          SET snapshot_version = snapshot_version + 1
          WHERE project_id = ${flag.projectId}::uuid;
        `;
      }

      await auditService.record(tx, {
        orgId,
        projectId: flag.projectId,
        actorUserId: actorId,
        action: input.archived === true ? 'flag.archived' : input.archived === false ? 'flag.restored' : 'flag.updated',
        entityType: 'flag',
        entityId: flag.id,
        before: {
          name: flag.name,
          tags: flag.tags,
          variants: flag.variants,
          archivedAt: flag.archivedAt,
        },
        after: {
          name: nextFlag.name,
          tags: nextFlag.tags,
          variants: nextFlag.variants,
          archivedAt: nextFlag.archivedAt,
        },
        requestId: reqId,
      });

      return nextFlag;
    });

    if (input.variants !== undefined || input.archived !== undefined) {
      for (const env of initialFlag.project.environments) {
        invalidateSnapshotCache(env.id);
      }
    }

    return updated;
  }

  public async validateConfigReferencesInTx(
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

  /**
   * Low-level atomic transactional commit used by FlagsService, ApprovalsService, SchedulesService, and GuardrailsService.
   */
  public async commitConfigInTx(params: CommitConfigInternalParams) {
    const {
      tx,
      orgId,
      projectId,
      flagId,
      environmentId,
      configId,
      expectedVersion,
      enabled,
      config,
      actorId,
      comment,
      reqId,
      auditAction = 'flag.config.updated',
      auditMetadata,
      approvalRequestId,
      systemActor,
    } = params;

    await assertEnvironmentMutationAuthorizedInTx(tx, {
      environmentId,
      approvalRequestId,
      systemActor,
    });

    const validatedConfig = FlagEnvironmentConfigSchema.parse(config);

    await tx.$executeRaw`SELECT id FROM flags WHERE id = ${flagId}::uuid FOR SHARE;`;
    const freshFlag = await tx.flag.findUnique({ where: { id: flagId } });
    if (!freshFlag) {
      throw new NotFoundError('Flag not found');
    }

    const flagVariants = (freshFlag.variants as any[]) || [];
    const validVariantKeys = new Set(flagVariants.map((v) => v.key));
    await this.validateConfigReferencesInTx(tx, projectId, validatedConfig, validVariantKeys);

    const beforeRow = await tx.flagEnvironmentConfig.findUnique({ where: { id: configId } });

    const updateResult: any[] = await tx.$queryRaw`
      UPDATE flag_environment_configs
      SET config = ${JSON.stringify(validatedConfig)}::jsonb,
          enabled = ${enabled},
          version = version + 1,
          updated_at = NOW(),
          updated_by = ${actorId}::uuid
      WHERE id = ${configId}::uuid AND version = ${expectedVersion}
      RETURNING *;
    `;

    if (!updateResult || updateResult.length === 0) {
      const current = await tx.flagEnvironmentConfig.findUnique({ where: { id: configId } });
      throw new ConflictError(
        'Flag was modified by another user',
        'VERSION_CONFLICT',
        current?.version,
        current ? { version: current.version, enabled: current.enabled, config: current.config } : undefined
      );
    }

    const updatedRow = updateResult[0];

    const revisionSnapshot = {
      enabled,
      offVariant: validatedConfig.offVariant,
      fallthrough: validatedConfig.fallthrough,
      rules: validatedConfig.rules,
    };

    await tx.flagConfigRevision.create({
      data: {
        flagEnvConfigId: configId,
        version: updatedRow.version,
        snapshot: revisionSnapshot as any,
        actorId: actorId ?? null,
        comment,
      },
    });

    await tx.$executeRaw`
      UPDATE environments
      SET snapshot_version = snapshot_version + 1
      WHERE id = ${environmentId}::uuid;
    `;

    await auditService.record(tx, {
      orgId,
      projectId,
      environmentId,
      actorUserId: actorId ?? undefined,
      action: auditAction,
      entityType: 'flag_env_config',
      entityId: configId,
      before: beforeRow
        ? { enabled: beforeRow.enabled, version: beforeRow.version, config: beforeRow.config }
        : undefined,
      after: {
        enabled: updatedRow.enabled,
        version: updatedRow.version,
        config: updatedRow.config,
        ...(auditMetadata ? { systemContext: auditMetadata } : {}),
      },
      comment,
      requestId: reqId,
    });

    return updatedRow;
  }

  public async updateEnvironmentConfig(
    orgId: string,
    projectKey: string,
    flagKey: string,
    envKey: string,
    input: {
      expectedVersion: number;
      enabled: boolean;
      config: FlagEnvironmentConfigInput;
      comment?: string;
    },
    actorId: string,
    reqId?: string,
    internalOptions?: { approvalRequestId?: string; systemActor?: string }
  ) {
    FlagEnvironmentConfigSchema.parse(input.config);

    const configRow = await prisma.flagEnvironmentConfig.findFirst({
      where: {
        flag: { key: flagKey, project: { key: projectKey, orgId, archivedAt: null } },
        environment: { key: envKey },
      },
      include: {
        flag: true,
        environment: true,
      },
    });

    if (!configRow) {
      throw new NotFoundError(`Configuration for flag '${flagKey}' in environment '${envKey}' not found`);
    }

    const envId = configRow.environmentId;
    const result = await prisma.$transaction((tx) =>
      this.commitConfigInTx({
        tx,
        orgId,
        projectId: configRow.flag.projectId,
        flagId: configRow.flagId,
        environmentId: envId,
        configId: configRow.id,
        expectedVersion: input.expectedVersion,
        enabled: input.enabled,
        config: input.config,
        actorId,
        comment: input.comment,
        reqId,
        approvalRequestId: internalOptions?.approvalRequestId,
        systemActor: internalOptions?.systemActor,
      })
    );

    invalidateSnapshotCache(envId);

    return {
      version: result.version,
      enabled: result.enabled,
      config: result.config,
      updatedAt: result.updated_at,
    };
  }

  public async toggleFlag(
    orgId: string,
    projectKey: string,
    flagKey: string,
    envKey: string,
    input: { expectedVersion: number; enabled: boolean; comment?: string },
    actorId: string,
    reqId?: string
  ) {
    const configRow = await prisma.flagEnvironmentConfig.findFirst({
      where: {
        flag: { key: flagKey, project: { key: projectKey, orgId, archivedAt: null } },
        environment: { key: envKey },
      },
    });

    if (!configRow) {
      throw new NotFoundError(`Flag configuration not found`);
    }

    return await this.updateEnvironmentConfig(
      orgId,
      projectKey,
      flagKey,
      envKey,
      {
        expectedVersion: input.expectedVersion,
        enabled: input.enabled,
        config: configRow.config as any,
        comment: input.comment || `Kill switch: flag toggled ${input.enabled ? 'ON' : 'OFF'}`,
      },
      actorId,
      reqId
    );
  }

  public async getRevisions(
    orgId: string,
    projectKey: string,
    flagKey: string,
    envKey: string,
    options: { cursor?: string; limit?: number }
  ) {
    const configRow = await prisma.flagEnvironmentConfig.findFirst({
      where: {
        flag: { key: flagKey, project: { key: projectKey, orgId, archivedAt: null } },
        environment: { key: envKey },
      },
    });

    if (!configRow) {
      throw new NotFoundError('Flag configuration not found');
    }

    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
    const revisions = await prisma.flagConfigRevision.findMany({
      where: { flagEnvConfigId: configRow.id },
      orderBy: [{ version: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
    });

    const hasMore = revisions.length > limit;
    const pageItems = hasMore ? revisions.slice(0, limit) : revisions;
    const nextCursor = hasMore && pageItems.length > 0 ? pageItems[pageItems.length - 1]!.id : null;

    return {
      items: pageItems.map((r) => {
        const snap = r.snapshot as any;
        return {
          id: r.id,
          version: r.version,
          enabled: typeof snap?.enabled === 'boolean' ? snap.enabled : null,
          comment: r.comment,
          snapshot: r.snapshot,
          createdAt: r.createdAt.toISOString(),
        };
      }),
      nextCursor,
    };
  }

  public async getRevisionByVersion(
    orgId: string,
    projectKey: string,
    flagKey: string,
    envKey: string,
    version: number
  ) {
    const configRow = await prisma.flagEnvironmentConfig.findFirst({
      where: {
        flag: { key: flagKey, project: { key: projectKey, orgId, archivedAt: null } },
        environment: { key: envKey },
      },
    });

    if (!configRow) throw new NotFoundError('Flag configuration not found');

    const revision = await prisma.flagConfigRevision.findUnique({
      where: {
        flagEnvConfigId_version: {
          flagEnvConfigId: configRow.id,
          version,
        },
      },
    });

    if (!revision) {
      throw new NotFoundError(`Revision v${version} not found`);
    }

    const snap = revision.snapshot as any;
    return {
      version: revision.version,
      enabled: typeof snap?.enabled === 'boolean' ? snap.enabled : null,
      snapshot: revision.snapshot,
      comment: revision.comment,
      createdAt: revision.createdAt.toISOString(),
    };
  }

  public async restoreRevision(
    orgId: string,
    projectKey: string,
    flagKey: string,
    envKey: string,
    input: { expectedVersion: number; fromVersion: number; comment?: string },
    actorId: string,
    reqId?: string
  ) {
    const currentConfigRow = await prisma.flagEnvironmentConfig.findFirst({
      where: {
        flag: { key: flagKey, project: { key: projectKey, orgId, archivedAt: null } },
        environment: { key: envKey },
      },
    });

    if (!currentConfigRow) {
      throw new NotFoundError('Flag configuration not found');
    }

    const oldRevision = await this.getRevisionByVersion(orgId, projectKey, flagKey, envKey, input.fromVersion);
    const snap = (oldRevision.snapshot || {}) as Record<string, unknown>;

    const restoredEnabled =
      typeof snap.enabled === 'boolean' ? snap.enabled : currentConfigRow.enabled;

    const restoredConfig = FlagEnvironmentConfigSchema.parse({
      offVariant: snap.offVariant,
      fallthrough: snap.fallthrough,
      rules: snap.rules ?? [],
    });

    return await this.updateEnvironmentConfig(
      orgId,
      projectKey,
      flagKey,
      envKey,
      {
        expectedVersion: input.expectedVersion,
        enabled: restoredEnabled,
        config: restoredConfig,
        comment: input.comment || `Restored from revision v${input.fromVersion}`,
      },
      actorId,
      reqId
    );
  }

  public async testContext(
    orgId: string,
    projectKey: string,
    flagKey: string,
    envKey: string,
    context: Record<string, unknown>
  ) {
    const configRow = await prisma.flagEnvironmentConfig.findFirst({
      where: {
        flag: { key: flagKey, project: { key: projectKey, orgId, archivedAt: null } },
        environment: { key: envKey },
      },
      include: { flag: true },
    });

    if (!configRow) throw new NotFoundError('Flag configuration not found');

    const activeSegments = await prisma.segment.findMany({
      where: { projectId: configRow.flag.projectId, archivedAt: null },
    });
    const segmentsMap: Record<string, SegmentDefinition> = {};
    for (const seg of activeSegments) {
      segmentsMap[seg.key] = {
        key: seg.key,
        includedKeys: seg.includedKeys,
        excludedKeys: seg.excludedKeys,
        rules: (seg.rules as any) || [],
      };
    }

    const flagDef: FlagDefinition = {
      key: configRow.flag.key,
      kind: configRow.flag.kind as any,
      salt: configRow.flag.salt,
      variants: configRow.flag.variants as any,
      enabled: configRow.enabled,
      offVariant: (configRow.config as any).offVariant,
      rules: (configRow.config as any).rules || [],
      fallthrough: (configRow.config as any).fallthrough,
      version: configRow.version,
    };

    return evaluate(flagDef, context, false, segmentsMap);
  }

  /**
   * Computes factual flag lifecycle signals from real DB configuration updates,
   * evaluation_counts, last_evaluated_at, and rule/segment dependencies.
   * Never auto-deletes flags or invents fake usage numbers.
   */
  public async getFlagLifecycle(orgId: string, projectKey: string, staleDays = 30) {
    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
      include: { environments: true },
    });

    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    const windowMs = staleDays * 24 * 60 * 60 * 1000;
    const cutoffDate = new Date(Date.now() - windowMs);

    const [flags, evalTotals, guardrails, pendingSchedules] = await Promise.all([
      prisma.flag.findMany({
        where: { projectId: project.id },
        include: {
          creator: { select: { name: true, email: true } },
          configs: {
            include: { environment: { select: { key: true, name: true } } },
          },
          evalActivity: true,
        },
        orderBy: [{ createdAt: 'asc' }],
      }),
      prisma.evaluationCount.groupBy({
        by: ['flagId'],
        where: {
          environmentId: { in: project.environments.map((e) => e.id) },
          hourBucket: { gte: cutoffDate },
        },
        _sum: { count: true },
      }),
      prisma.rolloutGuardrail.findMany({
        where: { projectId: project.id, enabled: true },
        select: { flagId: true },
      }),
      prisma.scheduledChange.findMany({
        where: { projectId: project.id, status: 'pending' },
        select: { flagId: true },
      }),
    ]);

    const evalCountByFlag = new Map(evalTotals.map((e) => [e.flagId, Number(e._sum.count || 0)]));
    const guardrailCountByFlag = new Map<string, number>();
    for (const g of guardrails) {
      guardrailCountByFlag.set(g.flagId, (guardrailCountByFlag.get(g.flagId) || 0) + 1);
    }
    const scheduleCountByFlag = new Map<string, number>();
    for (const s of pendingSchedules) {
      scheduleCountByFlag.set(s.flagId, (scheduleCountByFlag.get(s.flagId) || 0) + 1);
    }

    const items = flags.map((flag) => {
      const evaluationsInWindow = evalCountByFlag.get(flag.id) || 0;
      const referencedSegments = new Set<string>();
      let lastConfigUpdatedAt = flag.createdAt;
      let lastObservedEvalAt: Date | null = null;
      let anyEnabled = false;
      let hasRules = false;

      const activityByEnv = new Map(flag.evalActivity.map((a) => [a.environmentId, a.lastEvaluatedAt]));
      for (const cfg of flag.configs) {
        if (cfg.updatedAt > lastConfigUpdatedAt) lastConfigUpdatedAt = cfg.updatedAt;
        const evalAt = activityByEnv.get(cfg.environmentId) ?? cfg.lastEvaluatedAt;
        if (evalAt && (!lastObservedEvalAt || evalAt > lastObservedEvalAt)) {
          lastObservedEvalAt = evalAt;
        }
        if (cfg.enabled) anyEnabled = true;
        const rules = (cfg.config as any)?.rules || [];
        if (rules.length > 0) hasRules = true;
        for (const r of rules) {
          for (const c of r.clauses || []) {
            if (
              (c.operator === 'segmentMatch' || c.operator === 'segmentNotMatch') &&
              Array.isArray(c.values)
            ) {
              for (const segKey of c.values) referencedSegments.add(String(segKey));
            }
          }
        }
      }

      const staleByTime = lastConfigUpdatedAt < cutoffDate;
      const staleByEval = lastObservedEvalAt ? lastObservedEvalAt < cutoffDate : evaluationsInWindow === 0;

      let status: 'archived' | 'stale_candidate' | 'no_telemetry' | 'active';
      let reason: string;

      if (flag.archivedAt) {
        status = 'archived';
        reason = `Archived on ${flag.archivedAt.toISOString().slice(0, 10)}`;
      } else if (lastObservedEvalAt && lastObservedEvalAt < cutoffDate && staleByTime) {
        status = 'stale_candidate';
        reason = `No evaluations observed since ${lastObservedEvalAt.toISOString().slice(0, 10)} and unmodified for > ${staleDays}d`;
      } else if (!anyEnabled && staleByTime && evaluationsInWindow === 0) {
        status = 'stale_candidate';
        reason = `Disabled across all environments and unmodified for > ${staleDays}d`;
      } else if (evaluationsInWindow === 0 && !lastObservedEvalAt) {
        status = 'no_telemetry';
        reason = staleByTime
          ? `Zero telemetry observed and unmodified for > ${staleDays}d`
          : 'Zero evaluation telemetry recorded yet';
      } else if (evaluationsInWindow > 0 || staleByEval === false) {
        status = 'active';
        reason = `${evaluationsInWindow} evaluations in last ${staleDays}d`;
      } else {
        status = 'stale_candidate';
        reason = `No recent activity in last ${staleDays}d`;
      }

      return {
        id: flag.id,
        key: flag.key,
        name: flag.name,
        kind: flag.kind,
        owner: flag.creator.name,
        archivedAt: flag.archivedAt?.toISOString() || null,
        createdAt: flag.createdAt.toISOString(),
        lastUpdatedAt: lastConfigUpdatedAt.toISOString(),
        lastObservedAt: lastObservedEvalAt?.toISOString() || null,
        evaluationsInWindow,
        anyEnabled,
        hasRules,
        referencedSegments: Array.from(referencedSegments),
        activeGuardrails: guardrailCountByFlag.get(flag.id) || 0,
        pendingSchedules: scheduleCountByFlag.get(flag.id) || 0,
        lifecycleStatus: status,
        reason,
      };
    });

    return {
      staleDays,
      items,
    };
  }
}

export const flagsService = new FlagsService();
