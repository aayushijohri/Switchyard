import { z } from 'zod';
import { prisma } from '../../lib/db.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../lib/errors.js';
import { parseLimitParam, parseUuidCursor } from '../../lib/pagination.js';
import { auditService } from '../audit/audit.service.js';
import { flagsService } from '../flags/flags.service.js';
import { invalidateSnapshotCache } from '../sdk/snapshotCache.js';
import { FlagEnvironmentConfigSchema } from '@switchyard/eval-core';

export const CreateApprovalSchema = z.object({
  flagKey: z.string().min(1),
  envKey: z.string().min(1),
  baseVersion: z.number().int().min(1),
  proposedEnabled: z.boolean(),
  proposedConfig: FlagEnvironmentConfigSchema,
  comment: z.string().min(3, 'Change justification comment is required').max(300),
  expiresInHours: z.number().int().min(1).max(720).optional().default(168),
});

export class ApprovalsService {
  /**
   * Idempotently sweeps overdue pending approvals in PostgreSQL (`FOR UPDATE SKIP LOCKED`)
   * and writes an `approval.expired` audit record per expired request inside the same transaction.
   */
  public async expireOverdueRequests(projectId: string, orgId?: string): Promise<number> {
    return await prisma.$transaction(async (tx) => {
      const expiredRows = await tx.$queryRaw<
        Array<{ id: string; org_id: string; project_id: string; environment_id: string; flag_id: string }>
      >`
        UPDATE approval_requests
        SET status = 'expired'
        WHERE id IN (
          SELECT id FROM approval_requests
          WHERE project_id = ${projectId}::uuid
            AND status = 'pending'
            AND expires_at IS NOT NULL
            AND expires_at < NOW()
          FOR UPDATE SKIP LOCKED
        )
        RETURNING id, org_id, project_id, environment_id, flag_id;
      `;

      for (const row of expiredRows) {
        await auditService.record(tx, {
          orgId: orgId || row.org_id,
          projectId: row.project_id,
          environmentId: row.environment_id,
          actorUserId: undefined,
          action: 'approval.expired',
          entityType: 'approval_request',
          entityId: row.id,
          before: { status: 'pending' },
          after: { status: 'expired', reason: 'expired_by_sweep' },
        });
      }

      return expiredRows.length;
    });
  }

