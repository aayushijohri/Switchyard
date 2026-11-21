export interface CachedSnapshotEntry {
  version: number;
  environmentKey: string;
  body: string; // JSON string
  etag: string;
  builtAt: number;
}

const snapshotCache = new Map<string, CachedSnapshotEntry>();

export function getCachedSnapshot(environmentId: string): CachedSnapshotEntry | undefined {
  return snapshotCache.get(environmentId);
}

export function setCachedSnapshot(environmentId: string, entry: CachedSnapshotEntry): void {
  snapshotCache.set(environmentId, entry);
}

export function invalidateSnapshotCache(environmentId: string): void {
  snapshotCache.delete(environmentId);
}
