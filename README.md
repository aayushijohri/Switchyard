# Switchyard

> **Feature Flag & Remote Configuration Platform**
> Ship behind flags, run deterministic SHA-256 rollouts, enforce production approvals, and evaluate flags locally in memory with bounded propagation guarantees and ACID audit trails.

---

## 1. Architecture Overview

Switchyard is built as a modular monolith inside an npm workspaces monorepo:

```mermaid
flowchart TD
    subgraph ControlPlane["Control Plane"]
        Dashboard["React Dashboard (Vite + Tailwind)"] -->|"REST + JWT + HttpOnly Cookie"| API["Express 4 API Server"]
        API -->|"Prisma ORM (ACID + Optimistic Locks)"| DB[("PostgreSQL 16")]
    end

    subgraph DataPlane["Data Plane (Host Application Process)"]
        CustomerApp["Host Application / Demo Store"] -->|"Sync Method Call (~0.38-7.05µs)"| NodeSDK["@switchyard/sdk-node"]
        NodeSDK -->|"Pure Evaluation Engine"| EvalCore["@switchyard/eval-core"]
        NodeSDK -->|"In-Memory Snapshot + Segment Map"| SnapshotState[("Cached JSON Snapshot")]
    end

    API -->|"GET /sdk/v1/snapshot (ETag 304 / Bounded 2s API TTL + SDK Poll)"| NodeSDK
    NodeSDK -->|"POST /sdk/v1/events (Opt-In Idempotent Server Batches)"| API
    BrowserApp["Browser React Client"] -->|"POST /sdk/v1/evaluate (Publishable Client Key)"| API
```

- **Control Plane (`apps/api`, `apps/dashboard`)**: Manages flags, variants, reusable segments, scheduled changes, production approvals, rollout guardrails, API keys, and append-only audit logs inside PostgreSQL 16.
- **Data Plane (`packages/sdk-node`, `packages/sdk-react`, `packages/eval-core`)**:
  - `@switchyard/sdk-node` evaluates flags locally in process memory using `@switchyard/eval-core` with zero per-call network I/O, bounded exponential backoff with jitter, stale-snapshot preservation on outages, and opt-in batched counter telemetry.
  - `@switchyard/sdk-react` evaluates remotely via publishable client keys (`sy_cli_...`) using abortable generation-guarded requests so rules and salts never ship to browser bundles.

---

## 2. Prerequisites & Technology Stack

### Prerequisites
- **Node.js**: v20.x or higher (verified on v22.21.0)
- **Package Manager**: npm v10.x or higher
- **PostgreSQL 16**: Local container via Docker Compose (`docker-compose.yml`) or managed PostgreSQL (e.g., Neon)

### Technology Stack
- **Frontend**: React 18, Vite, TypeScript, Tailwind CSS, TanStack Query, Lucide Icons
- **Backend**: Node.js 20+, Express 4, TypeScript, Prisma ORM, PostgreSQL 16, Pino, Helmet, Zod
- **Packages**: `@switchyard/eval-core`, `@switchyard/sdk-node`, `@switchyard/sdk-react`
- **Demo**: Parcel & Co. storefront (`apps/demo-store`) integrating `@switchyard/sdk-node`
- **Testing & Quality**: Vitest, Supertest, ESLint, Prettier

---

## 3. Local Setup & Quick Start

```bash
# 1. Clone and install dependencies
git clone <repo-url> switchyard && cd switchyard
npm install

# 2. Start PostgreSQL 16 container (Docker Desktop)
docker compose up -d

# 3. Configure environment variables
cp .env.example .env
# Generate 32-byte hex secrets for JWT_ACCESS_SECRET and JWT_REFRESH_SECRET:
# node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# Also ensure apps/api/.env has DATABASE_URL if running Prisma CLI from apps/api directly.

# 4. Generate Prisma client, apply migrations, and build workspace packages
npx --workspace=@switchyard/api prisma generate
npx --workspace=@switchyard/api prisma migrate deploy
npm run build

# 5. Start API (port 4000), Dashboard (port 5173), and Demo Store (port 3001)
npm run dev:api
npm run dev:dashboard
npm run dev:demo
```

- **Dashboard & Marketing Site**: `http://localhost:5173`
- **API Server**: `http://localhost:4000` (`/healthz`, `/readyz`)
- **Demo Store (Parcel & Co.)**: `http://localhost:3001`

---

## 4. Environment Variables

