import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/db.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { parseLimitParam, parseUuidCursor } from '../../lib/pagination.js';
import { auditService } from '../audit/audit.service.js';
import { assertSegmentMutationAuthorizedInTx } from '../approvals/approvalPolicy.js';
import { invalidateSnapshotCache } from '../sdk/snapshotCache.js';
import { FlagEnvironmentConfigInput, SegmentInput, SegmentInputSchema } from '@switchyard/eval-core';

interface SegmentConfigCandidate {
  flagKey: string;
  flagName: string;
  envKey: string;
  config: unknown;
}

export class SegmentsService {
  /**
   * Queries PostgreSQL directly for active flag configs that contain `segmentMatch` or `segmentNotMatch`
   * using native JSONB path filtering so unrelated flags/configs are never loaded into memory.
   */
  private async findSegmentCandidateConfigs(
    db: Prisma.TransactionClient | typeof prisma,
    projectId: string
  ): Promise<SegmentConfigCandidate[]> {
    return await db.$queryRaw<SegmentConfigCandidate[]>`
      SELECT f.key AS "flagKey", f.name AS "flagName", e.key AS "envKey", c.config AS "config"
      FROM flag_environment_configs c
      INNER JOIN flags f ON f.id = c.flag_id
      INNER JOIN environments e ON e.id = c.environment_id
      WHERE f.project_id = ${projectId}::uuid
        AND f.archived_at IS NULL
        AND jsonb_path_exists(
          c.config,
          '$.rules[*].clauses[*] ? (@.operator == "segmentMatch" || @.operator == "segmentNotMatch")'
        );
    `;
  }

  private collectReferencesBySegment(
    candidates: SegmentConfigCandidate[],
    targetSegmentKey?: string
  ): Map<string, Array<{ flagKey: string; flagName: string; environments: string[] }>> {
    const segToFlagEnvs = new Map<string, Map<string, { flagName: string; envs: Set<string> }>>();

    for (const row of candidates) {
      const configData = row.config as FlagEnvironmentConfigInput | null | undefined;
      if (!configData?.rules) continue;
      for (const rule of configData.rules) {
        for (const clause of rule.clauses || []) {
          if (
            (clause.operator === 'segmentMatch' || clause.operator === 'segmentNotMatch') &&
            Array.isArray(clause.values)
          ) {
            for (const rawSeg of clause.values) {
              if (typeof rawSeg !== 'string') continue;
              if (targetSegmentKey && rawSeg !== targetSegmentKey) continue;

              let flagMap = segToFlagEnvs.get(rawSeg);
              if (!flagMap) {
                flagMap = new Map();
                segToFlagEnvs.set(rawSeg, flagMap);
              }
              let entry = flagMap.get(row.flagKey);
              if (!entry) {
                entry = { flagName: row.flagName, envs: new Set<string>() };
                flagMap.set(row.flagKey, entry);
              }
              entry.envs.add(row.envKey);
            }
          }
        }
      }
    }

    const result = new Map<string, Array<{ flagKey: string; flagName: string; environments: string[] }>>();
    for (const [segKey, flagMap] of segToFlagEnvs.entries()) {
      result.set(
        segKey,
        Array.from(flagMap.entries()).map(([flagKey, v]) => ({
          flagKey,
          flagName: v.flagName,
          environments: Array.from(v.envs),
        }))
      );
    }
    return result;
  }

