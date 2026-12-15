import { FlagDefinition, SegmentDefinition } from '@switchyard/eval-core';

export interface SwitchyardAnalyticsOptions {
  enabled?: boolean; // default false; emits aggregated counters (no PII) to POST /sdk/v1/events
  flushIntervalMs?: number; // min 5000, default 30000
  maxBatchSize?: number; // default 200
  closeTimeoutMs?: number; // max drain timeout in close(), default 5000
}

export interface AnalyticsStats {
  bufferedEvents: number;
  queuedBatches: number;
  deliveredBatches: number;
  droppedBatches: number;
  undeliveredEvents: number;
}

export interface SwitchyardClientOptions {
  apiKey: string;
  baseUrl?: string;
  pollIntervalMs?: number; // min 5000, default 30000
  requestTimeoutMs?: number; // default 5000
  maxBackoffMs?: number; // default min(pollIntervalMs * 8, 300000)
  analytics?: SwitchyardAnalyticsOptions;
  onError?: (err: Error) => void;
}

export interface SnapshotPayload {
  version: number;
  environment: string;
  flags: Record<string, FlagDefinition>;
  segments?: Record<string, SegmentDefinition>;
}

export type SnapshotFetchResult =
  | { ok: true; status: 'updated'; version: number; stale: boolean }
  | { ok: true; status: 'not_modified'; version: number; stale: boolean }
  | { ok: false; status: 'transient_error'; error: Error; retryable: true }
  | { ok: false; status: 'fatal_error'; error: Error; code: 'INVALID_KEY' | 'FORBIDDEN'; retryable: false };

export interface SdkStatus {
  isReady: boolean;
  isStale: boolean;
  version: number;
  lastSyncAt: number | null;
  lastError: Error | null;
}

export interface EvaluationCounterEvent {
  flagKey: string;
  variantKey: string;
  reasonKind: string;
  hourBucket: string;
  count: number;
}

export type ChangeCallback = (data: { version: number }) => void;