| Variable | Description | Example / Default |
| :--- | :--- | :--- |
| `PORT` | API HTTP port | `4000` |
| `NODE_ENV` | `development`, `production`, or `test` | `development` |
| `APP_ORIGIN` | Allowed CORS origin(s), comma-separated | `http://localhost:5173` |
| `TRUST_PROXY` | Express `trust proxy` setting (`false`, `true`, hop count, or CIDR) | `false` (explicitly configure when behind a reverse proxy) |
| `LOG_LEVEL` | Pino log level | `info` |
| `DATABASE_URL` | PostgreSQL 16 connection string | `postgresql://postgres:postgres@localhost:5432/switchyard?schema=public` |
| `JWT_ACCESS_SECRET` | Min 32-char secret for signing 15m access JWTs | Generate 32-byte random hex |
| `JWT_REFRESH_SECRET` | Min 32-char secret for refresh token validation | Generate 32-byte random hex |
| `BCRYPT_COST` | Password hashing cost factor (4..16) | `12` |
| `SWITCHYARD_SERVER_KEY` | Server SDK key (`sy_srv_...`) for `apps/demo-store` | Generated from Dashboard (`API Keys & SDK`) |
| `SWITCHYARD_BASE_URL` | API base URL used by `apps/demo-store` | `http://localhost:4000` |
| `VITE_DEMO_URL` | Public URL for Demo Store links in Dashboard (`null` in prod if unset) | `http://localhost:3001` |
| `VITE_API_URL` | Public API URL shown in SDK snippets (falls back to origin in prod) | `http://localhost:4000` |

---

## 5. Verification, Testing & Benchmark

### Commands
```bash
npm run lint                                        # ESLint across monorepo
npm run typecheck                                   # tsc --noEmit across workspaces
npm run build                                       # Build all 6 workspaces
npx --workspace=@switchyard/api prisma validate     # Validate Prisma schema
npx --workspace=@switchyard/api prisma migrate status
npm run test:unit                                   # Pure unit & UI component suites (no DB required)
npm run test:integration                            # PostgreSQL integration suites (requires Postgres)
npm run test:built                                  # Built ESM server smoke tests
npm run test:e2e                                    # Playwright browser E2E suite (requires built apps & Postgres)
npm run bench                                       # In-process @switchyard/eval-core microbenchmark
npm run load-test -- --self-test                    # Real HTTP /sdk/v1/snapshot & /evaluate load test
docker compose up --build                           # Full-stack Docker Compose (Postgres, API, Dashboard, Demo Store)
```

### Verified Test Coverage (95 Tests across 14 Files — 0 Skipped)
Executed against live PostgreSQL 16 (`localhost:5432`) and real Express HTTP servers:

