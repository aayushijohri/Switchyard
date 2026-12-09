import { randomUUID } from 'node:crypto';
import {
  evaluate as evaluatePure,
  EvaluationContext,
  EvaluationResult,
  FlagDefinition,
  SegmentDefinition,
} from '@switchyard/eval-core';
import { Poller, PollStepResult } from './poller.js';
import {
  ChangeCallback,
  EvaluationCounterEvent,
  SdkStatus,
  SnapshotFetchResult,
  SnapshotPayload,
  SwitchyardClientOptions,
} from './types.js';

function getHourBucketIso(date = new Date()): string {
  const bucketed = new Date(date);
  bucketed.setUTCMinutes(0, 0, 0);
  return bucketed.toISOString();
}

export class SwitchyardClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly pollIntervalMs: number;
  private readonly requestTimeoutMs: number;
  private readonly maxBackoffMs?: number;
  private readonly analyticsEnabled: boolean;
  private readonly analyticsFlushIntervalMs: number;
  private readonly analyticsMaxBatchSize: number;
  private readonly onError?: (err: Error) => void;

  private flags = new Map<string, FlagDefinition>();
  private segments: Record<string, SegmentDefinition> = {};
  private version = 0;
  private etag: string | null = null;
  private isReady = false;
  private isStale = false;
  private lastSyncAt: number | null = null;
  private lastError: Error | null = null;
  private poller: Poller | null = null;
  private analyticsTimer: NodeJS.Timeout | null = null;
  private analyticsBuffer = new Map<string, EvaluationCounterEvent>();
  private failedAnalyticsBatches: Array<{ batchId: string; events: EvaluationCounterEvent[] }> = [];
  private closed = false;
  private changeListeners = new Set<ChangeCallback>();
  private initialLoadPromise: Promise<SnapshotFetchResult> | null = null;

  constructor(options: SwitchyardClientOptions) {
    if (!options || !options.apiKey || typeof options.apiKey !== 'string') {
      throw new Error('SwitchyardClient requires a valid apiKey string in options');
    }

    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl || 'http://localhost:4000').replace(/\/$/, '');
    this.pollIntervalMs = Math.max(options.pollIntervalMs || 30000, 5000);
    this.requestTimeoutMs = options.requestTimeoutMs || 5000;
    this.maxBackoffMs = options.maxBackoffMs;
    this.analyticsEnabled = Boolean(options.analytics?.enabled);
    this.analyticsFlushIntervalMs = Math.max(options.analytics?.flushIntervalMs ?? 30000, 5000);
    this.analyticsMaxBatchSize = Math.max(options.analytics?.maxBatchSize ?? 200, 1);
    this.onError = options.onError;
  }

  public getStatus(): SdkStatus {
    return {
      isReady: this.isReady,
      isStale: this.isStale,
      version: this.version,
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError,
    };
  }

  public async waitForReady(options: { timeoutMs?: number } = {}): Promise<boolean> {
    if (this.closed) return false;
    if (this.isReady) return true;

    if (!this.initialLoadPromise) {
      this.initialLoadPromise = this.fetchSnapshot().then((result) => {
        if (this.closed) return result;
        if (result.ok) {
          this.startPolling(false);
          this.startAnalyticsFlushLoop();
        } else if (result.retryable) {
          this.initialLoadPromise = null;
          this.startPolling(true);
          this.startAnalyticsFlushLoop();
        }
        return result;
      });
    }

    const timeoutMs = options.timeoutMs ?? 3000;
    let timeoutHandle: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<'TIMEOUT'>((resolve) => {
      timeoutHandle = setTimeout(() => resolve('TIMEOUT'), timeoutMs);
      if (typeof timeoutHandle.unref === 'function') {
        timeoutHandle.unref();
      }
    });

    try {
      const winner = await Promise.race([this.initialLoadPromise, timeoutPromise]);
      if (winner === 'TIMEOUT') {
        return this.isReady;
      }
      return winner.ok && this.isReady;
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  private startPolling(withInitialBackoff: boolean): void {
    if (this.poller || this.closed) return;

    this.poller = new Poller({
      intervalMs: this.pollIntervalMs,
      maxBackoffMs: this.maxBackoffMs,
      fn: async (): Promise<PollStepResult> => {
        const res = await this.fetchSnapshot();
        if (res.ok) return 'ok';
        return res.retryable ? 'retry' : 'stop';
      },
      onError: (err) => {
        if (this.onError) {
          this.onError(err);
        }
      },
    });

    if (withInitialBackoff) {
      this.poller.startWithBackoff();
    } else {
      this.poller.start();
    }
  }

  private startAnalyticsFlushLoop(): void {
    if (!this.analyticsEnabled || this.analyticsTimer || this.closed) return;
    this.analyticsTimer = setInterval(() => {
      void this.flushAnalytics();
    }, this.analyticsFlushIntervalMs);
    if (typeof this.analyticsTimer.unref === 'function') {
      this.analyticsTimer.unref();
    }
  }

  private recordLocalEvaluation(flagKey: string, res: EvaluationResult): void {
    if (!this.analyticsEnabled || !this.isReady) return;
    const hourBucket = getHourBucketIso();
    const variantKey = res.variant || '__default__';
    const reasonKind = res.reason?.kind || 'UNKNOWN';
    const mapKey = `${flagKey}|${variantKey}|${reasonKind}|${hourBucket}`;

    const existing = this.analyticsBuffer.get(mapKey);
    if (existing) {
      existing.count += 1;
    } else {
      if (this.analyticsBuffer.size >= 5000) {
        // Bound local memory if flush cannot keep up
        const oldestKey = this.analyticsBuffer.keys().next().value;
        if (oldestKey !== undefined) {
          this.analyticsBuffer.delete(oldestKey);
        }
      }
      this.analyticsBuffer.set(mapKey, {
        flagKey,
        variantKey,
        reasonKind,
        hourBucket,
        count: 1,
      });
    }

    if (this.analyticsBuffer.size >= this.analyticsMaxBatchSize) {
      void this.flushAnalytics();
    }
  }

  /**
   * Flushes aggregated privacy-safe evaluation counters (zero user context/PII) to POST /sdk/v1/events.
   * Uses a stable batchId across retries so server-side ingestion remains idempotent.
   */
  public async flushAnalytics(): Promise<void> {
    if (this.analyticsBuffer.size > 0) {
      const events = Array.from(this.analyticsBuffer.values()).slice(0, 500);
      for (const evt of events) {
        this.analyticsBuffer.delete(`${evt.flagKey}|${evt.variantKey}|${evt.reasonKind}|${evt.hourBucket}`);
      }
      if (this.failedAnalyticsBatches.length < 20) {
        this.failedAnalyticsBatches.push({ batchId: randomUUID(), events });
      }
    }

    if (this.failedAnalyticsBatches.length === 0) return;

    const batch = this.failedAnalyticsBatches[0]!;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}/sdk/v1/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ batchId: batch.batchId, events: batch.events }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Analytics flush failed: HTTP ${res.status}`);
      }
      this.failedAnalyticsBatches.shift();
    } catch (err) {
      if (this.onError && err instanceof Error) {
        this.onError(err);
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Reports genuine runtime telemetry (error rate or latency p95 + optional DDSketch buckets) for guardrail evaluation.
   */
  public async reportTelemetry(input: {
    flagKey: string;
    metricName: 'error_rate' | 'latency_p95_ms' | 'evaluation_error_rate';
    value: number;
    sampleSize: number;
    histogramBuckets?: { alpha?: number; buckets: Record<string, number> };
    idempotencyKey?: string;
    windowStart: Date | string;
    windowEnd: Date | string;
  }): Promise<boolean> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}/sdk/v1/telemetry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          ...input,
          windowStart: input.windowStart instanceof Date ? input.windowStart.toISOString() : input.windowStart,
          windowEnd: input.windowEnd instanceof Date ? input.windowEnd.toISOString() : input.windowEnd,
        }),
        signal: controller.signal,
      });
      return res.ok;
    } catch (err) {
      if (this.onError && err instanceof Error) {
        this.onError(err);
      }
      return false;
    } finally {
      clearTimeout(timeout);
    }
  }

  public async fetchSnapshot(): Promise<SnapshotFetchResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);

    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: 'application/json',
      };

      if (this.etag && this.isReady) {
        headers['If-None-Match'] = this.etag;
      }

      const res = await fetch(`${this.baseUrl}/sdk/v1/snapshot`, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      const serverStale = res.headers.get('X-Switchyard-Stale') === 'true';

      if (res.status === 304) {
        if (!this.isReady) {
          const err = new Error('Received 304 Not Modified without a local snapshot');
          this.lastError = err;
          if (this.onError) this.onError(err);
          return { ok: false, status: 'transient_error', error: err, retryable: true };
        }
        this.isStale = serverStale;
        this.lastSyncAt = Date.now();
        this.lastError = null;
        return {
          ok: true,
          status: 'not_modified',
          version: this.version,
          stale: serverStale,
        };
      }

      if (res.status === 401 || res.status === 403) {
        const code = res.status === 401 ? 'INVALID_KEY' : 'FORBIDDEN';
        const err = new Error(`Switchyard API key rejected (${res.status})`);
        (err as Error & { code?: string }).code = code;
        this.lastError = err;
        if (this.onError) this.onError(err);
        if (this.poller) {
          this.poller.stop();
          this.poller = null;
        }
        return { ok: false, status: 'fatal_error', error: err, code, retryable: false };
      }

      if (!res.ok) {
        throw new Error(`Failed to fetch snapshot: HTTP ${res.status} ${res.statusText}`);
      }

      const data = (await res.json()) as SnapshotPayload;
      if (
        !data ||
        typeof data.version !== 'number' ||
        typeof data.flags !== 'object' ||
        data.flags === null ||
        Array.isArray(data.flags)
      ) {
        throw new Error('Received malformed snapshot from Switchyard API');
      }

      const nextFlags = new Map<string, FlagDefinition>();
      for (const [key, flag] of Object.entries(data.flags)) {
        nextFlags.set(key, flag);
      }

      const nextSegments: Record<string, SegmentDefinition> =
        data.segments && typeof data.segments === 'object' && !Array.isArray(data.segments) ? data.segments : {};

      const previousVersion = this.version;
      const wasReady = this.isReady;
      this.flags = nextFlags;
      this.segments = nextSegments;
      this.version = data.version;
      this.etag = res.headers.get('ETag');
      this.isReady = true;
      this.isStale = serverStale;
      this.lastSyncAt = Date.now();
      this.lastError = null;

      if (wasReady && previousVersion !== this.version) {
        this.emitChange({ version: this.version });
      }

      return {
        ok: true,
        status: 'updated',
        version: this.version,
        stale: serverStale,
      };
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.lastError = error;
      if (this.isReady) {
        this.isStale = true;
      }
      if (this.onError) {
        this.onError(error);
      }
      return { ok: false, status: 'transient_error', error, retryable: true };
    } finally {
      clearTimeout(timeout);
    }
  }

  public isEnabled(flagKey: string, context: EvaluationContext = {}, defaultValue = false): boolean {
    const res = this.evaluate(flagKey, context, defaultValue);
    if (typeof res.value === 'boolean') {
      return res.value;
    }
    return defaultValue;
  }

  public getValue<T = unknown>(
    flagKey: string,
    context: EvaluationContext = {},
    defaultValue: T = false as unknown as T
  ): T {
    const res = this.evaluate(flagKey, context, defaultValue);
    return (res.value !== undefined ? res.value : defaultValue) as T;
  }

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
    const res = evaluatePure(flag, context, defaultValue, this.segments);
    this.recordLocalEvaluation(flagKey, res);
    return res;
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

  public async close(): Promise<void> {
    this.closed = true;
    if (this.poller) {
      this.poller.stop();
      this.poller = null;
    }
    if (this.analyticsTimer) {
      clearInterval(this.analyticsTimer);
      this.analyticsTimer = null;
    }
    if (this.analyticsEnabled) {
      await this.flushAnalytics();
    }
    this.changeListeners.clear();
  }
}
