import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SwitchyardClient } from '../src/client.js';
import { SnapshotPayload } from '../src/types.js';

describe('Node.js SDK (SwitchyardClient)', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  const mockSnapshot: SnapshotPayload = {
    version: 42,
    environment: 'production',
    flags: {
      'new-checkout': {
        key: 'new-checkout',
        kind: 'boolean',
        salt: 'salt123',
        enabled: true,
        offVariant: 'false',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
        rules: [
          {
            id: 'rule_pro',
            enabled: true,
            clauses: [{ attribute: 'plan', operator: 'eq', values: ['pro'] }],
            serve: { type: 'variant', variant: 'true' },
          },
        ],
        fallthrough: { type: 'variant', variant: 'false' },
      },
      'cart-limit': {
        key: 'cart-limit',
        kind: 'number',
        salt: 'saltNum',
        enabled: true,
        offVariant: 'default',
        variants: [
          { key: 'default', value: 15 },
          { key: 'vip', value: 50 },
        ],
        rules: [],
        fallthrough: { type: 'variant', variant: 'default' },
      },
    },
  };

  it('48. Before ready, evaluation returns defaults with ERROR:NOT_READY', () => {
    const client = new SwitchyardClient({
      apiKey: 'sy_srv_test',
      baseUrl: 'http://localhost:4000',
    });

    expect(client.isEnabled('new-checkout', {}, false)).toBe(false);
    expect(client.getValue('cart-limit', {}, 10)).toBe(10);
    const evalRes = client.evaluate('new-checkout', {}, false);
    expect(evalRes.reason.kind).toBe('ERROR');
    expect(evalRes.reason.error).toBe('NOT_READY');
  });

  it('49. After ready, evaluation succeeds synchronously with local evaluation', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ ETag: '"snap-42"' }),
      json: async () => mockSnapshot,
    });

    const client = new SwitchyardClient({
      apiKey: 'sy_srv_test',
      baseUrl: 'http://localhost:4000',
      pollIntervalMs: 5000,
    });

    const isReady = await client.waitForReady({ timeoutMs: 1000 });
    expect(isReady).toBe(true);

    // Rule match
    expect(client.isEnabled('new-checkout', { plan: 'pro' }, false)).toBe(true);
    // Fallthrough
    expect(client.isEnabled('new-checkout', { plan: 'free' }, true)).toBe(false);
    // Number flag
    expect(client.getValue('cart-limit', {}, 0)).toBe(15);

    await client.close();
  });

  it('50. Server unreachable after ready: continues serving last valid snapshot', async () => {
    let callCount = 0;
    global.fetch = vi.fn().mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ ETag: '"snap-42"' }),
          json: async () => mockSnapshot,
        };
      }
      throw new Error('Network error: Switchyard API unreachable');
    });

    const errors: Error[] = [];
    const client = new SwitchyardClient({
      apiKey: 'sy_srv_test',
      baseUrl: 'http://localhost:4000',
      pollIntervalMs: 5000,
      onError: (err) => errors.push(err),
    });

    await client.waitForReady({ timeoutMs: 1000 });
    expect(client.isEnabled('new-checkout', { plan: 'pro' }, false)).toBe(true);

    // Trigger subsequent fetch failure
    await client.fetchSnapshot();
    expect(errors.length).toBeGreaterThan(0);

    // Still continues serving last snapshot without interruption
    expect(client.isEnabled('new-checkout', { plan: 'pro' }, false)).toBe(true);

    await client.close();
  });

  it('51. 401 Unauthorized stops polling and calls onError with INVALID_KEY', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      headers: new Headers(),
    });

    const errors: any[] = [];
    const client = new SwitchyardClient({
      apiKey: 'sy_srv_revoked',
      baseUrl: 'http://localhost:4000',
      onError: (err) => errors.push(err),
    });

    const success = await client.fetchSnapshot();
    expect(success).toBe(false);
    expect(errors.length).toBe(1);
    expect(errors[0].code).toBe('INVALID_KEY');

    await client.close();
  });

  it('52. 304 Not Modified preserves the current snapshot and ETag', async () => {
    let calls = 0;
    global.fetch = vi.fn().mockImplementation(async () => {
      calls++;
      if (calls === 1) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ ETag: '"snap-100"' }),
          json: async () => mockSnapshot,
        };
      }
      return {
        ok: false,
        status: 304,
        statusText: 'Not Modified',
        headers: new Headers({ ETag: '"snap-100"' }),
      };
    });

    const client = new SwitchyardClient({
      apiKey: 'sy_srv_test',
      baseUrl: 'http://localhost:4000',
    });

    await client.waitForReady({ timeoutMs: 1000 });
    expect(client.isEnabled('new-checkout', { plan: 'pro' }, false)).toBe(true);

    // Second fetch returns 304
    await client.fetchSnapshot();
    // Flags are still present and intact
    expect(client.isEnabled('new-checkout', { plan: 'pro' }, false)).toBe(true);

    await client.close();
  });

  it('53. Corrupt snapshot body is rejected and leaves existing snapshot intact', async () => {
    let calls = 0;
    global.fetch = vi.fn().mockImplementation(async () => {
      calls++;
      if (calls === 1) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ ETag: '"snap-1"' }),
          json: async () => mockSnapshot,
        };
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers({ ETag: '"snap-2"' }),
        json: async () => ({ malformed: true }), // Missing version & flags
      };
    });

    const errors: Error[] = [];
    const client = new SwitchyardClient({
      apiKey: 'sy_srv_test',
      baseUrl: 'http://localhost:4000',
      onError: (err) => errors.push(err),
    });

    await client.waitForReady({ timeoutMs: 1000 });
    expect(client.isEnabled('new-checkout', { plan: 'pro' }, false)).toBe(true);

    // Corrupt snapshot
    await client.fetchSnapshot();
    expect(errors.length).toBe(1);
    // Old valid snapshot is still intact
    expect(client.isEnabled('new-checkout', { plan: 'pro' }, false)).toBe(true);

    await client.close();
  });

  it('54. close() cleanly terminates polling and event listeners without hanging handles', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => mockSnapshot,
    });

    const client = new SwitchyardClient({
      apiKey: 'sy_srv_test',
      baseUrl: 'http://localhost:4000',
      pollIntervalMs: 5000,
    });

    await client.waitForReady({ timeoutMs: 1000 });
    await client.close();
  });

  it('56. Methods never throw for malformed or undefined contexts', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => mockSnapshot,
    });

    const client = new SwitchyardClient({
      apiKey: 'sy_srv_test',
      baseUrl: 'http://localhost:4000',
    });

    await client.waitForReady({ timeoutMs: 1000 });
    expect(() => client.isEnabled('new-checkout', undefined as any)).not.toThrow();
    expect(() => client.getValue('cart-limit', null as any)).not.toThrow();
    expect(() => client.evaluate('new-checkout', 'not-an-object' as any)).not.toThrow();

    await client.close();
  });
});