| Suite | Tests | Scope |
| :--- | :---: | :--- |
| `packages/eval-core/test/eval-core.test.ts` | 27 | SHA-256 uniformity (100k keys), monotonic rollouts, all 12 operators + `segmentMatch`/`segmentNotMatch`, JSON `null` variant preservation, prototype/own-property safety, scalar bucketing identity |
| `packages/sdk-node/test/sdk-node.test.ts` | 12 | Typed `SnapshotFetchResult`, `waitForReady` refusal on initial outage, stale snapshot retention, backoff with jitter on returned & thrown errors, 304 ETags, opt-in batched counter flush (`batchId`), shutdown cleanup |
| `packages/sdk-react/test/sdk-react.test.ts` | 4 | `AbortController` cancellation, generation guards against out-of-order context switches, clearing previous-user flags during reload, sequential polling |
| `apps/demo-store/test/demo-store.test.ts` | 2 | Query & remote flag XSS HTML escaping, truthful `getStatus()` SDK state badge |
| `apps/dashboard/test/dashboard.test.ts` | 3 | IANA wall-clock -> UTC timezone conversion (`Asia/Kolkata`, `America/New_York`, `Europe/London`), DST spring-forward rejection & fall-back handling, `resolveDemoUrl` / `resolveSdkApiBaseUrl` localhost leak guard |
| `apps/api/test/api-foundation.test.ts` | 6 | `/healthz`, `/readyz`, centralized Zod/error formatting, validated `X-Request-Id` |
| `apps/api/test/auth-rbac.test.ts` | 6 | Bcrypt cost 12, 15m JWTs, refresh cookies, RBAC hierarchy (`viewer` < `editor` < `owner`), rate limiting (HTTP 429) |
| `apps/api/test/sdk-cache.test.ts` | 2 | Base62 `sy_srv_` / `sy_cli_` generation, SHA-256 hashing, versioned cache invalidation |
| `apps/api/test/postgres-integration.test.ts` | 8 | Live Postgres connectivity, signup ACID transaction + rollback, flag & config persistence, hashed API keys, audit logs, HTTP 409 optimistic concurrency, tenant isolation |
| `apps/api/test/end-to-end-workflow.test.ts` | 1 | 21-step unmocked E2E flow: signup -> flag rollout 25% -> Node SDK fetch -> 1,000-user eval -> rollout 50% -> monotonic check -> kill switch -> audit verification -> cross-tenant 404 |
| `apps/api/test/phase1-correctness.test.ts` | 4 | Every SDK mutation bumps `snapshotVersion`, `restoreRevision` preserves `enabled`, variant-reference checks across rollouts, `304` + `X-Switchyard-Stale`, cursor pagination & `422` validation |
| `apps/api/test/phase2-security-concurrency.test.ts` | 7 | Concurrent refresh-token single-winner rotation, live membership revocation, concurrent last-owner `FOR UPDATE` protection, 5s key revocation TTL, shared Postgres rate-limit buckets, audit falsy/Date/secret sanitization, client vs server SDK isolation |
| `apps/api/test/phase4-capabilities.test.ts` | 4 | Reusable segments & `snapshotVersion` sync, production approval policy + self-approval guard, idempotent scheduled execution across concurrent workers, rollout guardrails + ingested counter analytics + stale flag lifecycle |
| `apps/api/test/final-hardening.test.ts` | 9 | Client-key rejection & mandatory idempotent `batchId` on `/sdk/v1/events`, DDSketch p95 guardrail aggregation + strict window containment + locked `evaluateGuardrail()` config consistency (`threshold`/`windowMinutes`/`minSampleSize`/`metricName`/`operator` + single-rollback concurrency) + separation from coarse hourly `evaluation_counts`, `FOR UPDATE` re-arm bypass/race protection, committed approval expiry before `409`, missing-target `flag.schedule.failed` audit + cursor pagination |

### Propagation & Consistency Bounds
- **API Snapshot Cache (`SNAPSHOT_API_CACHE_TTL_MS`)**: Bounded to **2,000 ms (2s)** across multi-instance API deployments via version-keyed cache entries (`${environmentId}:v${snapshotVersion}`). Local writes invalidate the writing instance immediately.
- **Node SDK Poll Interval**: Minimum **5,000 ms (5s)**, default **30,000 ms (30s)** using conditional `If-None-Match` ETags (`304 Not Modified`). Worst-case steady-state propagation across separate API instances and SDK clients is `2s + pollIntervalMs`.
- **API Key Revocation Propagation (`API_KEY_CACHE_TTL_MS`)**: Immediate (`0 ms`) on the instance processing the revoke request; bounded to **5,000 ms (5s)** across all other API instances.
- **Evaluation Telemetry & Guardrails**: `@switchyard/sdk-node` aggregates evaluation counters in memory (`flagKey`, `variantKey`, `reasonKind`, `hourBucket`, `count`) and flushes mandatory idempotent `batchId` payloads to `POST /sdk/v1/events` **using server keys (`sy_srv_`) only when `analytics: { enabled: true }` is configured** (no user context PII; browser client keys cannot post to `/events`). Remote React SDK calls (`POST /sdk/v1/evaluate`) count directly on the API server. Rollout guardrails use verified granular `telemetry_samples` (and mergeable DDSketch histograms via `histogramBuckets` for `latency_p95_ms`, never averaging percentile summaries), require complete telemetry window containment inside the observation window (`windowStart >= windowCutoff`, span `<= windowMinutes`), never evaluate automated rollbacks from coarse hourly `evaluation_counts`, lock `rollout_guardrails` `FOR UPDATE` before making evaluation decisions, transition atomically `armed` -> `triggered` (`actorUserId: null` system audit), and require explicit re-arming (`POST /guardrails/:id/rearm`).

