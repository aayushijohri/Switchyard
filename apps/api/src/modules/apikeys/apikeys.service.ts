import { randomBytes, createHash } from 'node:crypto';
import { prisma } from '../../lib/db.js';
import { NotFoundError, UnauthenticatedError } from '../../lib/errors.js';
import { auditService } from '../audit/audit.service.js';

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function toBase62(buffer: Buffer): string {
  let result = '';
  for (let i = 0; i < buffer.length; i++) {
    result += BASE62[buffer[i]! % 62];
  }
  return result;
}

export function generateApiKey(type: 'server' | 'client'): { fullKey: string; prefix: string; keyHash: string } {
  const prefix = type === 'server' ? 'sy_srv_' : 'sy_cli_';
  const rawBytes = randomBytes(32);
  const randomPart = toBase62(rawBytes);
  const fullKey = `${prefix}${randomPart}`;
  const displayPrefix = `${fullKey.slice(0, 12)}...`;
  const keyHash = createHash('sha256').update(fullKey).digest('hex');

  return { fullKey, prefix: displayPrefix, keyHash };
}

export interface CachedApiKey {
  id: string;
  environmentId: string;
  projectId: string;
  orgId: string;
  type: 'server' | 'client';
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  cachedAt: number;
}

/**
 * Bounded API key authentication cache.
 * Cross-instance revocation propagation guarantee: <= 5,000 ms (5s cache TTL) across API instances,
 * and immediate (0ms) within the instance handling the revoke request.
 */
export const API_KEY_CACHE_TTL_MS = 5000;
const MAX_KEY_CACHE_SIZE = 5000;
const MAX_THROTTLE_SIZE = 5000;
const LAST_USED_THROTTLE_MS = 60000;

let apiKeyCacheTtlOverrideMs: number | null = null;
export function getApiKeyCacheTtlMs(): number {
  return apiKeyCacheTtlOverrideMs ?? API_KEY_CACHE_TTL_MS;
}
export function setApiKeyCacheTtlForTest(ttlMs: number | null): void {
  apiKeyCacheTtlOverrideMs = ttlMs;
}

const keyCache = new Map<string, CachedApiKey>();
const lastUsedThrottle = new Map<string, number>();

export function clearApiKeyCaches(): void {
  keyCache.clear();
  lastUsedThrottle.clear();
}

export function getApiKeyCacheSizes(): { keyCacheSize: number; throttleSize: number } {
  return { keyCacheSize: keyCache.size, throttleSize: lastUsedThrottle.size };
}

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) {
      map.delete(oldest);
    }
  }
  map.set(key, value);
}

setInterval(() => {
  const now = Date.now();
  const ttl = getApiKeyCacheTtlMs();
  for (const [k, entry] of keyCache.entries()) {
    if (now - entry.cachedAt >= ttl) {
      keyCache.delete(k);
    }
  }
  for (const [k, ts] of lastUsedThrottle.entries()) {
    if (now - ts >= LAST_USED_THROTTLE_MS * 2) {
      lastUsedThrottle.delete(k);
    }
  }
}, 60 * 1000).unref();

export class ApiKeysService {
  public async listKeys(orgId: string, projectKey: string, envKey: string) {
    const env = await prisma.environment.findFirst({
      where: {
        key: envKey,
        project: { key: projectKey, orgId, archivedAt: null },
      },
    });

    if (!env) {
      throw new NotFoundError(`Environment '${envKey}' not found`);
    }

    const keys = await prisma.apiKey.findMany({
      where: { environmentId: env.id },
      orderBy: { createdAt: 'desc' },
      include: { creator: { select: { name: true, email: true } } },
    });

    return {
      items: keys.map((k) => ({
        id: k.id,
        name: k.name,
        type: k.type,
        prefix: k.prefix,
        lastUsedAt: k.lastUsedAt?.toISOString() || null,
        revokedAt: k.revokedAt?.toISOString() || null,
        createdAt: k.createdAt.toISOString(),
        createdBy: k.creator.name,
      })),
    };
  }

