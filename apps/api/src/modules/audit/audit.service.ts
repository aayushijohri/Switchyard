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
  'password_hash',
  'token',
  'tokenhash',
  'token_hash',
  'keyhash',
  'key_hash',
  'secret',
  'apikey',
]);

/**
 * Sanitizes JSON objects to ensure credentials and secrets are never committed to audit logs.
 */
export function sanitizeAuditData(data: unknown): unknown {
  if (data === null || data === undefined) return data;
  if (typeof data !== 'object') return data;

  if (Array.isArray(data)) {
    return data.map((item) => sanitizeAuditData(item));
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      sanitized[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      sanitized[key] = sanitizeAuditData(value);
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized;
}

export class AuditService {
  /**
   * Records an audit log inside an ongoing database transaction.
   */
  public async record(tx: Prisma.TransactionClient, input: AuditRecordInput): Promise<void> {
    const cleanBefore = input.before ? (sanitizeAuditData(input.before) as Prisma.InputJsonValue) : Prisma.JsonNull;
    const cleanAfter = input.after ? (sanitizeAuditData(input.after) as Prisma.InputJsonValue) : Prisma.JsonNull;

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
      cursor?: string;
      limit?: number;
    }
  ) {
    const limit = Math.min(filters.limit || 20, 100);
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
      ...(filters.cursor
        ? {
            cursor: { id: BigInt(filters.cursor) },
            skip: 1,
          }
        : {}),
    });

    let nextCursor: string | null = null;
    if (items.length > limit) {
      const nextItem = items.pop();
      if (nextItem) {
        nextCursor = nextItem.id.toString();
      }
    }

    const serializedItems = items.map((item) => ({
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
