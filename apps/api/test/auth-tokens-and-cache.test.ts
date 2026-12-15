import { describe, it, expect, afterEach } from 'vitest';
import {
  BCRYPT_MAX_PASSWORD_BYTES,
  comparePassword,
  hashPassword,
} from '../src/modules/auth/tokens.js';
import {
  clearAllSnapshotCaches,
  getStaleFallbackSnapshot,
  setCachedSnapshot,
  setMaxStaleOutageForTest,
} from '../src/modules/sdk/snapshotCache.js';
import { ValidationError } from '../src/lib/errors.js';
import { sanitizeReturnToPath } from '../../dashboard/src/lib/navigation.js';

describe('Stage 3 Unit Hardening — Bcrypt Bounds, Bounded Outage Cache & Safe Redirects', () => {
  afterEach(() => {
    setMaxStaleOutageForTest(null);
    clearAllSnapshotCaches();
  });

  it('O. Enforces bcrypt 72-byte UTF-8 password cap rather than silently truncating', async () => {
    const exact72 = 'a'.repeat(72);
    const hash = await hashPassword(exact72);
    expect(await comparePassword(exact72, hash)).toBe(true);

    // 73 ASCII bytes or multi-byte UTF-8 exceeding 72 bytes MUST throw ValidationError
    const over72Ascii = 'a'.repeat(73);
    await expect(hashPassword(over72Ascii)).rejects.toThrow(ValidationError);

    const multibyte74 = '🔒'.repeat(18) + 'aa'; // 18 * 4 + 2 = 74 UTF-8 bytes
    expect(Buffer.byteLength(multibyte74, 'utf8')).toBeGreaterThan(BCRYPT_MAX_PASSWORD_BYTES);
    await expect(hashPassword(multibyte74)).rejects.toThrow(ValidationError);
    expect(await comparePassword(over72Ascii, hash)).toBe(false);
  }, 15000);

  it('G. Stale fallback snapshot expires cleanly after getMaxStaleOutageMs()', () => {
    setMaxStaleOutageForTest(500);
    setCachedSnapshot('env-stale-1', {
      version: 7,
      environmentKey: 'production',
      body: JSON.stringify({ version: 7, flags: {} }),
      etag: '"snap-7"',
      builtAt: Date.now() - 1000, // built 1000ms ago > 500ms limit
    });

    expect(getStaleFallbackSnapshot('env-stale-1')).toBeUndefined();

    setCachedSnapshot('env-stale-2', {
      version: 8,
      environmentKey: 'production',
      body: JSON.stringify({ version: 8, flags: {} }),
      etag: '"snap-8"',
      builtAt: Date.now() - 100, // within 500ms limit
    });

    expect(getStaleFallbackSnapshot('env-stale-2')?.version).toBe(8);
  });

  it('O. sanitizeReturnToPath accepts only safe local paths and blocks external/protocol-relative redirects', () => {
    expect(sanitizeReturnToPath('/p/acme/flags?env=production')).toBe('/p/acme/flags?env=production');
    expect(sanitizeReturnToPath('%2Faccept-invite%3Ftoken%3Dabc')).toBe('/accept-invite?token=abc');
    expect(sanitizeReturnToPath('https://evil.example/phish')).toBe('/app');
    expect(sanitizeReturnToPath('//evil.example/phish')).toBe('/app');
    expect(sanitizeReturnToPath('%2F%2Fevil.example')).toBe('/app');
    expect(sanitizeReturnToPath('/\\evil.example')).toBe('/app');
    expect(sanitizeReturnToPath('javascript:alert(1)')).toBe('/app');
  });
});
