# @switchyard/sdk-node

Local-evaluation Node.js SDK for Switchyard with in-memory snapshot caching, ETag / `304 Not Modified` polling, exponential backoff, batched evaluation counter flushing, and guardrail telemetry reporting.

## Installation

```bash
npm install @switchyard/sdk-node
```

## Quick Start

```ts
import { SwitchyardClient } from '@switchyard/sdk-node';

const client = new SwitchyardClient({
  apiKey: process.env.SWITCHYARD_SERVER_KEY!,
  baseUrl: process.env.SWITCHYARD_BASE_URL || 'http://localhost:4000',
  pollIntervalMs: 30_000,
  analytics: { enabled: true },
  onError: (err) => console.error('[Switchyard SDK]', err),
});

const ready = await client.waitForReady({ timeoutMs: 3000 });
if (!ready) {
  console.warn('Switchyard starting in degraded fallback mode');
}

const showNewCheckout = client.isEnabled('new-checkout', { key: 'user-42', plan: 'pro' }, false);
const banner = client.getValue<string>('checkout-banner', { key: 'user-42' }, 'control');

// Optional guardrail health reporting
await client.reportTelemetry({
  flagKey: 'new-checkout',
  metricName: 'error_rate',
  reporterId: process.env.HOSTNAME || 'api-1',
  variantKey: showNewCheckout ? 'true' : 'false',
  value: 0.01,
  sampleSize: 100,
  idempotencyKey: `batch-${Date.now()}`,
  windowStart: new Date(Date.now() - 60_000),
  windowEnd: new Date(),
});

await client.close();
```

## API Surface

- `waitForReady({ timeoutMs? })`: Fetches the initial snapshot and returns `true` only once a valid snapshot is loaded.
- `isEnabled(flagKey, context?, defaultValue?)`: Evaluates boolean flags locally in memory.
- `getValue<T>(flagKey, context?, defaultValue?)`: Evaluates string, number, boolean, or JSON flags locally.
- `evaluate(flagKey, context?, defaultValue?)`: Returns `{ value, variant, reason }`.
- `getStatus()`: Inspects `{ isReady, isStale, version, lastSyncAt, lastError }`.
- `getAnalyticsStats()`: Inspects `{ bufferedEvents, queuedBatches, deliveredBatches, droppedBatches, undeliveredEvents }`.
- `on('change', cb)` / `off('change', cb)`: Subscribe to snapshot version updates.
- `reportTelemetry(input)`: Submits runtime health signals (`error_rate`, `latency_p95_ms`, `evaluation_error_rate`) with optional DDSketch histograms and reporter/variant attribution.
- `close({ flushTimeoutMs? })`: Stops polling and drains queued analytics batches.