  public async listApprovals(
    orgId: string,
    projectKey: string,
    options: { status?: string; flagKey?: string; envKey?: string; cursor?: string; limit?: unknown }
  ) {
    const project = await prisma.project.findUnique({
      where: { orgId_key: { orgId, key: projectKey } },
    });
    if (!project || project.archivedAt !== null) {
      throw new NotFoundError(`Project '${projectKey}' not found`);
    }

    const limit = parseLimitParam(options.limit, 25, 100);
    const cursorId = parseUuidCursor(options.cursor);

    await this.expireOverdueRequests(project.id, orgId);

    const requests = await prisma.approvalRequest.findMany({
      where: {
        orgId,
        projectId: project.id,
        ...(options.status && { status: options.status }),
        ...(options.flagKey && { flag: { key: options.flagKey } }),
        ...(options.envKey && { environment: { key: options.envKey } }),
      },
      include: {
        flag: {
          select: {
            key: true,
            name: true,
            configs: {
              select: { environmentId: true, enabled: true, config: true, version: true },
            },
          },
        },
        environment: { select: { id: true, key: true, name: true, requireSelfApprovalBlock: true } },
        requester: { select: { id: true, name: true, email: true } },
        reviewer: { select: { id: true, name: true, email: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursorId && { cursor: { id: cursorId }, skip: 1 }),
    });

    const hasMore = requests.length > limit;
    const pageRows = hasMore ? requests.slice(0, limit) : requests;
    const nextCursor = hasMore ? pageRows[pageRows.length - 1]!.id : null;

    return {
      items: pageRows.map((r) => {
        const currentCfg = r.flag.configs.find((c) => c.environmentId === r.environmentId);
        return {
          id: r.id,
          status: r.status,
          flagKey: r.flag.key,
          flagName: r.flag.name,
          envKey: r.environment.key,
          envName: r.environment.name,
          requireSelfApprovalBlock: r.environment.requireSelfApprovalBlock,
          baseVersion: r.baseVersion,
          currentVersion: currentCfg?.version ?? r.baseVersion,
          currentEnabled: currentCfg?.enabled ?? false,
          currentConfig: currentCfg?.config ?? null,
          proposedEnabled: r.proposedEnabled,
          proposedConfig: r.proposedConfig,
          comment: r.comment,
          reviewComment: r.reviewComment,
          appliedVersion: r.appliedVersion,
          requester: r.requester,
          reviewer: r.reviewer,
          expiresAt: r.expiresAt?.toISOString() || null,
          reviewedAt: r.reviewedAt?.toISOString() || null,
          appliedAt: r.appliedAt?.toISOString() || null,
          createdAt: r.createdAt.toISOString(),
        };
      }),
      nextCursor,
    };
  }

  public async createApproval(
    orgId: string,
    projectKey: string,
    input: z.infer<typeof CreateApprovalSchema>,
    requesterId: string,
    reqId?: string
  ) {
    const validatedConfig = FlagEnvironmentConfigSchema.parse(input.proposedConfig);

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

    if (configRow.version !== input.baseVersion) {
      throw new ConflictError(
        'Configuration changed since you began editing. Reload before submitting approval.',
        'VERSION_CONFLICT',
        configRow.version
      );
    }

    const expiresAt = new Date(Date.now() + input.expiresInHours * 60 * 60 * 1000);

    const created = await prisma.$transaction(async (tx) => {
      const flagVariants = (configRow.flag.variants as any[]) || [];
      const validVariantKeys = new Set(flagVariants.map((v) => v.key));
      await flagsService.validateConfigReferencesInTx(tx, configRow.flag.projectId, validatedConfig, validVariantKeys);

      const reqRow = await tx.approvalRequest.create({
        data: {
          orgId,
          projectId: configRow.flag.projectId,
          environmentId: configRow.environmentId,
          flagId: configRow.flagId,
          status: 'pending',
          requesterId,
          baseVersion: input.baseVersion,
          proposedEnabled: input.proposedEnabled,
          proposedConfig: validatedConfig as any,
          comment: input.comment.trim(),
          expiresAt,
        },
      });

      await auditService.record(tx, {
        orgId,
        projectId: configRow.flag.projectId,
        environmentId: configRow.environmentId,
        actorUserId: requesterId,
        action: 'approval.requested',
        entityType: 'approval_request',
        entityId: reqRow.id,
        before: { version: configRow.version, enabled: configRow.enabled },
        after: {
          flagKey: input.flagKey,
          envKey: input.envKey,
          baseVersion: input.baseVersion,
          proposedEnabled: input.proposedEnabled,
          proposedConfig: validatedConfig,
        },
        comment: input.comment.trim(),
        requestId: reqId,
      });

      return reqRow;
    });

    return {
      id: created.id,
      status: created.status,
      expiresAt: created.expiresAt?.toISOString() || null,
      createdAt: created.createdAt.toISOString(),
    };
  }

  public async approveRequest(
    orgId: string,
    projectKey: string,
    requestId: string,
    reviewerId: string,
    reviewComment?: string,
    reqId?: string
  ) {
    const reqRecord = await prisma.approvalRequest.findFirst({
      where: {
        id: requestId,
        orgId,
        project: { key: projectKey, archivedAt: null },
      },
      include: { environment: true, flag: true },
    });

    if (!reqRecord) {
      throw new NotFoundError('Approval request not found');
    }

    if (reqRecord.environment.requireSelfApprovalBlock && reqRecord.requesterId === reviewerId) {
      throw new ForbiddenError(
        'Separation of duties policy prevents a requester from approving their own change',
        'SELF_APPROVAL_FORBIDDEN'
      );
    }

    let envIdToInvalidate: string | null = null;

    // Commit expiry + audit BEFORE throwing conflict so the database state is preserved
    const txOutcome = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM approval_requests WHERE id = ${requestId}::uuid FOR UPDATE;`;

      const freshReq = await tx.approvalRequest.findUniqueOrThrow({ where: { id: requestId } });
      if (freshReq.status !== 'pending') {
        return { kind: 'already_terminal' as const, status: freshReq.status };
      }

      if (freshReq.expiresAt && freshReq.expiresAt < new Date()) {
        await tx.approvalRequest.update({
          where: { id: requestId },
          data: { status: 'expired' },
        });
        await auditService.record(tx, {
          orgId,
          projectId: freshReq.projectId,
          environmentId: freshReq.environmentId,
          actorUserId: reviewerId,
          action: 'approval.expired',
          entityType: 'approval_request',
          entityId: requestId,
          before: { status: 'pending' },
          after: { status: 'expired', reason: 'expired_on_review' },
          requestId: reqId,
        });
        return { kind: 'expired' as const };
      }

      const configRow = await tx.flagEnvironmentConfig.findUnique({
        where: {
          flagId_environmentId: {
            flagId: freshReq.flagId,
            environmentId: freshReq.environmentId,
          },
        },
      });
      if (!configRow) {
        throw new NotFoundError('Target flag environment configuration not found');
      }

      if (configRow.version !== freshReq.baseVersion) {
        throw new ConflictError(
          `Approval request is stale (targets v${freshReq.baseVersion}, but current configuration is v${configRow.version})`,
          'VERSION_CONFLICT',
          configRow.version,
          { version: configRow.version, enabled: configRow.enabled, config: configRow.config }
        );
      }

      const appliedConfig = await flagsService.commitConfigInTx({
        tx,
        orgId,
        projectId: freshReq.projectId,
        flagId: freshReq.flagId,
        environmentId: freshReq.environmentId,
        configId: configRow.id,
        expectedVersion: freshReq.baseVersion,
        enabled: freshReq.proposedEnabled,
        config: freshReq.proposedConfig as any,
        actorId: reviewerId,
        comment: `Approved change (${freshReq.comment || 'no comment'})${reviewComment ? ` — Reviewer: ${reviewComment}` : ''}`,
        reqId,
        auditAction: 'flag.config.updated',
        approvalRequestId: requestId,
      });

      envIdToInvalidate = freshReq.environmentId;

      const updatedReq = await tx.approvalRequest.update({
        where: { id: requestId },
        data: {
          status: 'applied',
          reviewerId,
          reviewComment: reviewComment?.trim() || null,
          reviewedAt: new Date(),
          appliedAt: new Date(),
          appliedVersion: appliedConfig.version,
        },
      });

      await auditService.record(tx, {
        orgId,
        projectId: freshReq.projectId,
        environmentId: freshReq.environmentId,
        actorUserId: reviewerId,
        action: 'approval.approved',
        entityType: 'approval_request',
        entityId: requestId,
        before: { status: 'pending' },
        after: { status: 'applied', appliedVersion: appliedConfig.version, requesterId: freshReq.requesterId },
        comment: reviewComment,
        requestId: reqId,
      });

      return { kind: 'applied' as const, record: updatedReq };
    });

    if (txOutcome.kind === 'expired') {
      throw new ConflictError('Approval request has expired', 'APPROVAL_EXPIRED');
    }
    if (txOutcome.kind === 'already_terminal') {
      if (txOutcome.status === 'expired') {
        throw new ConflictError('Approval request has expired', 'APPROVAL_EXPIRED');
      }
      throw new ConflictError(`Approval request is already '${txOutcome.status}'`);
    }

    if (envIdToInvalidate) {
      invalidateSnapshotCache(envIdToInvalidate);
    }

    return txOutcome.record;
  }

  public async rejectRequest(
    orgId: string,
    projectKey: string,
    requestId: string,
    reviewerId: string,
    reviewComment?: string,
    reqId?: string
  ) {
    const reqRecord = await prisma.approvalRequest.findFirst({
      where: {
        id: requestId,
        orgId,
        project: { key: projectKey, archivedAt: null },
      },
    });
    if (!reqRecord) {
      throw new NotFoundError('Approval request not found');
    }

    let envIdToReject = '';
    const txOutcome = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM approval_requests WHERE id = ${requestId}::uuid FOR UPDATE;`;
      const fresh = await tx.approvalRequest.findUniqueOrThrow({ where: { id: requestId } });
      if (fresh.status !== 'pending') {
        return { kind: 'already_terminal' as const, status: fresh.status };
      }

      if (fresh.expiresAt && fresh.expiresAt < new Date()) {
        await tx.approvalRequest.update({
          where: { id: requestId },
          data: { status: 'expired' },
        });
        await auditService.record(tx, {
          orgId,
          projectId: fresh.projectId,
          environmentId: fresh.environmentId,
          actorUserId: reviewerId,
          action: 'approval.expired',
          entityType: 'approval_request',
          entityId: requestId,
          before: { status: 'pending' },
          after: { status: 'expired', expiredAt: new Date().toISOString() },
          requestId: reqId,
        });
        return { kind: 'expired' as const };
      }

      envIdToReject = fresh.environmentId;
      const updated = await tx.approvalRequest.update({
        where: { id: requestId },
        data: {
          status: 'rejected',
          reviewerId,
          reviewComment: reviewComment?.trim() || null,
          reviewedAt: new Date(),
        },
      });

      await auditService.record(tx, {
        orgId,
        projectId: fresh.projectId,
        environmentId: fresh.environmentId,
        actorUserId: reviewerId,
        action: 'approval.rejected',
        entityType: 'approval_request',
        entityId: requestId,
        before: { status: 'pending' },
        after: { status: 'rejected' },
        comment: reviewComment,
        requestId: reqId,
      });

      return { kind: 'rejected' as const, record: updated };
    });

    if (txOutcome.kind === 'expired') {
      throw new ConflictError('Approval request has expired', 'APPROVAL_EXPIRED');
    }
    if (txOutcome.kind === 'already_terminal') {
      if (txOutcome.status === 'expired') {
        throw new ConflictError('Approval request has expired', 'APPROVAL_EXPIRED');
      }
      throw new ConflictError(`Cannot reject approval request in status '${txOutcome.status}'`);
    }

    void envIdToReject;
    return txOutcome.record;
  }

