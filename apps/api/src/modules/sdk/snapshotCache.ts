import { FlagDefinition, SegmentDefinition } from '@switchyard/eval-core';

export interface ParsedSnapshotData {
  version: number;
  flags: Record<string, FlagDefinition>;
  segments: Record<string, SegmentDefinition>;
  allFlagKeys: string[];
  clientVisibleFlagKeys: string[];
}

export interface CachedSnapshotEntry {
  version: number;
  environmentKey: string;
  body: string; // JSON string
  etag: string;
  builtAt: number;
  parsed?: ParsedSnapshotData;
}

export function getParsedSnapshotData(entry: CachedSnapshotEntry): ParsedSnapshotData {
  if (entry.parsed) {
    return entry.parsed;
  }
  const raw = JSON.parse(entry.body) as {
    version: number;
    flags: Record<string, FlagDefinition>;
    segments?: Record<string, SegmentDefinition>;
  };
  const flags = raw.flags ?? {};
  const segments = raw.segments ?? {};
  const allFlagKeys = Object.keys(flags);
  const clientVisibleFlagKeys = allFlagKeys.filter((k) => flags[k]?.clientVisible !== false);
  entry.parsed = {
    version: typeof raw.version === 'number' ? raw.version : entry.version,
    flags,
    segments,
    allFlagKeys,
    clientVisibleFlagKeys,
  };
  return entry.parsed;
}

export const SNAPSHOT_API_CACHE_TTL_MS = 2000;
export const MAX_STALE_OUTAGE_MS = 10 * 60 * 1000; // 10 minutes max DB-outage stale fallback
const MAX_CACHE_ENTRIES = 2000;

let cacheTtlOverrideMs: number | null = null;
let maxStaleOutageOverrideMs: number | null = null;

export function getSnapshotCacheTtlMs(): number {
  return cacheTtlOverrideMs ?? SNAPSHOT_API_CACHE_TTL_MS;
}

export function setSnapshotCacheTtlForTest(ttlMs: number | null): void {
  cacheTtlOverrideMs = ttlMs;
}

export function getMaxStaleOutageMs(): number {
  return maxStaleOutageOverrideMs ?? MAX_STALE_OUTAGE_MS;
}

export function setMaxStaleOutageForTest(ms: number | null): void {
  maxStaleOutageOverrideMs = ms;
}

// Keyed by `${environmentId}:v${version}`
const versionedSnapshotCache = new Map<string, CachedSnapshotEntry>();

// Tracks when this process last verified `snapshotVersion` in PostgreSQL
const latestVersionCheck = new Map<string, { version: number; checkedAt: number }>();

// Emergency stale fallback per environmentId (only used on transient DB failure)
const staleFallbackCache = new Map<string, CachedSnapshotEntry>();

function makeVersionKey(environmentId: string, version: number): string {
  return `${environmentId}:v${version}`;
}

function setBounded<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, value);
}

export function getCachedSnapshot(environmentId: string, version?: number): CachedSnapshotEntry | undefined {
  if (version !== undefined) {
    return versionedSnapshotCache.get(makeVersionKey(environmentId, version));
  }
  const latest = latestVersionCheck.get(environmentId);
  if (!latest) return undefined;
  return versionedSnapshotCache.get(makeVersionKey(environmentId, latest.version));
}

export function getLatestVersionCheck(environmentId: string): { version: number; checkedAt: number } | undefined {
  return latestVersionCheck.get(environmentId);
}

export function setLatestVersionCheck(environmentId: string, version: number, checkedAt: number): void {
  setBounded(latestVersionCheck, environmentId, { version, checkedAt }, MAX_CACHE_ENTRIES);
}

export function getStaleFallbackSnapshot(environmentId: string): CachedSnapshotEntry | undefined {
  const entry = staleFallbackCache.get(environmentId);
  if (!entry) return undefined;
  if (Date.now() - entry.builtAt > getMaxStaleOutageMs()) {
    staleFallbackCache.delete(environmentId);
    return undefined;
  }
  return entry;
}

export function setCachedSnapshot(environmentId: string, entry: CachedSnapshotEntry): void {
  const versionKey = makeVersionKey(environmentId, entry.version);
  setBounded(versionedSnapshotCache, versionKey, entry, MAX_CACHE_ENTRIES);
  setBounded(latestVersionCheck, environmentId, { version: entry.version, checkedAt: entry.builtAt }, MAX_CACHE_ENTRIES);
  setBounded(staleFallbackCache, environmentId, entry, MAX_CACHE_ENTRIES);
}

export function invalidateSnapshotCache(environmentId: string): void {
  latestVersionCheck.delete(environmentId);
  const prefix = `${environmentId}:v`;
  for (const key of versionedSnapshotCache.keys()) {
    if (key.startsWith(prefix)) {
      versionedSnapshotCache.delete(key);
    }
  }
}

export function clearAllSnapshotCaches(): void {
  versionedSnapshotCache.clear();
  latestVersionCheck.clear();
  staleFallbackCache.clear();
}
