import { Prisma } from '@prisma/client';
import { ForbiddenError, ValidationError } from '../../lib/errors.js';
import { hasAdminOrOwnerRole } from '../../lib/rbac.js';
import { FlagEnvironmentConfigInput } from '@switchyard/eval-core';

export async function resolveActorRoleInTx(
  tx: Prisma.TransactionClient,
  orgId: string,
  actorId: string | null,
  providedRole?: string
): Promise<string | null> {
  if (providedRole) return providedRole;
  if (!actorId) return null;
  const membership = await tx.membership.findUnique({
    where: { userId_orgId: { userId: actorId, orgId } },
    select: { role: true },
  });
  return membership?.role ?? null;
}

/**
 * Enforces environment change-approval policy inside the mutating database transaction
 * after locking the target environment row (`FOR SHARE`) to prevent TOCTOU bypasses.
 */
export async function assertEnvironmentMutationAuthorizedInTx(
  tx: Prisma.TransactionClient,
  params: {
    environmentId: string;
    approvalRequestId?: string;
    systemActor?: string;
    emergencyDisable?: {
      orgId: string;
      actorId: string;
      enabled: boolean;
      configUnchanged: boolean;
      reason?: string;
    };
  }
): Promise<{ approvalBypassed: boolean }> {
  await tx.$executeRaw`SELECT id FROM environments WHERE id = ${params.environmentId}::uuid FOR SHARE;`;

  const env = await tx.environment.findUnique({
    where: { id: params.environmentId },
    select: { key: true, requireApproval: true },
  });
  if (!env || !env.requireApproval) {
    return { approvalBypassed: false };
  }

  if (params.systemActor === 'rollout_guardrail') {
    return { approvalBypassed: false };
  }

  if (params.emergencyDisable) {
    const { orgId, actorId, enabled, configUnchanged, reason } = params.emergencyDisable;
    if (enabled !== false || !configUnchanged) {
      throw new ForbiddenError(
        'Emergency break-glass bypass is strictly restricted to disabling an active flag without altering rules or rollouts',
        'APPROVAL_REQUIRED'
      );
    }

    const actorRole = await resolveActorRoleInTx(tx, orgId, actorId);
    if (actorRole !== 'owner') {
      throw new ForbiddenError(
        'Emergency kill-switch bypass in approval-protected environments is restricted to organization owners',
        'APPROVAL_REQUIRED'
      );
    }

    if (!reason || reason.trim().length < 5) {
      throw new ValidationError(
        'Emergency break-glass disable requires an audit reason of at least 5 characters'
      );
    }

    return { approvalBypassed: true };
  }

  if (params.approvalRequestId) {
    const req = await tx.approvalRequest.findFirst({
      where: {
        id: params.approvalRequestId,
        environmentId: params.environmentId,
        status: 'pending',
      },
      select: { id: true, expiresAt: true },
    });
    if (req && (!req.expiresAt || req.expiresAt >= new Date())) {
      return { approvalBypassed: false };
    }
  }

  throw new ForbiddenError(
    `Environment '${env.key}' requires production change approval. Submit an approval request instead.`,
    'APPROVAL_REQUIRED'
  );
}

/**
 * Enforces approval governance for project-wide flag mutations that affect served evaluation
 * (`variants` edits, `archived` state changes) when any environment enforces approval policy.
 * Owners and admins retain administrative exemption; editors and viewers are blocked.
 */
export async function assertProtectedFlagMutationAuthorizedInTx(
  tx: Prisma.TransactionClient,
  params: {
    orgId: string;
    projectId: string;
    actorId: string;
    actorRole?: string;
    mutationLabel: string;
  }
): Promise<void> {
  await tx.$executeRaw`SELECT id FROM environments WHERE project_id = ${params.projectId}::uuid FOR SHARE;`;

  const protectedEnv = await tx.environment.findFirst({
    where: { projectId: params.projectId, requireApproval: true },
    select: { key: true },
  });
  if (!protectedEnv) {
    return;
  }

  const role = await resolveActorRoleInTx(tx, params.orgId, params.actorId, params.actorRole);
  if (hasAdminOrOwnerRole(role)) {
    return;
  }

  throw new ForbiddenError(
    `Cannot ${params.mutationLabel} while environment '${protectedEnv.key}' requires approval (requires owner/admin privilege)`,
    'APPROVAL_REQUIRED'
  );
}

