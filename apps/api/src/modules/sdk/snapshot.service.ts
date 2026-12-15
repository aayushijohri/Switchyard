import { prisma } from '../../lib/db.js';
import { AppError, DatabaseUnavailableError, NotFoundError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { analyticsService } from '../analytics/analytics.service.js';
import {
  CachedSnapshotEntry,
  getCachedSnapshot,
  getLatestVersionCheck,
  getParsedSnapshotData,
  getSnapshotCacheTtlMs,
  getStaleFallbackSnapshot,
  setCachedSnapshot,
  setLatestVersionCheck,
} from './snapshotCache.js';
import {
  evaluate,
  FlagDefinition,
  FlagEnvironmentConfigSchema,
  SegmentDefinition,
} from '@switchyard/eval-core';

export class SnapshotService {
  public async getSnapshot(environmentId: string): Promise<{ entry: CachedSnapshotEntry; isStale: boolean }> {
    const now = Date.now();
    const ttlMs = getSnapshotCacheTtlMs();

    // 1. Bounded version-check fast path (prevents indefinite cross-instance staleness)
    const latestCheck = getLatestVersionCheck(environmentId);
    if (latestCheck && ttlMs > 0 && now - latestCheck.checkedAt < ttlMs) {
      const fastHit = getCachedSnapshot(environmentId, latestCheck.version);
      if (fastHit) {
        return { entry: fastHit, isStale: false };
      }
    }

    try {
      // 2. Verify environment existence & current snapshotVersion in PostgreSQL
      const env = await prisma.environment.findUnique({
        where: { id: environmentId },
        select: {
          id: true,
          key: true,
          projectId: true,
          snapshotVersion: true,
          project: { select: { archivedAt: true } },
        },
      });

      if (!env || env.project.archivedAt !== null) {
        throw new NotFoundError('Environment not found');
      }

      const currentVersion = Number(env.snapshotVersion);

      // 3. Version-keyed cache hit (`${environmentId}:v${currentVersion}`)
      const versionHit = getCachedSnapshot(environmentId, currentVersion);
      if (versionHit) {
        setLatestVersionCheck(environmentId, currentVersion, now);
        return { entry: versionHit, isStale: false };
      }

      // 4. Rebuild full snapshot (flags + active project segments) from PostgreSQL
      const [configs, segmentRows] = await Promise.all([
        prisma.flagEnvironmentConfig.findMany({
          where: {
            environmentId,
            flag: { archivedAt: null },
          },
          include: { flag: true },
        }),
        prisma.segment.findMany({
          where: {
            projectId: env.projectId,
            archivedAt: null,
          },
        }),
      ]);

      const segmentsMap: Record<string, SegmentDefinition> = {};
      for (const seg of segmentRows) {
        segmentsMap[seg.key] = {
          key: seg.key,
          includedKeys: seg.includedKeys,
          excludedKeys: seg.excludedKeys,
          rules: (seg.rules as unknown as SegmentDefinition['rules']) || [],
        };
      }

      const flagsMap: Record<string, FlagDefinition> = {};

      for (const configRow of configs) {
        const flag = configRow.flag;
        try {
          const validatedConfig = FlagEnvironmentConfigSchema.parse(configRow.config);

          flagsMap[flag.key] = {
            key: flag.key,
            kind: flag.kind as FlagDefinition['kind'],
            salt: flag.salt,
            variants: flag.variants as FlagDefinition['variants'],
            enabled: configRow.enabled,
            clientVisible: flag.clientVisible,
            offVariant: validatedConfig.offVariant,
            rules: validatedConfig.rules as FlagDefinition['rules'],
            fallthrough: validatedConfig.fallthrough as FlagDefinition['fallthrough'],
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
        segments: segmentsMap,
      };

      const body = JSON.stringify(payload);
      const etag = `"snap-${currentVersion}"`;
      const allFlagKeys = Object.keys(flagsMap);
      const clientVisibleFlagKeys = allFlagKeys.filter((k) => flagsMap[k]?.clientVisible !== false);

      const newEntry: CachedSnapshotEntry = {
        version: currentVersion,
        environmentKey: env.key,
        body,
        etag,
        builtAt: now,
        parsed: {
          version: currentVersion,
          flags: flagsMap,
          segments: segmentsMap,
          allFlagKeys,
          clientVisibleFlagKeys,
        },
      };

      setCachedSnapshot(environmentId, newEntry);
      return { entry: newEntry, isStale: false };
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }

      const fallback = getStaleFallbackSnapshot(environmentId);
      if (fallback) {
        logger.warn(
          { err, environmentId },
          'Database unavailable during snapshot build; serving stale cache with X-Switchyard-Stale'
        );
        return { entry: fallback, isStale: true };
      }

      logger.error({ err, environmentId }, 'Database unavailable and no cached snapshot exists');
      throw new DatabaseUnavailableError();
    }
  }

  public async evaluateContext(
    environmentId: string,
    context: Record<string, unknown>,
    requestedFlags?: string[],
    recordAnalytics = true,
    options?: { onlyClientVisible?: boolean; staleFromAuth?: boolean }
  ) {
    const { entry, isStale } = await this.getSnapshot(environmentId);
    const effectiveStale = isStale || Boolean(options?.staleFromAuth);
    const parsedPayload = getParsedSnapshotData(entry);

    const visibleFlagKeys = options?.onlyClientVisible
      ? parsedPayload.clientVisibleFlagKeys
      : parsedPayload.allFlagKeys;

    const results: Record<string, { value: unknown; variant: string; reason: unknown }> = {};
    const flagsToEval =
      requestedFlags && requestedFlags.length > 0 ? requestedFlags : visibleFlagKeys;

    const analyticsEvents: Array<{
      flagKey: string;
      variantKey: string;
      reasonKind: 'OFF' | 'RULE_MATCH' | 'FALLTHROUGH' | 'ERROR' | 'UNKNOWN';
      count: number;
    }> = [];

    for (const flagKey of flagsToEval) {
      const flag = parsedPayload.flags[flagKey];
      if (!flag || (options?.onlyClientVisible && flag.clientVisible === false)) {
        results[flagKey] = {
          value: false,
          variant: '',
          reason: { kind: 'ERROR', error: 'FLAG_NOT_FOUND' },
        };
      } else {
        const evalRes = evaluate(flag, context, false, parsedPayload.segments);
        results[flagKey] = {
          value: evalRes.value,
          variant: evalRes.variant,
          reason: evalRes.reason,
        };
        if (recordAnalytics) {
          analyticsEvents.push({
            flagKey,
            variantKey: evalRes.variant || '__default__',
            reasonKind: evalRes.reason.kind,
            count: 1,
          });
        }
      }
    }

    if (recordAnalytics && analyticsEvents.length > 0 && !effectiveStale) {
      // Best-effort recording of genuine remote evaluation counts (never fails client evaluation)
      analyticsService.recordRemoteEvaluations(environmentId, analyticsEvents).catch((err) => {
        logger.warn({ err, environmentId }, 'Failed to record remote evaluation analytics');
      });
    }

    return {
      version: parsedPayload.version,
      stale: effectiveStale,
      flags: results,
    };
  }
}

export const snapshotService = new SnapshotService();