  public async cancelRequest(
    orgId: string,
    projectKey: string,
    requestId: string,
    actorId: string,
    userRole: string,
    reqId?: string
  ) {
    const reqRecord = await prisma.approvalRequest.findFirst({
      where: {
        id: requestId,
        orgId,
        project: { key: projectKey, archivedAt: null },
      },
    });
    if (!reqRecord) {
      throw new NotFoundError('Approval request not found');
    }

    if (reqRecord.requesterId !== actorId && userRole !== 'owner') {
      throw new ForbiddenError('Only the requester or an organization owner can cancel this request');
    }

    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM approval_requests WHERE id = ${requestId}::uuid FOR UPDATE;`;
      const fresh = await tx.approvalRequest.findUniqueOrThrow({ where: { id: requestId } });
      if (fresh.status !== 'pending') {
        throw new ConflictError(`Cannot cancel approval request in status '${fresh.status}'`);
      }

      const updated = await tx.approvalRequest.update({
        where: { id: requestId },
        data: { status: 'cancelled' },
      });

      await auditService.record(tx, {
        orgId,
        projectId: fresh.projectId,
        environmentId: fresh.environmentId,
        actorUserId: actorId,
        action: 'approval.cancelled',
        entityType: 'approval_request',
        entityId: requestId,
        before: { status: 'pending' },
        after: { status: 'cancelled' },
        requestId: reqId,
      });

      return updated;
    });
  }
}

export const approvalsService = new ApprovalsService();
