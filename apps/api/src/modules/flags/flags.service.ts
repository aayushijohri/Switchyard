import { randomBytes } from 'node:crypto';
import { prisma } from '../../lib/db.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { auditService } from '../audit/audit.service.js';
import { invalidateSnapshotCache } from '../sdk/snapshotCache.js';
import {
  CreateFlagInput,
  evaluate,
  FlagDefinition,
  FlagEnvironmentConfigInput,
  FlagEnvironmentConfigSchema,
} from '@switchyard/eval-core';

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

    const where: any = {
      projectId: project.id,
      archivedAt: options.archived ? { not: null } : null,
    };

    if (options.kind) {
      where.kind = options.kind;
    }

    if (options.tag) {
      where.tags = { has: options.tag };
    }

    if (options.search) {
      where.OR = [
        { key: { contains: options.search, mode: 'insensitive' } },
        { name: { contains: options.search, mode: 'insensitive' } },
      ];
    }

    const flags = await prisma.flag.findMany({
      where,
      include: {
        configs: {
          include: { environment: { select: { key: true, name: true, color: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: (options.limit || 50) + 1,
    });

    return {
      items: flags.map((f) => ({
        id: f.id,
        key: f.key,
        name: f.name,
        description: f.description,
        kind: f.kind,
        tags: f.tags,
        variants: f.variants,
        createdAt: f.createdAt.toISOString(),
        archivedAt: f.archivedAt?.toISOString() || null,
        environments: f.configs.reduce((acc: any, c) => {
          acc[c.environment.key] = {
            enabled: c.enabled,
            version: c.version,
            summary: this.getRolloutSummary(c.enabled, c.config as any),
          };
          return acc;
        }, {}),
      })),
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

    const salt = randomBytes(4).toString('hex'); // 8-character salt

    const defaultOffVariant = input.kind === 'boolean' ? 'false' : input.variants[0]!.key;
    const initialConfigData = {
      offVariant: defaultOffVariant,
      rules: [],
      fallthrough: { type: 'variant', variant: defaultOffVariant },
    };

    return await prisma.$transaction(async (tx) => {
      const flag = await tx.flag.create({
        data: {
          projectId: project.id,
          key: input.key,
          name: input.name,
          description: input.description,
          kind: input.kind,
          variants: input.variants as any,
          salt,
          tags: input.tags || [],
          createdBy: actorId,
        },
      });

      // Create disabled config row for each environment
      for (const env of project.environments) {
        await tx.flagEnvironmentConfig.create({
          data: {
            flagId: flag.id,
            environmentId: env.id,
            enabled: false,
            version: 1,
            config: initialConfigData,
          },
        });
      }

      await auditService.record(tx, {
        orgId,
        projectId: project.id,
        actorUserId: actorId,
        action: 'flag.created',
        entityType: 'flag',
        entityId: flag.id,
        after: { key: flag.key, name: flag.name, kind: flag.kind },
        requestId: reqId,
      });

      return flag;
    });
  }

  public async getFlag(orgId: string, projectKey: string, flagKey: string) {
    const flag = await prisma.flag.findFirst({
      where: {
        key: flagKey,
        project: { key: projectKey, orgId, archivedAt: null },
      },
      include: {
        configs: {
          include: { environment: { select: { key: true, name: true, color: true } } },
        },
      },
    });

    if (!flag) {
      throw new NotFoundError(`Flag '${flagKey}' not found`);
    }

    const environmentsMap: Record<string, any> = {};
    for (const c of flag.configs) {
      environmentsMap[c.environment.key] = {
        enabled: c.enabled,
        version: c.version,
        config: c.config,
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
        salt: flag.salt,
        archivedAt: flag.archivedAt?.toISOString() || null,
        createdAt: flag.createdAt.toISOString(),
      },
      environments: environmentsMap,
    };
  }

  public async updateFlag(
    orgId: string,
    projectKey: string,
    flagKey: string,
    input: { name?: string; description?: string; tags?: string[]; archived?: boolean; variants?: any[] },
    actorId: string,
    reqId?: string
  ) {
    const flag = await prisma.flag.findFirst({
      where: {
        key: flagKey,
        project: { key: projectKey, orgId, archivedAt: null },
      },
      include: { configs: true, project: true },
    });

    if (!flag) {
      throw new NotFoundError(`Flag '${flagKey}' not found`);
    }

    // Check if new variants remove any variant currently in use by rules
    if (input.variants) {
      const newKeys = new Set(input.variants.map((v) => v.key));
      const referencingRules: string[] = [];

      for (const configRow of flag.configs) {
        const configData = configRow.config as any;
        if (configData.offVariant && !newKeys.has(configData.offVariant)) {
          referencingRules.push(`offVariant in config references removed '${configData.offVariant}'`);
        }
        if (configData.fallthrough?.variant && !newKeys.has(configData.fallthrough.variant)) {
          referencingRules.push(`fallthrough references removed '${configData.fallthrough.variant}'`);
        }
        for (const rule of configData.rules || []) {
          if (rule.serve?.variant && !newKeys.has(rule.serve.variant)) {
            referencingRules.push(`Rule '${rule.name || rule.id}' references removed '${rule.serve.variant}'`);
          }
        }
      }

      if (referencingRules.length > 0) {
        throw new ValidationError('Cannot update variants: some variants are in active use by rules', {
          referencingRules,
        });
      }
    }

    return await prisma.$transaction(async (tx) => {
      const updated = await tx.flag.update({
        where: { id: flag.id },
        data: {
          ...(input.name && { name: input.name.trim() }),
          ...(input.description !== undefined && { description: input.description }),
          ...(input.tags && { tags: input.tags }),
          ...(input.variants && { variants: input.variants as any }),
          ...(input.archived !== undefined && { archivedAt: input.archived ? new Date() : null }),
        },
      });

      await auditService.record(tx, {
        orgId,
        projectId: flag.projectId,
        actorUserId: actorId,
        action: 'flag.updated',
        entityType: 'flag',
        entityId: flag.id,
        before: { name: flag.name, tags: flag.tags, archivedAt: flag.archivedAt },
        after: { name: updated.name, tags: updated.tags, archivedAt: updated.archivedAt },
        requestId: reqId,
      });

      return updated;
    });
  }

  /**
   * Updates environment configuration using optimistic concurrency check:
   * UPDATE flag_environment_configs SET ..., version = version + 1 WHERE id = $1 AND version = $2 RETURNING *
   */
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
    reqId?: string
  ) {
    // Validate config shape
    const validatedConfig = FlagEnvironmentConfigSchema.parse(input.config);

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

    // Validate that all referenced variants exist on the flag
    const flagVariants = (configRow.flag.variants as any[]) || [];
    const validVariantKeys = new Set(flagVariants.map((v) => v.key));

    if (!validVariantKeys.has(validatedConfig.offVariant)) {
      throw new ValidationError(`offVariant '${validatedConfig.offVariant}' does not exist on flag`);
    }

    if (validatedConfig.fallthrough.type === 'variant' && !validVariantKeys.has(validatedConfig.fallthrough.variant)) {
      throw new ValidationError(
        `fallthrough variant '${validatedConfig.fallthrough.variant}' does not exist on flag`
      );
    }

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
    }

    const envId = configRow.environmentId;
    const configId = configRow.id;

    // Execute atomic conditional update with raw query inside transaction
    const result = await prisma.$transaction(async (tx) => {
      const updateResult: any[] = await tx.$queryRaw`
        UPDATE flag_environment_configs
        SET config = ${JSON.stringify(validatedConfig)}::jsonb,
            enabled = ${input.enabled},
            version = version + 1,
            updated_at = NOW(),
            updated_by = ${actorId}::uuid
        WHERE id = ${configId}::uuid AND version = ${input.expectedVersion}
        RETURNING *;
      `;

      if (!updateResult || updateResult.length === 0) {
        // Query current state for 409 conflict payload
        const current = await tx.flagEnvironmentConfig.findUnique({
          where: { id: configId },
        });

        throw new ConflictError(
          'Flag was modified by another user',
          'VERSION_CONFLICT',
          current?.version,
          current ? { version: current.version, enabled: current.enabled, config: current.config } : undefined
        );
      }

      const updatedRow = updateResult[0];

      // 1. Insert revision
      await tx.flagConfigRevision.create({
        data: {
          flagEnvConfigId: configId,
          version: updatedRow.version,
          snapshot: validatedConfig as any,
          actorId,
          comment: input.comment,
        },
      });

      // 2. Bump environment snapshot_version
      await tx.$executeRaw`
        UPDATE environments
        SET snapshot_version = snapshot_version + 1
        WHERE id = ${envId}::uuid;
      `;

      // 3. Record audit log
      await auditService.record(tx, {
        orgId,
        projectId: configRow.flag.projectId,
        environmentId: envId,
        actorUserId: actorId,
        action: 'flag.config.updated',
        entityType: 'flag_env_config',
        entityId: configId,
        before: { enabled: configRow.enabled, version: configRow.version, config: configRow.config },
        after: { enabled: updatedRow.enabled, version: updatedRow.version, config: updatedRow.config },
        comment: input.comment,
        requestId: reqId,
      });

      return updatedRow;
    });

    // Invalidate in-process snapshot cache for this environment
    invalidateSnapshotCache(envId);

    return {
      version: result.version,
      enabled: result.enabled,
      config: result.config,
      updatedAt: result.updated_at,
    };
  }

  /**
   * Toggles flag enabled/disabled state (kill switch)
   */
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

    const limit = Math.min(options.limit || 20, 50);
    const revisions = await prisma.flagConfigRevision.findMany({
      where: { flagEnvConfigId: configRow.id },
      orderBy: { version: 'desc' },
      take: limit + 1,
    });

    return {
      items: revisions.slice(0, limit).map((r) => ({
        id: r.id,
        version: r.version,
        comment: r.comment,
        snapshot: r.snapshot,
        createdAt: r.createdAt.toISOString(),
      })),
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

    return {
      version: revision.version,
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
    const oldRevision = await this.getRevisionByVersion(orgId, projectKey, flagKey, envKey, input.fromVersion);

    return await this.updateEnvironmentConfig(
      orgId,
      projectKey,
      flagKey,
      envKey,
      {
        expectedVersion: input.expectedVersion,
        enabled: true, // safe default or keep from snapshot
        config: oldRevision.snapshot as any,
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

    return evaluate(flagDef, context);
  }
}

export const flagsService = new FlagsService();
