import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SwitchyardClient } from '../src/client.js';
import { Poller } from '../src/poller.js';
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

    const result = await client.fetchSnapshot();
    expect(result.ok).toBe(false);
    expect(result.status).toBe('fatal_error');
    if (!result.ok && result.status === 'fatal_error') {
      expect(result.code).toBe('INVALID_KEY');
    }
    expect(errors.length).toBe(1);
    expect(errors[0].code).toBe('INVALID_KEY');
    expect(client.getStatus().isReady).toBe(false);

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

  it('Initial transient failure does NOT mark SDK ready, and waitForReady returns false', async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));

    const errors: Error[] = [];
    const client = new SwitchyardClient({
      apiKey: 'sy_srv_test',
      baseUrl: 'http://localhost:4000',
      onError: (err) => errors.push(err),
    });

    const ready = await client.waitForReady({ timeoutMs: 250 });
    expect(ready).toBe(false);
    expect(client.getStatus().isReady).toBe(false);
    expect(client.evaluate('new-checkout', {}, false).reason.error).toBe('NOT_READY');
    expect(errors.length).toBe(1);

    await client.close();
  });

  it('Recovers from initial failure when API comes back online during background polling', async () => {
    vi.useFakeTimers();
    try {
      let attempt = 0;
      global.fetch = vi.fn().mockImplementation(async () => {
        attempt++;
        if (attempt === 1) {
          throw new Error('Temporary outage');
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers({ ETag: '"snap-42"' }),
          json: async () => mockSnapshot,
        };
      });

      const client = new SwitchyardClient({
        apiKey: 'sy_srv_test',
        baseUrl: 'http://localhost:4000',
        pollIntervalMs: 5000,
      });

      const initialReady = await client.waitForReady({ timeoutMs: 500 });
      expect(initialReady).toBe(false);
      expect(client.getStatus().isReady).toBe(false);

      // Advance past initial backoff delay (5000 * 2 + <=1000 jitter = <=11000ms)
      await vi.advanceTimersByTimeAsync(11500);

      expect(client.getStatus().isReady).toBe(true);
      expect(client.getStatus().isStale).toBe(false);
      expect(client.isEnabled('new-checkout', { plan: 'pro' }, false)).toBe(true);

      await client.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Respects X-Switchyard-Stale header on both 200 and 304 and clears stale flag on fresh sync', async () => {
    let call = 0;
    global.fetch = vi.fn().mockImplementation(async () => {
      call++;
      if (call === 1) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ ETag: '"snap-42"', 'X-Switchyard-Stale': 'true' }),
          json: async () => mockSnapshot,
        };
      }
      if (call === 2) {
        return {
          ok: false,
          status: 304,
          headers: new Headers({ ETag: '"snap-42"', 'X-Switchyard-Stale': 'true' }),
        };
      }
      return {
        ok: false,
        status: 304,
        headers: new Headers({ ETag: '"snap-42"' }),
      };
    });

    const client = new SwitchyardClient({
      apiKey: 'sy_srv_test',
      baseUrl: 'http://localhost:4000',
    });

    await client.waitForReady({ timeoutMs: 1000 });
    expect(client.getStatus().isReady).toBe(true);
    expect(client.getStatus().isStale).toBe(true);

    const r2 = await client.fetchSnapshot();
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.stale).toBe(true);
    expect(client.getStatus().isStale).toBe(true);

    const r3 = await client.fetchSnapshot();
    expect(r3.ok).toBe(true);
    if (r3.ok) expect(r3.stale).toBe(false);
    expect(client.getStatus().isStale).toBe(false);

    await client.close();
  });

  it('Poller applies bounded exponential backoff with jitter on both returned and thrown failures and resets on recovery', async () => {
    vi.useFakeTimers();
    try {
      const steps: Array<'ok' | 'retry' | 'throw'> = ['retry', 'throw', 'retry', 'ok', 'ok'];
      const timestamps: number[] = [];
      const errors: Error[] = [];

      const poller = new Poller({
        intervalMs: 1000,
        maxBackoffMs: 4000,
        jitterRatio: 0.1,
        randomFn: () => 0.5, // deterministic midpoint jitter
        fn: async () => {
          timestamps.push(Date.now());
          const action = steps.shift() ?? 'ok';
          if (action === 'throw') throw new Error('boom');
          return action;
        },
        onError: (e) => errors.push(e),
      });

      poller.start();

      // Call 1 at t = 1000ms -> returns 'retry' -> consecutiveFailures = 1 -> next delay = min(2000, 4000) + 100 = 2100ms
      await vi.advanceTimersByTimeAsync(1000);
      expect(timestamps.length).toBe(1);
      expect(poller.getFailureCount()).toBe(1);

      // Call 2 at t = 1000 + 2100 = 3100ms -> throws -> consecutiveFailures = 2 -> next delay = min(4000, 4000) + 200 = 4200ms
      await vi.advanceTimersByTimeAsync(2100);
      expect(timestamps.length).toBe(2);
      expect(poller.getFailureCount()).toBe(2);
      expect(errors.length).toBe(1);

      // Call 3 at t = 3100 + 4200 = 7300ms -> returns 'retry' -> capped at 4000 + 200 = 4200ms
      await vi.advanceTimersByTimeAsync(4200);
      expect(timestamps.length).toBe(3);
      expect(poller.getFailureCount()).toBe(3);

      // Call 4 at t = 7300 + 4200 = 11500ms -> returns 'ok' -> resets consecutiveFailures to 0 -> next at 1000ms
      await vi.advanceTimersByTimeAsync(4200);
      expect(timestamps.length).toBe(4);
      expect(poller.getFailureCount()).toBe(0);

      // Call 5 at t = 11500 + 1000 = 12500ms -> normal interval restored!
      await vi.advanceTimersByTimeAsync(1000);
      expect(timestamps.length).toBe(5);

      poller.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Item E: Single-flight analytics flush, stable batchId across retries, poison batch isolation, and close() drain', async () => {
    const sentPayloads: Array<{ batchId: string; events: Array<{ flagKey: string; count: number }> }> = [];
    let failNext503 = true;

    global.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/sdk/v1/snapshot')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ ETag: '"snap-e"' }),
          json: async () => mockSnapshot,
        };
      }
      const parsed = JSON.parse(String(init?.body || '{}'));
      sentPayloads.push(parsed);

      if (parsed.events?.some((e: any) => e.flagKey === 'poison-flag')) {
        return { ok: false, status: 422 };
      }
      if (failNext503) {
        failNext503 = false;
        return { ok: false, status: 503 };
      }
      return { ok: true, status: 202, json: async () => ({ accepted: 1 }) };
    });

    const errors: Error[] = [];
    const client = new SwitchyardClient({
      apiKey: 'sy_srv_test',
      baseUrl: 'http://localhost:4000',
      analytics: { enabled: true, maxBatchSize: 1, flushIntervalMs: 60000, closeTimeoutMs: 2000 },
      onError: (e) => errors.push(e),
    });

    await client.waitForReady({ timeoutMs: 1000 });
    client.evaluate('new-checkout', { plan: 'pro' }, false);

    // Concurrent flushes share single-flight and send once; 503 preserves identical batchId for retry
    await Promise.all([client.flushAnalytics(), client.flushAnalytics()]);
    expect(sentPayloads.length).toBe(1);
    const firstBatchId = sentPayloads[0]!.batchId;

    // Retry reuses exact same batchId and succeeds
    await client.flushAnalytics();
    expect(sentPayloads.length).toBe(2);
    expect(sentPayloads[1]!.batchId).toBe(firstBatchId);

    // Enqueue a poison batch followed by a healthy batch (maxBatchSize: 1 splits them)
    (client as any).analyticsBuffer.set('poison|v|ERROR|2026-12-01T00:00:00.000Z', {
      flagKey: 'poison-flag',
      variantKey: 'v',
      reasonKind: 'ERROR',
      hourBucket: '2026-12-01T00:00:00.000Z',
      count: 3,
    });
    client.evaluate('cart-limit', {}, 0);

    // close() must drain ALL queued batches: drop poison 422 batch & still deliver healthy cart-limit batch!
    await client.close({ flushTimeoutMs: 2000 });
    const stats = client.getAnalyticsStats();
    expect(stats.droppedBatches).toBe(1);
    expect(stats.undeliveredEvents).toBe(3);
    expect(stats.deliveredBatches).toBe(2);
    expect(stats.queuedBatches).toBe(0);
    expect(stats.bufferedEvents).toBe(0);
  });

  it('Item E: close() times out gracefully and reports undelivered event counts when endpoint hangs', async () => {
    vi.useFakeTimers();
    try {
      global.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (String(url).endsWith('/sdk/v1/snapshot')) {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ ETag: '"snap-timeout"' }),
            json: async () => mockSnapshot,
          };
        }
        return await new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('Aborted by flushTimeoutMs')));
        });
      });

      const errors: Error[] = [];
      const client = new SwitchyardClient({
        apiKey: 'sy_srv_test',
        baseUrl: 'http://localhost:4000',
        analytics: { enabled: true, flushIntervalMs: 60000, closeTimeoutMs: 150 },
        onError: (e) => errors.push(e),
      });

      await client.waitForReady({ timeoutMs: 1000 });
      client.evaluate('new-checkout', { plan: 'pro' }, false);
      client.evaluate('new-checkout', { plan: 'pro' }, false);

      const closePromise = client.close({ flushTimeoutMs: 150 });
      await vi.advanceTimersByTimeAsync(200);
      await closePromise;

      const stats = client.getAnalyticsStats();
      expect(stats.undeliveredEvents).toBe(2);
      expect(errors.some((e) => e.message.includes('2 undelivered analytics'))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
