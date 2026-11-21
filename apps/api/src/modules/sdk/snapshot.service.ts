import { prisma } from '../../lib/db.js';
import { DatabaseUnavailableError, NotFoundError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { getCachedSnapshot, setCachedSnapshot, CachedSnapshotEntry } from './snapshotCache.js';
import { evaluate, FlagDefinition, FlagEnvironmentConfigSchema } from '@switchyard/eval-core';

export class SnapshotService {
  public async getSnapshot(environmentId: string): Promise<{ entry: CachedSnapshotEntry; isStale: boolean }> {
    const cached = getCachedSnapshot(environmentId);
    const now = Date.now();

    // 1. Fresh cache within 15s TTL
    if (cached && now - cached.builtAt < 15000) {
      return { entry: cached, isStale: false };
    }

    try {
      // 2. Cheap check: read environment snapshot_version
      const env = await prisma.environment.findUnique({
        where: { id: environmentId },
        select: { id: true, key: true, snapshotVersion: true },
      });

      if (!env) {
        throw new NotFoundError('Environment not found');
      }

      const currentVersion = Number(env.snapshotVersion);

      // Cache hit on version unchanged
      if (cached && cached.version === currentVersion) {
        cached.builtAt = now;
        return { entry: cached, isStale: false };
      }

      // 3. Rebuild full snapshot
      const configs = await prisma.flagEnvironmentConfig.findMany({
        where: {
          environmentId,
          flag: { archivedAt: null },
        },
        include: { flag: true },
      });

      const flagsMap: Record<string, FlagDefinition> = {};

      for (const configRow of configs) {
        const flag = configRow.flag;
        try {
          // Validate stored config JSON with shared zod schema
          const validatedConfig = FlagEnvironmentConfigSchema.parse(configRow.config);

          flagsMap[flag.key] = {
            key: flag.key,
            kind: flag.kind as any,
            salt: flag.salt,
            variants: flag.variants as any,
            enabled: configRow.enabled,
            offVariant: validatedConfig.offVariant,
            rules: validatedConfig.rules as any,
            fallthrough: validatedConfig.fallthrough as any,
            version: configRow.version,
          };
        } catch (validationErr) {
          logger.error(
            { err: validationErr, flagKey: flag.key, envId: environmentId },
            'Invalid config JSON detected in snapshot builder; skipping flag'
          );
        }
      }

      const payload = {
        version: currentVersion,
        environment: env.key,
        flags: flagsMap,
      };

      const body = JSON.stringify(payload);
      const etag = `"snap-${currentVersion}"`;

      const newEntry: CachedSnapshotEntry = {
        version: currentVersion,
        environmentKey: env.key,
        body,
        etag,
        builtAt: now,
      };

      setCachedSnapshot(environmentId, newEntry);
      return { entry: newEntry, isStale: false };
    } catch (err) {
      // Degraded resilience: If DB fails and stale snapshot exists in memory, serve stale!
      if (cached) {
        logger.warn(
          { err, environmentId },
          'Database unavailable during snapshot build; serving stale cache with X-Switchyard-Stale'
        );
        return { entry: cached, isStale: true };
      }

      logger.error({ err, environmentId }, 'Database unavailable and no cached snapshot exists');
      throw new DatabaseUnavailableError();
    }
  }

  public async evaluateContext(
    environmentId: string,
    context: Record<string, unknown>,
    requestedFlags?: string[]
  ) {
    const { entry } = await this.getSnapshot(environmentId);
    const parsedPayload = JSON.parse(entry.body) as { version: number; flags: Record<string, FlagDefinition> };

    const results: Record<string, { value: any; variant: string; reason: any }> = {};
    const flagsToEval = requestedFlags && requestedFlags.length > 0
      ? requestedFlags
      : Object.keys(parsedPayload.flags);

    for (const flagKey of flagsToEval) {
      const flag = parsedPayload.flags[flagKey];
      if (!flag) {
        results[flagKey] = {
          value: false,
          variant: '',
          reason: { kind: 'ERROR', error: 'FLAG_NOT_FOUND' },
        };
      } else {
        const evalRes = evaluate(flag, context);
        results[flagKey] = {
          value: evalRes.value,
          variant: evalRes.variant,
          reason: evalRes.reason,
        };
      }
    }

    return {
      version: parsedPayload.version,
      flags: results,
    };
  }
}

export const snapshotService = new SnapshotService();
