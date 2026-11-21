import {
  evaluate as evaluatePure,
  EvaluationContext,
  EvaluationResult,
  FlagDefinition,
} from '@switchyard/eval-core';
import { Poller } from './poller.js';
import { ChangeCallback, SnapshotPayload, SwitchyardClientOptions } from './types.js';

export class SwitchyardClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly pollIntervalMs: number;
  private readonly requestTimeoutMs: number;
  private readonly onError?: (err: Error) => void;

  private flags = new Map<string, FlagDefinition>();
  private version = 0;
  private etag: string | null = null;
  private isReady = false;
  private poller: Poller | null = null;
  private changeListeners = new Set<ChangeCallback>();
  private initialLoadPromise: Promise<boolean> | null = null;

  constructor(options: SwitchyardClientOptions) {
    if (!options || !options.apiKey || typeof options.apiKey !== 'string') {
      throw new Error('SwitchyardClient requires a valid apiKey string in options');
    }

    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl || 'http://localhost:4000').replace(/\/$/, '');
    this.pollIntervalMs = Math.max(options.pollIntervalMs || 30000, 5000);
    this.requestTimeoutMs = options.requestTimeoutMs || 5000;
    this.onError = options.onError;
  }

  /**
   * Initializes the client and fetches the initial snapshot.
   * Resolves true if snapshot successfully loaded, false on timeout.
   */
  public async waitForReady(options: { timeoutMs?: number } = {}): Promise<boolean> {
    if (this.isReady) return true;

    if (!this.initialLoadPromise) {
      this.initialLoadPromise = this.fetchSnapshot();
      this.initialLoadPromise.then((success) => {
        if (success) {
          this.isReady = true;
          this.startPolling();
        }
      });
    }

    const timeoutMs = options.timeoutMs ?? 3000;
    const timeoutPromise = new Promise<boolean>((resolve) =>
      setTimeout(() => resolve(false), timeoutMs)
    );

    const result = await Promise.race([this.initialLoadPromise, timeoutPromise]);
    if (result) {
      this.isReady = true;
    }
    return this.isReady;
  }

  private startPolling(): void {
    if (this.poller) return;

    this.poller = new Poller({
      intervalMs: this.pollIntervalMs,
      fn: async () => {
        return await this.fetchSnapshot();
      },
      onError: (err) => {
        if (this.onError) {
          this.onError(err);
        }
      },
    });

    this.poller.start();
  }

  /**
   * Fetches snapshot from Switchyard API using ETag
   * Returns false if key is invalid (401), true otherwise.
   */
  public async fetchSnapshot(): Promise<boolean> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);

    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: 'application/json',
      };

      if (this.etag) {
        headers['If-None-Match'] = this.etag;
      }

      const res = await fetch(`${this.baseUrl}/sdk/v1/snapshot`, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      if (res.status === 304) {
        // Not modified, cached snapshot remains fresh
        return true;
      }

      if (res.status === 401) {
        const err = new Error('Switchyard API key is invalid or revoked (401)');
        (err as any).code = 'INVALID_KEY';
        if (this.onError) this.onError(err);
        return false; // Stop polling
      }

      if (!res.ok) {
        throw new Error(`Failed to fetch snapshot: HTTP ${res.status} ${res.statusText}`);
      }

      const data = (await res.json()) as SnapshotPayload;
      if (!data || typeof data.version !== 'number' || typeof data.flags !== 'object') {
        throw new Error('Received malformed snapshot from Switchyard API');
      }

      // Atomically update in-memory state
      const nextFlags = new Map<string, FlagDefinition>();
      for (const [key, flag] of Object.entries(data.flags)) {
        nextFlags.set(key, flag);
      }

      const previousVersion = this.version;
      this.flags = nextFlags;
      this.version = data.version;
      this.etag = res.headers.get('ETag');
      this.isReady = true;

      if (previousVersion !== this.version && previousVersion > 0) {
        this.emitChange({ version: this.version });
      }

      return true;
    } catch (err: any) {
      if (this.onError && err instanceof Error) {
        this.onError(err);
      }
      return true; // Keep retrying on transient errors
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Synchronously evaluates a boolean flag
   */
  public isEnabled(
    flagKey: string,
    context: EvaluationContext = {},
    defaultValue = false
  ): boolean {
    const res = this.evaluate(flagKey, context, defaultValue);
    if (typeof res.value === 'boolean') {
      return res.value;
    }
    return defaultValue;
  }

  /**
   * Synchronously evaluates flag of any kind (string, number, json, boolean)
   */
  public getValue<T = unknown>(
    flagKey: string,
    context: EvaluationContext = {},
    defaultValue: T = false as unknown as T
  ): T {
    const res = this.evaluate(flagKey, context, defaultValue);
    return (res.value !== undefined ? res.value : defaultValue) as T;
  }

  /**
   * Full synchronous evaluation returning variant, value, and reason
   */
  public evaluate(
    flagKey: string,
    context: EvaluationContext = {},
    defaultValue: unknown = false
  ): EvaluationResult {
    if (!this.isReady || !this.flags.has(flagKey)) {
      const errorKind = !this.isReady ? 'NOT_READY' : 'FLAG_NOT_FOUND';
      return {
        variant: '',
        value: defaultValue,
        reason: { kind: 'ERROR', error: errorKind },
      };
    }

    const flag = this.flags.get(flagKey)!;
    return evaluatePure(flag, context, defaultValue);
  }

  public on(event: 'change', cb: ChangeCallback): void {
    if (event === 'change') {
      this.changeListeners.add(cb);
    }
  }

  public off(event: 'change', cb: ChangeCallback): void {
    if (event === 'change') {
      this.changeListeners.delete(cb);
    }
  }

  private emitChange(data: { version: number }): void {
    for (const cb of this.changeListeners) {
      try {
        cb(data);
      } catch (err) {
        if (this.onError && err instanceof Error) {
          this.onError(err);
        }
      }
    }
  }

  /**
   * Stops polling and releases all network & timer handles
   */
  public async close(): Promise<void> {
    if (this.poller) {
      this.poller.stop();
      this.poller = null;
    }
    this.changeListeners.clear();
  }
}
