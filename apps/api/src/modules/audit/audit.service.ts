import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/db.js';

export interface AuditRecordInput {
  orgId: string;
  projectId?: string;
  environmentId?: string;
  actorUserId?: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  comment?: string;
  requestId?: string;
}

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'accesstoken',
  'refreshtoken',
  'token',
  'tokenhash',
  'keyhash',
  'secret',
  'clientsecret',
  'apikey',
  'privatekey',
  'authorization',
  'authheader',
  'cookie',
  'setcookie',
  'bearer',
  'jwt',
  'credential',
  'credentials',
]);

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_]/g, '');
  if (REDACTED_KEYS.has(normalized)) return true;
  if (
    normalized.endsWith('secret') ||
    normalized.endsWith('password') ||
    normalized.endsWith('passwordhash') ||
    normalized.endsWith('accesstoken') ||
    normalized.endsWith('refreshtoken') ||
    normalized.endsWith('tokenhash') ||
    normalized.endsWith('keyhash') ||
    normalized.endsWith('apikey') ||
    normalized.endsWith('privatekey')
  ) {
    return true;
  }
  return false;
}

/**
 * Sanitizes JSON values so credentials and secrets are never persisted in audit logs,
 * while accurately preserving Dates, BigInts, booleans (`false`), numbers (`0`), strings (`""`), and `null`.
 */
export function sanitizeAuditData(data: unknown, seen = new WeakSet<object>()): unknown {
  if (data === null || data === undefined) return data;
  if (data instanceof Date) return data.toISOString();
  if (typeof data === 'bigint') return data.toString();
  if (typeof data !== 'object') return data;

  if (seen.has(data)) {
    return '[CIRCULAR]';
  }
  seen.add(data);

  if (Array.isArray(data)) {
    return data.map((item) => sanitizeAuditData(item, seen));
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (isSensitiveKey(key)) {
      sanitized[key] = '[REDACTED]';
    } else if (value === undefined) {
      continue;
    } else {
      sanitized[key] = sanitizeAuditData(value, seen);
    }
  }

  return sanitized;
}

export class AuditService {
  /**
   * Records an audit log inside an ongoing database transaction.
   */
  public async record(tx: Prisma.TransactionClient, input: AuditRecordInput): Promise<void> {
    const cleanBefore =
      input.before !== undefined && input.before !== null
        ? (sanitizeAuditData(input.before) as Prisma.InputJsonValue)
        : Prisma.JsonNull;

    const cleanAfter =
      input.after !== undefined && input.after !== null
        ? (sanitizeAuditData(input.after) as Prisma.InputJsonValue)
        : Prisma.JsonNull;

    await tx.auditLog.create({
      data: {
        orgId: input.orgId,
        projectId: input.projectId,
        environmentId: input.environmentId,
        actorUserId: input.actorUserId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        before: cleanBefore,
        after: cleanAfter,
        comment: input.comment,
        requestId: input.requestId,
      },
    });
  }

  /**
   * Queries audit logs with filtering and cursor pagination.
   */
  public async query(
    orgId: string,
    filters: {
      projectId?: string;
      environmentId?: string;
      actorUserId?: string;
      action?: string;
      cursor?: bigint;
      limit?: number;
    }
  ) {
    const limit = Math.min(Math.max(filters.limit ?? 20, 1), 100);
    const where: Prisma.AuditLogWhereInput = {
      orgId,
      ...(filters.projectId && { projectId: filters.projectId }),
      ...(filters.environmentId && { environmentId: filters.environmentId }),
      ...(filters.actorUserId && { actorUserId: filters.actorUserId }),
      ...(filters.action && { action: filters.action }),
    };

    const items = await prisma.auditLog.findMany({
      where,
      take: limit + 1,
      orderBy: { id: 'desc' },
      ...(filters.cursor !== undefined
        ? {
            cursor: { id: filters.cursor },
            skip: 1,
          }
        : {}),
    });

    const hasMore = items.length > limit;
    const pageItems = hasMore ? items.slice(0, limit) : items;
    const nextCursor = hasMore && pageItems.length > 0 ? pageItems[pageItems.length - 1]!.id.toString() : null;

    const serializedItems = pageItems.map((item) => ({
      id: item.id.toString(),
      orgId: item.orgId,
      projectId: item.projectId,
      environmentId: item.environmentId,
      actorUserId: item.actorUserId,
      action: item.action,
      entityType: item.entityType,
      entityId: item.entityId,
      before: item.before,
      after: item.after,
      comment: item.comment,
      requestId: item.requestId,
      createdAt: item.createdAt.toISOString(),
    }));

    return {
      items: serializedItems,
      nextCursor,
    };
  }
}

export const auditService = new AuditService();
