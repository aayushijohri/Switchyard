import { z } from 'zod';
import { prisma } from '../../lib/db.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { parseLimitParam, parseUuidCursor } from '../../lib/pagination.js';
import { auditService } from '../audit/audit.service.js';
import { assertEnvironmentMutationAuthorizedInTx } from '../approvals/approvalPolicy.js';
import { flagsService } from '../flags/flags.service.js';
import { invalidateSnapshotCache } from '../sdk/snapshotCache.js';
import { FlagEnvironmentConfigSchema } from '@switchyard/eval-core';

function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const CreateScheduleSchema = z
  .object({
    flagKey: z.string().min(1),
    envKey: z.string().min(1),
    actionType: z.enum(['toggle', 'config_update']).default('toggle'),
    proposedEnabled: z.boolean(),
    proposedConfig: FlagEnvironmentConfigSchema.optional(),
    expectedVersion: z.number().int().min(1).optional(),
    scheduledAt: z.string().datetime('scheduledAt must be a valid ISO-8601 UTC timestamp'),
    timezone: z.string().min(1).max(64).refine(isValidTimezone, 'Invalid IANA timezone').default('UTC'),
    comment: z.string().max(300).optional(),
  })
  .refine(
    (data) => data.actionType !== 'config_update' || data.proposedConfig !== undefined,
    { message: 'proposedConfig is required when actionType is config_update', path: ['proposedConfig'] }
  );

export const UpdateScheduleSchema = z
  .object({
    actionType: z.enum(['toggle', 'config_update']).optional(),
    proposedEnabled: z.boolean().optional(),
    proposedConfig: FlagEnvironmentConfigSchema.nullable().optional(),
    expectedVersion: z.number().int().min(1).optional(),
    scheduledAt: z.string().datetime().optional(),
    timezone: z.string().min(1).max(64).refine(isValidTimezone, 'Invalid IANA timezone').optional(),
    comment: z.string().max(300).optional(),
  })
  .refine(
    (data) => data.actionType !== 'config_update' || data.proposedConfig !== undefined,
    { message: 'proposedConfig is required when switching actionType to config_update', path: ['proposedConfig'] }
  );

export const MAX_EXECUTION_ATTEMPTS = 3;