/**
 * Enforces approval governance on segment edits/archiving whenever any active flag configuration
 * in an approval-protected environment references the segment.
 * Owners and admins retain administrative exemption; editors and viewers are blocked.
 */
export async function assertSegmentMutationAuthorizedInTx(
  tx: Prisma.TransactionClient,
  params: {
    orgId: string;
    projectId: string;
    segmentKey: string;
    actorId: string;
    actorRole?: string;
  }
): Promise<void> {
  await tx.$executeRaw`SELECT id FROM environments WHERE project_id = ${params.projectId}::uuid FOR SHARE;`;

  const candidateRows = await tx.$queryRaw<Array<{ env_key: string; config: unknown }>>`
    SELECT e.key AS env_key, c.config AS config
    FROM flag_environment_configs c
    INNER JOIN flags f ON f.id = c.flag_id
    INNER JOIN environments e ON e.id = c.environment_id
    WHERE f.project_id = ${params.projectId}::uuid
      AND f.archived_at IS NULL
      AND e.require_approval = true
      AND jsonb_path_exists(
        c.config,
        '$.rules[*].clauses[*] ? (@.operator == "segmentMatch" || @.operator == "segmentNotMatch")'
      );
  `;

  let matchingProtectedEnvKey: string | null = null;
  for (const row of candidateRows) {
    const cfg = row.config as FlagEnvironmentConfigInput | null | undefined;
    if (!cfg?.rules) continue;
    for (const rule of cfg.rules) {
      for (const clause of rule.clauses || []) {
        if (
          (clause.operator === 'segmentMatch' || clause.operator === 'segmentNotMatch') &&
          Array.isArray(clause.values) &&
          clause.values.includes(params.segmentKey)
        ) {
          matchingProtectedEnvKey = row.env_key;
          break;
        }
      }
      if (matchingProtectedEnvKey) break;
    }
    if (matchingProtectedEnvKey) break;
  }

  if (!matchingProtectedEnvKey) {
    return;
  }

  const role = await resolveActorRoleInTx(tx, params.orgId, params.actorId, params.actorRole);
  if (hasAdminOrOwnerRole(role)) {
    return;
  }

  throw new ForbiddenError(
    `Segment '${params.segmentKey}' is used in approval-protected environment '${matchingProtectedEnvKey}' (requires owner/admin privilege)`,
    'APPROVAL_REQUIRED'
  );
}

/**
 * Enforces approval governance for API key creation/revocation in approval-protected
 * environments (owner/admin only when requireApproval is enabled).
 */
export async function assertApiKeyMutationAuthorizedInTx(
  tx: Prisma.TransactionClient,
  params: {
    orgId: string;
    environmentId: string;
    actorId: string;
    actorRole?: string;
  }
): Promise<void> {
  await tx.$executeRaw`SELECT id FROM environments WHERE id = ${params.environmentId}::uuid FOR SHARE;`;

  const env = await tx.environment.findUnique({
    where: { id: params.environmentId },
    select: { key: true, requireApproval: true },
  });
  if (!env || !env.requireApproval) {
    return;
  }

  const role = await resolveActorRoleInTx(tx, params.orgId, params.actorId, params.actorRole);
  if (hasAdminOrOwnerRole(role)) {
    return;
  }

  throw new ForbiddenError(
    `Managing API keys in approval-protected environment '${env.key}' requires owner/admin privilege`,
    'APPROVAL_REQUIRED'
  );
}
