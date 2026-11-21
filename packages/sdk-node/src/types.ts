import { EvaluationContext, EvaluationResult, FlagDefinition } from '@switchyard/eval-core';

export interface SwitchyardClientOptions {
  apiKey: string;
  baseUrl?: string;
  pollIntervalMs?: number; // min 5000, default 30000
  streaming?: boolean;
  requestTimeoutMs?: number; // default 5000
  onError?: (err: Error) => void;
}

export interface SnapshotPayload {
  version: number;
  environment: string;
  flags: Record<string, FlagDefinition>;
}

export type ChangeCallback = (data: { version: number }) => void;
