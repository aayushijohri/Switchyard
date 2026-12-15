import { prisma } from '../../lib/db.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { parseLimitParam, parseUuidCursor } from '../../lib/pagination.js';
import { auditService } from '../audit/audit.service.js';
import { invalidateSnapshotCache } from '../sdk/snapshotCache.js';

export interface CreateProjectInput {
  key: string;
  name: string;
}

export interface CreateEnvironmentInput {
  key: string;
  name: string;
  color: string;
}

export class ProjectsService {
  public async listProjects(orgId: string, options?: { cursor?: string; limit?: unknown }) {
    const limit = parseLimitParam(options?.limit, 50, 100);
    const cursorId = parseUuidCursor(options?.cursor);

    const projects = await prisma.project.findMany({
      where: { orgId, archivedAt: null },
      include: {
        _count: {
          select: {
            flags: { where: { archivedAt: null } },
            environments: true,
          },
        },
        environments: {
          select: { key: true, name: true, color: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursorId && { cursor: { id: cursorId }, skip: 1 }),
    });

    const hasMore = projects.length > limit;
    const sliced = hasMore ? projects.slice(0, limit) : projects;
    const nextCursor = hasMore && sliced.length > 0 ? sliced[sliced.length - 1]!.id : null;

    return {
      items: sliced.map((p) => ({
        id: p.id,
        key: p.key,
        name: p.name,
        flagCount: p._count.flags,
        environmentCount: p._count.environments,
        environments: p.environments,
        createdAt: p.createdAt.toISOString(),
      })),
      nextCursor,
    };
  }

  public async createProject(orgId: string, input: CreateProjectInput, actorId: string, reqId?: string) {
    const existing = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: input.key } },
    });

    if (existing) {
      throw new ConflictError(`Project with key '${input.key}' already exists in this organization`);
    }

    return await prisma.$transaction(async (tx) => {
      const project = await tx.project.create({
        data: {
          orgId,
          key: input.key,
          name: input.name,
        },
      });

      const environments = await Promise.all([
        tx.environment.create({
          data: { projectId: project.id, key: 'development', name: 'Development', color: '#6B7280' },
        }),
        tx.environment.create({
          data: { projectId: project.id, key: 'staging', name: 'Staging', color: '#F5A524' },
        }),
        tx.environment.create({
          data: { projectId: project.id, key: 'production', name: 'Production', color: '#F2555A' },
        }),
      ]);

      await auditService.record(tx, {
        orgId,
        projectId: project.id,
        actorUserId: actorId,
        action: 'project.created',
        entityType: 'project',
        entityId: project.id,
        after: { key: project.key, name: project.name },
        requestId: reqId,
      });

      return {
        project,
        environments: environments.map((e) => ({
          ...e,
          snapshotVersion: Number(e.snapshotVersion),
        })),
      };
    });
  }

  public async getProject(orgId: string, projectKey: string) {
    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
      include: {
        environments: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    return {
      ...project,
      environments: project.environments.map((e) => ({
        ...e,
        snapshotVersion: Number(e.snapshotVersion),
      })),
    };
  }

  public async updateProject(orgId: string, projectKey: string, name: string, actorId: string, reqId?: string) {
    const project = await this.getProject(orgId, projectKey);

    return await prisma.$transaction(async (tx) => {
      const updated = await tx.project.update({
        where: { id: project.id },
        data: { name: name.trim() },
      });

      await auditService.record(tx, {
        orgId,
        projectId: project.id,
        actorUserId: actorId,
        action: 'project.updated',
        entityType: 'project',
        entityId: project.id,
        before: { name: project.name },
        after: { name: updated.name },
        requestId: reqId,
      });

      return updated;
    });
  }

  public async listEnvironments(orgId: string, projectKey: string) {
    const project = await this.getProject(orgId, projectKey);

    const environments = await prisma.environment.findMany({
      where: { projectId: project.id },
      include: {
        _count: {
          select: { apiKeys: { where: { revokedAt: null } } },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return {
      items: environments.map((e) => ({
        id: e.id,
        key: e.key,
        name: e.name,
        color: e.color,
        snapshotVersion: Number(e.snapshotVersion),
        requireApproval: e.requireApproval,
        requireSelfApprovalBlock: e.requireSelfApprovalBlock,
        apiKeyCount: e._count.apiKeys,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }

  public async createEnvironment(
    orgId: string,
    projectKey: string,
    input: CreateEnvironmentInput,
    actorId: string,
    reqId?: string
  ) {
    const project = await this.getProject(orgId, projectKey);

    const existing = await prisma.environment.findUnique({
      where: { projectId_key: { projectId: project.id, key: input.key } },
    });

    if (existing) {
      throw new ConflictError(`Environment with key '${input.key}' already exists in this project`);
    }

    return await prisma.$transaction(async (tx) => {
      const env = await tx.environment.create({
        data: {
          projectId: project.id,
          key: input.key,
          name: input.name,
          color: input.color,
        },
      });

      // Automatically create a disabled config row for every existing flag in this project!
      const existingFlags = await tx.flag.findMany({
        where: { projectId: project.id, archivedAt: null },
      });

      for (const flag of existingFlags) {
        const variants = (flag.variants as any[]) || [];
        const defaultOffVariant = flag.kind === 'boolean' ? 'false' : variants[0]?.key || 'default';
        const initialConfig = {
          offVariant: defaultOffVariant,
          rules: [],
          fallthrough: { type: 'variant', variant: defaultOffVariant },
        };

        await tx.flagEnvironmentConfig.create({
          data: {
            flagId: flag.id,
            environmentId: env.id,
            enabled: false,
            version: 1,
            config: initialConfig,
          },
        });
      }

      await auditService.record(tx, {
        orgId,
        projectId: project.id,
        environmentId: env.id,
        actorUserId: actorId,
        action: 'environment.created',
        entityType: 'environment',
        entityId: env.id,
        after: { key: env.key, name: env.name },
        requestId: reqId,
      });

      return {
        ...env,
        snapshotVersion: Number(env.snapshotVersion),
      };
    });
  }

  public async updateEnvironment(
    orgId: string,
    projectKey: string,
    envKey: string,
    input: { name?: string; color?: string; requireApproval?: boolean; requireSelfApprovalBlock?: boolean },
    actorId: string,
    reqId?: string
  ) {
    const project = await this.getProject(orgId, projectKey);
    const env = await prisma.environment.findUnique({
      where: { projectId_key: { projectId: project.id, key: envKey } },
    });

    if (!env) {
      throw new NotFoundError(`Environment '${envKey}' not found`);
    }

    return await prisma.$transaction(async (tx) => {
      const updated = await tx.environment.update({
        where: { id: env.id },
        data: {
          ...(input.name && { name: input.name.trim() }),
          ...(input.color && { color: input.color }),
          ...(input.requireApproval !== undefined && { requireApproval: input.requireApproval }),
          ...(input.requireSelfApprovalBlock !== undefined && {
            requireSelfApprovalBlock: input.requireSelfApprovalBlock,
          }),
        },
      });

      await auditService.record(tx, {
        orgId,
        projectId: project.id,
        environmentId: env.id,
        actorUserId: actorId,
        action: 'environment.updated',
        entityType: 'environment',
        entityId: env.id,
        before: {
          name: env.name,
          color: env.color,
          requireApproval: env.requireApproval,
          requireSelfApprovalBlock: env.requireSelfApprovalBlock,
        },
        after: {
          name: updated.name,
          color: updated.color,
          requireApproval: updated.requireApproval,
          requireSelfApprovalBlock: updated.requireSelfApprovalBlock,
        },
        requestId: reqId,
      });

      return {
        ...updated,
        snapshotVersion: Number(updated.snapshotVersion),
      };
    });
  }

  public async deleteEnvironment(orgId: string, projectKey: string, envKey: string, actorId: string, reqId?: string) {
    const project = await this.getProject(orgId, projectKey);

    const envCount = await prisma.environment.count({
      where: { projectId: project.id },
    });

    if (envCount <= 1) {
      throw new ValidationError('Cannot delete the only remaining environment in the project');
    }

    const env = await prisma.environment.findUnique({
      where: { projectId_key: { projectId: project.id, key: envKey } },
    });

    if (!env) {
      throw new NotFoundError(`Environment '${envKey}' not found`);
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM environments WHERE id = ${env.id}::uuid FOR UPDATE;`;

      const [
        apiKeyCount,
        scheduleCount,
        approvalCount,
        guardrailCount,
        evalCount,
        telemetryCount,
      ] = await Promise.all([
        tx.apiKey.count({ where: { environmentId: env.id } }),
        tx.scheduledChange.count({ where: { environmentId: env.id } }),
        tx.approvalRequest.count({ where: { environmentId: env.id } }),
        tx.rolloutGuardrail.count({ where: { environmentId: env.id } }),
        tx.evaluationCount.count({ where: { environmentId: env.id } }),
        tx.telemetrySample.count({ where: { environmentId: env.id } }),
      ]);

      const blocking: string[] = [];
      if (apiKeyCount > 0) blocking.push(`${apiKeyCount} API key(s)`);
      if (scheduleCount > 0) blocking.push(`${scheduleCount} scheduled change(s)`);
      if (approvalCount > 0) blocking.push(`${approvalCount} approval request(s)`);
      if (guardrailCount > 0) blocking.push(`${guardrailCount} guardrail(s)`);
      if (evalCount > 0) blocking.push(`${evalCount} evaluation record(s)`);
      if (telemetryCount > 0) blocking.push(`${telemetryCount} telemetry sample(s)`);

      if (blocking.length > 0) {
        throw new ConflictError(
          `Cannot delete environment '${envKey}' while dependent records exist: ${blocking.join(', ')}`,
          'ENVIRONMENT_HAS_DEPENDENCIES'
        );
      }

      // Delete configs & revisions cascading
      await tx.flagEnvironmentConfig.deleteMany({
        where: { environmentId: env.id },
      });

      await tx.environment.delete({
        where: { id: env.id },
      });

      await auditService.record(tx, {
        orgId,
        projectId: project.id,
        environmentId: env.id,
        actorUserId: actorId,
        action: 'environment.deleted',
        entityType: 'environment',
        entityId: env.id,
        before: { key: env.key, name: env.name },
        requestId: reqId,
      });
    });

    invalidateSnapshotCache(env.id);
  }
}

export const projectsService = new ProjectsService();
