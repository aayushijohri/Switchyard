import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { canonicalContextKey, SwitchyardBrowserSession } from '../src/session.js';

describe('React SDK Session Lifecycle & Context Correctness (sdk-react)', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('canonicalContextKey produces identical keys regardless of property insertion order', () => {
    expect(canonicalContextKey({ key: 'u1', plan: 'pro', meta: { b: 2, a: 1 } })).toBe(
      canonicalContextKey({ meta: { a: 1, b: 2 }, plan: 'pro', key: 'u1' })
    );
  });

  it('Rapid context switch aborts older slow request, prevents stale overwrites, and prevents previous-user leakage', async () => {
    let resolveSlowUserA!: (value: any) => void;
    let slowSignal: AbortSignal | undefined;

    global.fetch = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      if (body.context.key === 'user-a') {
        slowSignal = init.signal ?? undefined;
        return new Promise((resolve) => {
          resolveSlowUserA = resolve;
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          version: 10,
          flags: {
            'new-checkout': { value: false, variant: 'false', reason: { kind: 'FALLTHROUGH' } },
          },
        }),
      });
    });

    const session = new SwitchyardBrowserSession({
      clientKey: 'sy_cli_test',
      baseUrl: 'http://localhost:4000',
      context: { key: 'user-a' },
    });

    session.start();
    expect(session.getSnapshot().isLoading).toBe(true);
    expect(session.getSnapshot().isReady).toBe(false);

    // Switch quickly to user-b while user-a is still pending
    session.updateConfig({
      clientKey: 'sy_cli_test',
      baseUrl: 'http://localhost:4000',
      context: { key: 'user-b' },
    });

    // Previous user-a request must have been aborted
    expect(slowSignal?.aborted).toBe(true);

    // Wait for user-b fast response
    await vi.waitFor(() => {
      expect(session.getSnapshot().isReady).toBe(true);
    });
    expect(session.getSnapshot().flags['new-checkout']?.value).toBe(false);

    // Even if slow user-a response resolves late with true, it MUST NOT overwrite user-b!
    resolveSlowUserA({
      ok: true,
      status: 200,
      json: async () => ({
        version: 9,
        flags: {
          'new-checkout': { value: true, variant: 'true', reason: { kind: 'RULE_MATCH' } },
        },
      }),
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(session.getSnapshot().flags['new-checkout']?.value).toBe(false);
    expect(session.getSnapshot().version).toBe(10);

    // Now switch to user-c: previous user-b flags MUST immediately clear so no leakage occurs while loading
    session.updateConfig({
      clientKey: 'sy_cli_test',
      baseUrl: 'http://localhost:4000',
      context: { key: 'user-c' },
    });
    expect(session.getSnapshot().isReady).toBe(false);
    expect(session.getSnapshot().isLoading).toBe(true);
    expect(session.getSnapshot().flags).toEqual({});

    session.destroy();
  });

  it('Prevents overlapping polling requests when responses are slower than pollIntervalMs', async () => {
    vi.useFakeTimers();
    try {
      let activeRequests = 0;
      let maxConcurrent = 0;
      let completedCount = 0;

      global.fetch = vi.fn().mockImplementation(() => {
        activeRequests++;
        maxConcurrent = Math.max(maxConcurrent, activeRequests);
        return new Promise((resolve) => {
          setTimeout(() => {
            activeRequests--;
            completedCount++;
            resolve({
              ok: true,
              status: 200,
              json: async () => ({
                version: completedCount,
                flags: { f: { value: true, variant: 'true', reason: { kind: 'FALLTHROUGH' } } },
              }),
            });
          }, 1500);
        });
      });

      const session = new SwitchyardBrowserSession({
        clientKey: 'sy_cli_test',
        baseUrl: 'http://localhost:4000',
        context: { key: 'u1' },
        pollIntervalMs: 1000, // shorter than 1500ms fetch latency
      });

      session.start();
      // Advance 1200ms (first request still in flight) + trigger manual refresh() concurrently
      await vi.advanceTimersByTimeAsync(1200);
      expect(maxConcurrent).toBe(1);
      const refreshPromise = session.refresh(); // shares in-flight promise instead of starting a 2nd overlapping request
      expect(maxConcurrent).toBe(1);
      await vi.advanceTimersByTimeAsync(300);
      await refreshPromise;
      expect(completedCount).toBe(1);

      // Advance 1000ms poll delay + 1500ms second fetch
      await vi.advanceTimersByTimeAsync(2500);
      expect(completedCount).toBe(2);
      expect(maxConcurrent).toBe(1);

      session.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Exposes explicit error, stale, and recovery states cleanly', async () => {
    let attempt = 0;
    global.fetch = vi.fn().mockImplementation(async () => {
      attempt++;
      if (attempt === 1) {
        return { ok: false, status: 503 };
      }
      if (attempt === 2) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: 1,
            stale: false,
            flags: { 'dark-mode': { value: true, variant: 'true', reason: { kind: 'FALLTHROUGH' } } },
          }),
        };
      }
      throw new Error('Network disconnected');
    });

    const session = new SwitchyardBrowserSession({
      clientKey: 'sy_cli_test',
      baseUrl: 'http://localhost:4000',
      context: { key: 'u1' },
    });

    await session.refresh();
    // Initial failure: not ready, error populated
    expect(session.getSnapshot().isReady).toBe(false);
    expect(session.getSnapshot().isStale).toBe(false);
    expect(session.getSnapshot().error?.message).toContain('503');

    // Second call succeeds -> recovered
    await session.refresh();
    expect(session.getSnapshot().isReady).toBe(true);
    expect(session.getSnapshot().isStale).toBe(false);
    expect(session.getSnapshot().error).toBeNull();
    expect(session.getSnapshot().flags['dark-mode']?.value).toBe(true);

    // Third call fails transiently -> retains last known flags for same user, marks isStale: true & error
    await session.refresh();
    expect(session.getSnapshot().isReady).toBe(true);
    expect(session.getSnapshot().isStale).toBe(true);
    expect(session.getSnapshot().error?.message).toContain('Network disconnected');
    expect(session.getSnapshot().flags['dark-mode']?.value).toBe(true);

    session.destroy();
  });

  it('Item F: Destroyed session refuses reuse, and refresh() during active polling preserves polling schedule', async () => {
    vi.useFakeTimers();
    try {
      let fetchCalls = 0;
      let abortSignals: AbortSignal[] = [];

      global.fetch = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        fetchCalls++;
        if (init.signal) abortSignals.push(init.signal);
        return new Promise((resolve) => {
          setTimeout(() => {
            resolve({
              ok: true,
              status: 200,
              json: async () => ({
                version: fetchCalls,
                flags: { 'poll-flag': { value: true, variant: 'true', reason: { kind: 'FALLTHROUGH' } } },
              }),
            });
          }, 200);
        });
      });

      const session = new SwitchyardBrowserSession({
        clientKey: 'sy_cli_test',
        baseUrl: 'http://localhost:4000',
        context: { key: 'u1' },
        pollIntervalMs: 1000,
      });

      session.start();
      await vi.advanceTimersByTimeAsync(200);
      expect(fetchCalls).toBe(1);
      expect(session.getSnapshot().isReady).toBe(true);

      // Call manual refresh() BEFORE next poll timer fires -> polling MUST continue afterwards!
      const manualRefresh = session.refresh();
      await vi.advanceTimersByTimeAsync(200);
      await manualRefresh;
      expect(fetchCalls).toBe(2);

      // Subsequent scheduled poll timer STILL fires automatically after pollIntervalMs!
      await vi.advanceTimersByTimeAsync(1200);
      expect(fetchCalls).toBe(3);

      // Destroying session aborts in-flight work and refuses future start()/refresh() reuse
      session.destroy();
      expect(session.isDestroyed()).toBe(true);

      const callsAtDestroy = fetchCalls;
      session.start();
      await session.refresh();
      await vi.advanceTimersByTimeAsync(2000);
      expect(fetchCalls).toBe(callsAtDestroy);
    } finally {
      vi.useRealTimers();
    }
  });
});