  public async createKey(
    orgId: string,
    projectKey: string,
    envKey: string,
    input: { name: string; type: 'server' | 'client' },
    actorId: string,
    reqId?: string
  ) {
    const env = await prisma.environment.findFirst({
      where: {
        key: envKey,
        project: { key: projectKey, orgId, archivedAt: null },
      },
      include: { project: true },
    });

    if (!env) {
      throw new NotFoundError(`Environment '${envKey}' not found`);
    }

    const { fullKey, prefix, keyHash } = generateApiKey(input.type);

    const record = await prisma.$transaction(async (tx) => {
      const apiKey = await tx.apiKey.create({
        data: {
          environmentId: env.id,
          type: input.type,
          name: input.name.trim(),
          prefix,
          keyHash,
          createdBy: actorId,
        },
      });

      await auditService.record(tx, {
        orgId,
        projectId: env.projectId,
        environmentId: env.id,
        actorUserId: actorId,
        action: 'apikey.created',
        entityType: 'api_key',
        entityId: apiKey.id,
        after: { name: apiKey.name, type: apiKey.type, prefix: apiKey.prefix },
        requestId: reqId,
      });

      return apiKey;
    });

    return {
      id: record.id,
      name: record.name,
      type: record.type,
      prefix: record.prefix,
      key: fullKey, // SHOWN ONLY ONCE!
      createdAt: record.createdAt.toISOString(),
    };
  }

  public async revokeKey(
    orgId: string,
    projectKey: string,
    envKey: string,
    keyId: string,
    actorId: string,
    reqId?: string
  ) {
    const key = await prisma.apiKey.findFirst({
      where: {
        id: keyId,
        environment: {
          key: envKey,
          project: { key: projectKey, orgId, archivedAt: null },
        },
      },
      include: { environment: true },
    });

    if (!key) {
      throw new NotFoundError('API key not found');
    }

    // Evict from in-memory cache immediately
    keyCache.delete(key.keyHash);

    const updated = await prisma.$transaction(async (tx) => {
      const res = await tx.apiKey.update({
        where: { id: keyId },
        data: { revokedAt: new Date() },
      });

      await auditService.record(tx, {
        orgId,
        projectId: key.environment.projectId,
        environmentId: key.environmentId,
        actorUserId: actorId,
        action: 'apikey.revoked',
        entityType: 'api_key',
        entityId: keyId,
        before: { revokedAt: null },
        after: { revokedAt: res.revokedAt },
        requestId: reqId,
      });

      return res;
    });

    return {
      id: updated.id,
      revokedAt: updated.revokedAt?.toISOString(),
    };
  }

  /**
   * Authenticates SDK request from Bearer raw key
   */
  public async authenticateSdkKey(rawKey: string): Promise<CachedApiKey> {
    if (!rawKey) {
      throw new UnauthenticatedError('Missing API key');
    }

    const keyHash = createHash('sha256').update(rawKey).digest('hex');
    const now = Date.now();
    const ttlMs = getApiKeyCacheTtlMs();

    const cached = keyCache.get(keyHash);
    if (cached && ttlMs > 0 && now - cached.cachedAt < ttlMs) {
      if (cached.revokedAt !== null) {
        throw new UnauthenticatedError('API key has been revoked');
      }
      this.throttleLastUsedUpdate(cached.id);
      return cached;
    }

    const keyRecord = await prisma.apiKey.findUnique({
      where: { keyHash },
      include: {
        environment: {
          include: { project: true },
        },
      },
    });

    if (!keyRecord || keyRecord.environment.project.archivedAt !== null) {
      keyCache.delete(keyHash);
      throw new UnauthenticatedError('Invalid API key');
    }

    if (keyRecord.revokedAt !== null) {
      keyCache.delete(keyHash);
      throw new UnauthenticatedError('API key has been revoked');
    }

    const cachedEntry: CachedApiKey = {
      id: keyRecord.id,
      environmentId: keyRecord.environmentId,
      projectId: keyRecord.environment.projectId,
      orgId: keyRecord.environment.project.orgId,
      type: keyRecord.type as 'server' | 'client',
      revokedAt: keyRecord.revokedAt,
      lastUsedAt: keyRecord.lastUsedAt,
      cachedAt: now,
    };

    if (ttlMs > 0) {
      setBoundedMap(keyCache, keyHash, cachedEntry, MAX_KEY_CACHE_SIZE);
    }
    this.throttleLastUsedUpdate(keyRecord.id);

    return cachedEntry;
  }

  private throttleLastUsedUpdate(keyId: string): void {
    const now = Date.now();
    const lastUpdated = lastUsedThrottle.get(keyId) || 0;
    if (now - lastUpdated > LAST_USED_THROTTLE_MS) {
      setBoundedMap(lastUsedThrottle, keyId, now, MAX_THROTTLE_SIZE);
      prisma.apiKey
        .update({
          where: { id: keyId },
          data: { lastUsedAt: new Date() },
        })
        .catch(() => {});
    }
  }
}

export const apiKeysService = new ApiKeysService();
