import { describe, it, expect } from 'vitest';
import { generateApiKey } from '../src/modules/apikeys/apikeys.service.js';
import {
  setCachedSnapshot,
  getCachedSnapshot,
  invalidateSnapshotCache,
} from '../src/modules/sdk/snapshotCache.js';

describe('SDK API Keys & Caching (sdkCache.ts & apikeys.service.ts)', () => {
  it('40. Generates high-entropy base62 API keys with proper prefix and SHA-256 hash', () => {
    const srvKey = generateApiKey('server');
    expect(srvKey.fullKey.startsWith('sy_srv_')).toBe(true);
    expect(srvKey.prefix.startsWith('sy_srv_')).toBe(true);
    expect(srvKey.prefix.endsWith('...')).toBe(true);
    expect(srvKey.keyHash.length).toBe(64); // SHA-256 hex string

    const cliKey = generateApiKey('client');
    expect(cliKey.fullKey.startsWith('sy_cli_')).toBe(true);
    expect(cliKey.prefix.startsWith('sy_cli_')).toBe(true);
  });

  it('Snapshot cache stores, retrieves, and invalidates entries properly', () => {
    const envId = 'env-uuid-123';
    const entry = {
      version: 42,
      environmentKey: 'production',
      body: JSON.stringify({ version: 42, flags: {} }),
      etag: '"snap-42"',
      builtAt: Date.now(),
    };

    setCachedSnapshot(envId, entry);
    expect(getCachedSnapshot(envId)).toEqual(entry);

    invalidateSnapshotCache(envId);
    expect(getCachedSnapshot(envId)).toBeUndefined();
  });
});