  public async listSegments(
    orgId: string,
    projectKey: string,
    options?: { includeArchived?: boolean; cursor?: string; limit?: unknown } | boolean
  ) {
    const opts =
      typeof options === 'boolean'
        ? { includeArchived: options, cursor: undefined, limit: undefined }
        : options || {};

    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
    });

    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    const limit = parseLimitParam(opts.limit, 50, 100);
    const cursorId = parseUuidCursor(opts.cursor);

    const [segments, candidates] = await Promise.all([
      prisma.segment.findMany({
        where: {
          projectId: project.id,
          archivedAt: opts.includeArchived ? undefined : null,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        ...(cursorId && { cursor: { id: cursorId }, skip: 1 }),
      }),
      this.findSegmentCandidateConfigs(prisma, project.id),
    ]);

    const hasMore = segments.length > limit;
    const pageRows = hasMore ? segments.slice(0, limit) : segments;
    const nextCursor = hasMore ? pageRows[pageRows.length - 1]!.id : null;

    const refMap = this.collectReferencesBySegment(candidates);

    return {
      items: pageRows.map((s) => ({
        id: s.id,
        key: s.key,
        name: s.name,
        description: s.description,
        includedKeys: s.includedKeys,
        excludedKeys: s.excludedKeys,
        rules: s.rules,
        version: s.version,
        archivedAt: s.archivedAt?.toISOString() || null,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
        usedByFlags: refMap.get(s.key) || [],
      })),
      nextCursor,
    };
  }

  public async getSegment(orgId: string, projectKey: string, segmentKey: string) {
    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
    });
    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    const segment = await prisma.segment.findUnique({
      where: { projectId_key: { projectId: project.id, key: segmentKey } },
    });
    if (!segment) {
      throw new NotFoundError(`Segment '${segmentKey}' not found`);
    }

    const candidates = await this.findSegmentCandidateConfigs(prisma, project.id);
    const refMap = this.collectReferencesBySegment(candidates, segment.key);

    return {
      id: segment.id,
      key: segment.key,
      name: segment.name,
      description: segment.description,
      includedKeys: segment.includedKeys,
      excludedKeys: segment.excludedKeys,
      rules: segment.rules,
      version: segment.version,
      archivedAt: segment.archivedAt?.toISOString() || null,
      createdAt: segment.createdAt.toISOString(),
      updatedAt: segment.updatedAt.toISOString(),
      usedByFlags: refMap.get(segment.key) || [],
    };
  }

  public async createSegment(
    orgId: string,
    projectKey: string,
    input: SegmentInput,
    actorId: string,
    reqId?: string
  ) {
    const validated = SegmentInputSchema.parse(input);
    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
      include: { environments: true },
    });

    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    const existing = await prisma.segment.findUnique({
      where: { projectId_key: { projectId: project.id, key: validated.key } },
    });
    if (existing) {
      throw new ConflictError(`Segment '${validated.key}' already exists in project '${projectKey}'`);
    }

    const segment = await prisma.$transaction(async (tx) => {
      const created = await tx.segment.create({
        data: {
          projectId: project.id,
          key: validated.key,
          name: validated.name.trim(),
          description: validated.description,
          includedKeys: validated.includedKeys,
          excludedKeys: validated.excludedKeys,
          rules: validated.rules as any,
          createdBy: actorId,
        },
      });

      await tx.$executeRaw`
        UPDATE environments
        SET snapshot_version = snapshot_version + 1
        WHERE project_id = ${project.id}::uuid;
      `;

      await auditService.record(tx, {
        orgId,
        projectId: project.id,
        actorUserId: actorId,
        action: 'segment.created',
        entityType: 'segment',
        entityId: created.id,
        after: {
          key: created.key,
          name: created.name,
          includedKeys: created.includedKeys,
          excludedKeys: created.excludedKeys,
          rules: created.rules,
        },
        requestId: reqId,
      });

      return created;
    });

    for (const env of project.environments) {
      invalidateSnapshotCache(env.id);
    }

    return segment;
  }

  public async updateSegment(
    orgId: string,
    projectKey: string,
    segmentKey: string,
    input: {
      expectedVersion: number;
      name?: string;
      description?: string;
      includedKeys?: string[];
      excludedKeys?: string[];
      rules?: SegmentInput['rules'];
      archived?: boolean;
    },
    actorId: string,
    reqId?: string
  ) {
    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
      include: { environments: true },
    });

    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    const existing = await prisma.segment.findUnique({
      where: { projectId_key: { projectId: project.id, key: segmentKey } },
    });
    if (!existing) {
      throw new NotFoundError(`Segment '${segmentKey}' not found`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM segments WHERE id = ${existing.id}::uuid FOR UPDATE;`;

      const fresh = await tx.segment.findUniqueOrThrow({ where: { id: existing.id } });
      if (fresh.version !== input.expectedVersion) {
        throw new ConflictError('Segment was modified concurrently', 'VERSION_CONFLICT', fresh.version, fresh);
      }

      const affectsEvaluation =
        input.includedKeys !== undefined ||
        input.excludedKeys !== undefined ||
        input.rules !== undefined ||
        input.archived !== undefined;
      if (affectsEvaluation) {
        await assertSegmentMutationAuthorizedInTx(tx, {
          orgId,
          projectId: project.id,
          segmentKey,
          actorId,
        });
      }

      if (input.archived === true) {
        const candidates = await this.findSegmentCandidateConfigs(tx, project.id);
        const refs = this.collectReferencesBySegment(candidates, segmentKey).get(segmentKey) || [];
        if (refs.length > 0) {
          throw new ValidationError('Cannot archive segment while active flags reference it', {
            usedByFlags: refs,
          });
        }
      }

      const next = await tx.segment.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined && { name: input.name.trim() }),
          ...(input.description !== undefined && { description: input.description }),
          ...(input.includedKeys !== undefined && { includedKeys: input.includedKeys }),
          ...(input.excludedKeys !== undefined && { excludedKeys: input.excludedKeys }),
          ...(input.rules !== undefined && { rules: input.rules as any }),
          ...(input.archived !== undefined && { archivedAt: input.archived ? new Date() : null }),
          version: { increment: 1 },
        },
      });

      await tx.$executeRaw`
        UPDATE environments
        SET snapshot_version = snapshot_version + 1
        WHERE project_id = ${project.id}::uuid;
      `;

      await auditService.record(tx, {
        orgId,
        projectId: project.id,
        actorUserId: actorId,
        action: input.archived ? 'segment.archived' : 'segment.updated',
        entityType: 'segment',
        entityId: existing.id,
        before: {
          name: fresh.name,
          includedKeys: fresh.includedKeys,
          excludedKeys: fresh.excludedKeys,
          rules: fresh.rules,
          version: fresh.version,
          archivedAt: fresh.archivedAt,
        },
        after: {
          name: next.name,
          includedKeys: next.includedKeys,
          excludedKeys: next.excludedKeys,
          rules: next.rules,
          version: next.version,
          archivedAt: next.archivedAt,
        },
        requestId: reqId,
      });

      return next;
    });

    for (const env of project.environments) {
      invalidateSnapshotCache(env.id);
    }

    return updated;
  }
}

export const segmentsService = new SegmentsService();