export class SchedulesService {
  public async listSchedules(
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

    const items = await prisma.scheduledChange.findMany({
      where: {
        orgId,
        projectId: project.id,
        ...(options.status && { status: options.status }),
        ...(options.flagKey && { flag: { key: options.flagKey } }),
        ...(options.envKey && { environment: { key: options.envKey } }),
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

    const hasMore = items.length > limit;
    const pageRows = hasMore ? items.slice(0, limit) : items;
    const nextCursor = hasMore ? pageRows[pageRows.length - 1]!.id : null;

    return {
      items: pageRows.map((s) => ({
        id: s.id,
        flagKey: s.flag.key,
        flagName: s.flag.name,
        envKey: s.environment.key,
        envName: s.environment.name,
        actionType: s.actionType,
        proposedEnabled: s.proposedEnabled,
        proposedConfig: s.proposedConfig,
        expectedVersion: s.expectedVersion,
        scheduledAt: s.scheduledAt.toISOString(),
        timezone: s.timezone,
        status: s.status,
        comment: s.comment,
        executionAttempts: s.executionAttempts,
        nextAttemptAt: s.nextAttemptAt?.toISOString() || null,
        lastError: s.lastError,
        appliedVersion: s.appliedVersion,
        executedAt: s.executedAt?.toISOString() || null,
        creator: s.creator,
        createdAt: s.createdAt.toISOString(),
      })),
      nextCursor,
    };
  }

  public async createSchedule(
    orgId: string,
    projectKey: string,
    input: z.infer<typeof CreateScheduleSchema>,
    actorId: string,
    reqId?: string
  ) {
    const scheduledDate = new Date(input.scheduledAt);
    if (scheduledDate.getTime() < Date.now() - 5000) {
      throw new ValidationError('scheduledAt must be in the future');
    }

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

    const created = await prisma.$transaction(async (tx) => {
      await assertEnvironmentMutationAuthorizedInTx(tx, {
        environmentId: configRow.environmentId,
      });

      const currentCfg = await tx.flagEnvironmentConfig.findUniqueOrThrow({
        where: { id: configRow.id },
      });

      if (input.expectedVersion !== undefined && input.expectedVersion !== currentCfg.version) {
        throw new ConflictError(
          `Flag configuration changed (expected v${input.expectedVersion}, current v${currentCfg.version})`,
          'VERSION_CONFLICT',
          currentCfg.version
        );
      }

      if (input.actionType === 'config_update' && input.proposedConfig) {
        const flagVariants = (configRow.flag.variants as any[]) || [];
        const validKeys = new Set(flagVariants.map((v) => v.key));
        await flagsService.validateConfigReferencesInTx(
          tx,
          configRow.flag.projectId,
          input.proposedConfig,
          validKeys
        );
      }

      const schedule = await tx.scheduledChange.create({
        data: {
          orgId,
          projectId: configRow.flag.projectId,
          environmentId: configRow.environmentId,
          flagId: configRow.flagId,
          actionType: input.actionType,
          proposedEnabled: input.proposedEnabled,
          proposedConfig: input.proposedConfig ? (input.proposedConfig as any) : null,
          expectedVersion: currentCfg.version,
          scheduledAt: scheduledDate,
          timezone: input.timezone,
          status: 'pending',
          comment: input.comment?.trim(),
          createdBy: actorId,
        },
      });

      await auditService.record(tx, {
        orgId,
        projectId: configRow.flag.projectId,
        environmentId: configRow.environmentId,
        actorUserId: actorId,
        action: 'flag.schedule.created',
        entityType: 'scheduled_change',
        entityId: schedule.id,
        after: {
          flagKey: input.flagKey,
          envKey: input.envKey,
          actionType: schedule.actionType,
          proposedEnabled: schedule.proposedEnabled,
          proposedConfig: schedule.proposedConfig,
          expectedVersion: schedule.expectedVersion,
          scheduledAt: schedule.scheduledAt.toISOString(),
          timezone: schedule.timezone,
        },
        comment: input.comment,
        requestId: reqId,
      });

      return schedule;
    });

    return created;
  }

  public async updateSchedule(
    orgId: string,
    projectKey: string,
    scheduleId: string,
    input: z.infer<typeof UpdateScheduleSchema>,
    actorId: string,
    reqId?: string
  ) {
    const existing = await prisma.scheduledChange.findFirst({
      where: {
        id: scheduleId,
        orgId,
        project: { key: projectKey, archivedAt: null },
      },
      include: { flag: true, environment: true },
    });

    if (!existing) {
      throw new NotFoundError('Scheduled change not found');
    }

    if (input.scheduledAt && new Date(input.scheduledAt).getTime() < Date.now() - 5000) {
      throw new ValidationError('scheduledAt must be in the future');
    }

    return await prisma.$transaction(async (tx) => {
      await assertEnvironmentMutationAuthorizedInTx(tx, {
        environmentId: existing.environmentId,
      });

      await tx.$executeRaw`SELECT id FROM scheduled_changes WHERE id = ${scheduleId}::uuid FOR UPDATE;`;
      const fresh = await tx.scheduledChange.findUniqueOrThrow({ where: { id: scheduleId } });
      if (fresh.status !== 'pending') {
        throw new ConflictError(`Cannot edit schedule in status '${fresh.status}'`);
      }

      const currentCfg = await tx.flagEnvironmentConfig.findUnique({
        where: {
          flagId_environmentId: {
            flagId: existing.flagId,
            environmentId: existing.environmentId,
          },
        },
      });
      if (!currentCfg) {
        throw new NotFoundError('Target flag environment configuration not found');
      }
      if (input.expectedVersion !== undefined && input.expectedVersion !== currentCfg.version) {
        throw new ConflictError(
          `Flag configuration changed (expected v${input.expectedVersion}, current v${currentCfg.version})`,
          'VERSION_CONFLICT',
          currentCfg.version
        );
      }

      const nextActionType = input.actionType ?? fresh.actionType;
      const nextProposedConfig =
        nextActionType === 'toggle'
          ? null
          : input.proposedConfig !== undefined
          ? input.proposedConfig
          : (fresh.proposedConfig as any);

      if (nextActionType === 'config_update') {
        if (!nextProposedConfig) {
          throw new ValidationError('proposedConfig is required when actionType is config_update');
        }
        const validatedCfg = FlagEnvironmentConfigSchema.parse(nextProposedConfig);
        const flagVariants = (existing.flag.variants as any[]) || [];
        const validKeys = new Set(flagVariants.map((v) => v.key));
        await flagsService.validateConfigReferencesInTx(tx, existing.projectId, validatedCfg, validKeys);
      }

      const updated = await tx.scheduledChange.update({
        where: { id: scheduleId },
        data: {
          actionType: nextActionType,
          ...(input.proposedEnabled !== undefined && { proposedEnabled: input.proposedEnabled }),
          ...(nextActionType === 'toggle'
            ? { proposedConfig: null as any }
            : input.proposedConfig !== undefined && { proposedConfig: input.proposedConfig as any }),
          ...(input.expectedVersion !== undefined && { expectedVersion: input.expectedVersion }),
          ...(input.scheduledAt !== undefined && { scheduledAt: new Date(input.scheduledAt) }),
          ...(input.timezone !== undefined && { timezone: input.timezone }),
          ...(input.comment !== undefined && { comment: input.comment }),
        },
      });

      await auditService.record(tx, {
        orgId,
        projectId: existing.projectId,
        environmentId: existing.environmentId,
        actorUserId: actorId,
        action: 'flag.schedule.updated',
        entityType: 'scheduled_change',
        entityId: scheduleId,
        before: {
          actionType: fresh.actionType,
          proposedEnabled: fresh.proposedEnabled,
          proposedConfig: fresh.proposedConfig,
          scheduledAt: fresh.scheduledAt.toISOString(),
          timezone: fresh.timezone,
        },
        after: {
          actionType: updated.actionType,
          proposedEnabled: updated.proposedEnabled,
          proposedConfig: updated.proposedConfig,
          scheduledAt: updated.scheduledAt.toISOString(),
          timezone: updated.timezone,
        },
        requestId: reqId,
      });

      return updated;
    });
  }

  public async cancelSchedule(
    orgId: string,
    projectKey: string,
    scheduleId: string,
    actorId: string,
    reqId?: string
  ) {
    const existing = await prisma.scheduledChange.findFirst({
      where: {
        id: scheduleId,
        orgId,
        project: { key: projectKey, archivedAt: null },
      },
    });
    if (!existing) {
      throw new NotFoundError('Scheduled change not found');
    }

    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM scheduled_changes WHERE id = ${scheduleId}::uuid FOR UPDATE;`;
      const fresh = await tx.scheduledChange.findUniqueOrThrow({ where: { id: scheduleId } });
      if (fresh.status !== 'pending') {
        throw new ConflictError(`Cannot cancel schedule in status '${fresh.status}'`);
      }

      const cancelled = await tx.scheduledChange.update({
        where: { id: scheduleId },
        data: { status: 'cancelled' },
      });

      await auditService.record(tx, {
        orgId,
        projectId: fresh.projectId,
        environmentId: fresh.environmentId,
        actorUserId: actorId,
        action: 'flag.schedule.cancelled',
        entityType: 'scheduled_change',
        entityId: scheduleId,
        before: { status: 'pending' },
        after: { status: 'cancelled' },
        requestId: reqId,
      });

      return cancelled;
    });
  }

  /**
   * Atomically records a failed execution attempt for a pending schedule inside a row-locked
   * transaction so concurrent workers that already completed the schedule can never overwrite
   * `status = 'completed'` with `'failed'`.
   */
  public async recordFailureIfPending(scheduleId: string, err: unknown): Promise<void> {
    const msg = err instanceof Error ? err.message : String(err);
    const isPermanent =
      err instanceof ValidationError ||
      err instanceof ConflictError ||
      err instanceof ForbiddenError ||
      err instanceof NotFoundError;

    // Exponential backoff (5s, 10s, 20s... capped at 5m) with up to 20% jitter
    const backoffSeconds = Math.min(5 * Math.pow(2, 1), 300);

    await prisma.$transaction(async (tx) => {
      const existingRow = await tx.scheduledChange.findUnique({
        where: { id: scheduleId },
        select: { executionAttempts: true },
      });
      const attemptNum = (existingRow?.executionAttempts ?? 0) + 1;
      const baseDelayMs = Math.min(5000 * Math.pow(2, Math.max(attemptNum - 1, 0)), 300_000);
      const jitterMs = Math.round(Math.random() * Math.min(1000, baseDelayMs * 0.2));
      const nextAttemptAt = new Date(Date.now() + Math.max(backoffSeconds * 1000, baseDelayMs + jitterMs));

      const updatedRows = await tx.$queryRaw<
        Array<{
          id: string;
          org_id: string;
          project_id: string;
          environment_id: string;
          created_by: string;
          status: string;
          execution_attempts: number;
          next_attempt_at: Date | null;
        }>
      >`
        UPDATE scheduled_changes
        SET execution_attempts = execution_attempts + 1,
            last_error = ${msg.slice(0, 500)},
            next_attempt_at = CASE
              WHEN (${isPermanent}::boolean OR execution_attempts + 1 >= ${MAX_EXECUTION_ATTEMPTS}) THEN NULL
              ELSE ${nextAttemptAt}
            END,
            status = CASE
              WHEN (${isPermanent}::boolean OR execution_attempts + 1 >= ${MAX_EXECUTION_ATTEMPTS}) THEN 'failed'
              ELSE 'pending'
            END,
            updated_at = NOW()
        WHERE id = ${scheduleId}::uuid AND status = 'pending'
        RETURNING id, org_id, project_id, environment_id, created_by, status, execution_attempts, next_attempt_at;
      `;

      if (updatedRows.length > 0 && updatedRows[0]!.status === 'failed') {
        const row = updatedRows[0]!;
        await auditService.record(tx, {
          orgId: row.org_id,
          projectId: row.project_id,
          environmentId: row.environment_id,
          actorUserId: row.created_by,
          action: 'flag.schedule.failed',
          entityType: 'scheduled_change',
          entityId: row.id,
          after: {
            status: 'failed',
            permanent: isPermanent,
            attempts: row.execution_attempts,
            lastError: msg.slice(0, 500),
          },
        });
      }
    });
  }

  /**
   * Executes a single due scheduled change using PostgreSQL row locking (`FOR UPDATE SKIP LOCKED`)
   * and conditional status transitions so multiple workers/instances or retries remain idempotent.
   */
  public async executeOneDueSchedule(): Promise<'executed' | 'failed' | 'none'> {
    let envIdToInvalidate: string | null = null;
    let claimedId: string | null = null;

    try {
      const outcome = await prisma.$transaction(async (tx) => {
        const claimed = await tx.$queryRaw<
          Array<{
            id: string;
            org_id: string;
            project_id: string;
            environment_id: string;
            flag_id: string;
            action_type: string;
            proposed_enabled: boolean;
            proposed_config: unknown;
            expected_version: number | null;
            comment: string | null;
            execution_attempts: number;
            created_by: string;
          }>
        >`
          SELECT id, org_id, project_id, environment_id, flag_id, action_type,
                 proposed_enabled, proposed_config, expected_version, comment, execution_attempts, created_by
          FROM scheduled_changes
          WHERE status = 'pending'
            AND scheduled_at <= NOW()
            AND (next_attempt_at IS NULL OR next_attempt_at <= NOW())
          ORDER BY scheduled_at ASC, id ASC
          FOR UPDATE SKIP LOCKED
          LIMIT 1;
        `;

        if (claimed.length === 0) {
          return 'none' as const;
        }

        const row = claimed[0]!;
        claimedId = row.id;

        const env = await tx.environment.findUnique({ where: { id: row.environment_id } });
        const configRow = await tx.flagEnvironmentConfig.findUnique({
          where: {
            flagId_environmentId: {
              flagId: row.flag_id,
              environmentId: row.environment_id,
            },
          },
        });

        if (!env || !configRow) {
          const failedUpdate = await tx.scheduledChange.updateMany({
            where: { id: row.id, status: 'pending' },
            data: {
              status: 'failed',
              executionAttempts: row.execution_attempts + 1,
              lastError: 'Target flag or environment no longer exists',
            },
          });
          if (failedUpdate.count > 0) {
            await auditService.record(tx, {
              orgId: row.org_id,
              projectId: row.project_id,
              environmentId: row.environment_id,
              actorUserId: row.created_by,
              action: 'flag.schedule.failed',
              entityType: 'scheduled_change',
              entityId: row.id,
              before: { status: 'pending' },
              after: {
                status: 'failed',
                reason: 'TARGET_NOT_FOUND',
                lastError: 'Target flag or environment no longer exists',
              },
            });
          }
          return 'failed' as const;
        }

        if (env.requireApproval) {
          await tx.scheduledChange.updateMany({
            where: { id: row.id, status: 'pending' },
            data: {
              status: 'failed',
              executionAttempts: row.execution_attempts + 1,
              lastError: 'Blocked by environment approval requirement policy',
            },
          });
          await auditService.record(tx, {
            orgId: row.org_id,
            projectId: row.project_id,
            environmentId: row.environment_id,
            actorUserId: row.created_by,
            action: 'flag.schedule.failed',
            entityType: 'scheduled_change',
            entityId: row.id,
            after: { reason: 'APPROVAL_REQUIRED' },
          });
          return 'failed' as const;
        }

        if (row.expected_version !== null && configRow.version !== row.expected_version) {
          const conflictMsg = `Configuration conflict: expected v${row.expected_version}, but current configuration is v${configRow.version}`;
          const conflictUpdate = await tx.scheduledChange.updateMany({
            where: { id: row.id, status: 'pending' },
            data: {
              status: 'failed',
              executionAttempts: row.execution_attempts + 1,
              lastError: conflictMsg,
            },
          });
          if (conflictUpdate.count > 0) {
            await auditService.record(tx, {
              orgId: row.org_id,
              projectId: row.project_id,
              environmentId: row.environment_id,
              actorUserId: row.created_by,
              action: 'flag.schedule.conflicted',
              entityType: 'scheduled_change',
              entityId: row.id,
              before: { status: 'pending', expectedVersion: row.expected_version },
              after: {
                status: 'failed',
                reason: 'VERSION_CONFLICT',
                expectedVersion: row.expected_version,
                currentVersion: configRow.version,
              },
            });
          }
          return 'failed' as const;
        }

        const targetConfig =
          row.action_type === 'config_update' && row.proposed_config
            ? (row.proposed_config as any)
            : (configRow.config as any);

        const updatedConfig = await flagsService.commitConfigInTx({
          tx,
          orgId: row.org_id,
          projectId: row.project_id,
          flagId: row.flag_id,
          environmentId: row.environment_id,
          configId: configRow.id,
          expectedVersion: row.expected_version ?? configRow.version,
          enabled: row.proposed_enabled,
          config: targetConfig,
          actorId: row.created_by,
          comment: row.comment || 'Scheduled flag change executed automatically',
          auditAction: 'flag.config.updated',
        });

        const completedCount = await tx.scheduledChange.updateMany({
          where: { id: row.id, status: 'pending' },
          data: {
            status: 'completed',
            executedAt: new Date(),
            appliedVersion: updatedConfig.version,
            executionAttempts: row.execution_attempts + 1,
            lastError: null,
          },
        });
        if (completedCount.count === 0) {
          throw new ConflictError('Scheduled change transitioned concurrently');
        }

        await auditService.record(tx, {
          orgId: row.org_id,
          projectId: row.project_id,
          environmentId: row.environment_id,
          actorUserId: row.created_by,
          action: 'flag.schedule.executed',
          entityType: 'scheduled_change',
          entityId: row.id,
          after: {
            appliedVersion: updatedConfig.version,
            enabled: row.proposed_enabled,
            actionType: row.action_type,
          },
        });

        envIdToInvalidate = row.environment_id;
        return 'executed' as const;
      });

      if (envIdToInvalidate) {
        invalidateSnapshotCache(envIdToInvalidate);
      }
      return outcome;
    } catch (err: unknown) {
      logger.error({ err, scheduleId: claimedId }, 'Error executing scheduled flag change');

      if (claimedId) {
        try {
          await this.recordFailureIfPending(claimedId, err);
        } catch (recordErr) {
          logger.error({ err: recordErr, scheduleId: claimedId }, 'Failed to update schedule failure state');
        }
      }
      return 'failed';
    }
  }

  public async runDueSchedules(maxBatch = 20): Promise<{ executed: number; failed: number }> {
    let executed = 0;
    let failed = 0;
    for (let i = 0; i < maxBatch; i++) {
      const outcome = await this.executeOneDueSchedule();
      if (outcome === 'none') break;
      if (outcome === 'executed') executed++;
      else failed++;
    }
    return { executed, failed };
  }
}

export const schedulesService = new SchedulesService();