### Reproducible `eval-core` Benchmark
Executed after `npm run build` via `npm run bench` (`scripts/benchmark.mjs`, `Node.js v22.21.0`, `win32 x64`, `13th Gen Intel Core i5-13420H` 12 vCPU). Methodology: schema-validated fixtures (`FlagEnvironmentConfigSchema`, `SegmentInputSchema`), `10,000` JIT warmup evaluations followed by `100` timed batches of `1,000` evaluations (`100,000` evals per case):
- **Disabled flag (kill switch short-circuit)**: `2,645,776 ops/sec` (`0.3780 µs` mean, `0.3192 µs` p50 batch, `0.7594 µs` p95 batch)
- **Simple boolean flag (fallthrough variant)**: `2,602,195 ops/sec` (`0.3843 µs` mean, `0.1571 µs` p50 batch, `1.1557 µs` p95 batch)
- **Multi-clause targeting rule evaluation**: `1,812,280 ops/sec` (`0.5518 µs` mean, `0.3834 µs` p50 batch, `1.4230 µs` p95 batch)
- **Segment lookup + SHA-256 rollout allocation**: `141,936 ops/sec` (`7.0454 µs` mean, `6.9444 µs` p50 batch, `9.4772 µs` p95 batch)

*In-process microbenchmark only: synchronous `@switchyard/eval-core` evaluation in Node.js memory (zero HTTP, zero Express middleware, zero PostgreSQL). Use `npm run load-test -- --self-test` (`scripts/load-test.mjs`) to measure real HTTP `/sdk/v1/snapshot` and `/sdk/v1/evaluate` throughput and latency percentiles.*

---

## 6. SDK Usage Examples

### Node.js SDK (`@switchyard/sdk-node` — Local Evaluation)
```typescript
import { SwitchyardClient } from '@switchyard/sdk-node';

const client = new SwitchyardClient({
  apiKey: process.env.SWITCHYARD_SERVER_KEY!, // sy_srv_...
  baseUrl: process.env.SWITCHYARD_BASE_URL,
  pollIntervalMs: 30000,
  analytics: { enabled: true, flushIntervalMs: 30000 },
  onError: (err) => console.warn('[Switchyard]', err.message),
});

const ready = await client.waitForReady({ timeoutMs: 3000 });
const showNewCheckout = client.isEnabled('new-checkout', {
  key: user.id,
  plan: user.plan,
  country: user.country,
});
```

### React SDK (`@switchyard/sdk-react` — Remote Publishable Evaluation)
```tsx
import { SwitchyardProvider, useFlagDetail } from '@switchyard/sdk-react';

function AppRoot({ user }) {
  return (
    <SwitchyardProvider
      clientKey={import.meta.env.VITE_SWITCHYARD_CLIENT_KEY} // sy_cli_...
      context={{ key: user.id, plan: user.plan }}
      baseUrl="http://localhost:4000"
      pollIntervalMs={30000}
    >
      <Checkout />
    </SwitchyardProvider>
  );
}

function Checkout() {
  const { value, isLoading, isStale } = useFlagDetail<boolean>('new-checkout', false);
  if (isLoading) return <span>Loading...</span>;
  return value ? <ExpressCheckout stale={isStale} /> : <StandardCheckout />;
}
```

---

## 7. Parcel & Co. Demo Walkthrough

1. Sign up at `http://localhost:5173/signup` (creates organization, owner membership, and `my-first-project`).
2. Create flags `new-checkout` (boolean), `checkout-banner` (string), `max-cart-items` (number), and `shipping-options` (JSON) in `production`.
3. Generate a Server API Key (`sy_srv_...`) under **API Keys & SDK** -> **Production**.
4. Set `SWITCHYARD_SERVER_KEY` in `.env` and start `npm run dev:demo` (`http://localhost:3001`).
5. Toggle `new-checkout`, configure percentage rollouts or segments in the dashboard, wait up to `pollIntervalMs`, and reload Parcel & Co. to observe real UI changes (plus truthful SDK connection state and HTML-escaped context inputs).
6. Submit simulated checkouts on Parcel & Co. (explicitly labeled as a demo simulation — no orders or charges occur).

---

## 8. Known Limitations

- **Client-side telemetry vs opt-in**: Local evaluations inside `@switchyard/sdk-node` report aggregate counts only when `analytics: { enabled: true }` is enabled; zero analytics rows mean telemetry has not been emitted yet, not that the service is unhealthy.
- **No SSE/WebSocket streaming push**: Snapshot propagation relies on HTTP `ETag`/`304` polling (`pollIntervalMs >= 5000ms`) paired with a `2s` bounded server snapshot cache TTL.
- **Telemetry ingestion required for guardrails**: Rollout guardrails evaluate metrics posted to `/sdk/v1/telemetry` (such as error rate or p95 latency) and refuse automated rollback when samples are missing or below minimum sample volume.
- **Out of scope by design**: No Redis/Kafka microservices, no SSO/SAML, no billing integration, and no Bayesian/frequentist statistical significance engine.
