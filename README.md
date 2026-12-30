# Switchyard

> **Feature Flag & Remote Configuration Platform**
> Ship behind flags, run deterministic SHA-256 rollouts, enforce production approvals with audited owner break-glass kill switches, and evaluate flags locally in memory with bounded propagation guarantees and append-only audit trails.

- **Live Dashboard & API**: https://switchyard-app.onrender.com
- **Live Demo Store (Parcel & Co.)**: https://switchyard-demo-store.onrender.com *(connected via `@switchyard/sdk-node`; free-tier services may take ~30–60s to wake after idle)*

## Live Dashboard Preview

Captured from the live deployment at https://switchyard-app.onrender.com.

### Dashboard Overview
![Switchyard Dashboard Overview](README-assets/dashboard-overview.png)

### Feature Flags
![Switchyard Feature Flags](README-assets/feature-flags.png)

---

## 1. Architecture Overview

Switchyard is built as a modular monolith inside an npm workspaces monorepo:

```mermaid
flowchart TD
    subgraph ControlPlane["Control Plane"]
        Dashboard["React Dashboard (Vite + Tailwind)"] -->|"REST + JWT + HttpOnly Cookie"| API["Express 4 API Server"]
        API -->|"Prisma ORM (Least-Privilege DB Role + ACID)"| DB[("PostgreSQL 16")]
    end

    subgraph DataPlane["Data Plane (Host Application Process)"]
        CustomerApp["Host Application / Demo Store"] -->|"Sync Method Call (~0.41-10.23µs)"| NodeSDK["@switchyard/sdk-node"]
        NodeSDK -->|"Pure Evaluation Engine"| EvalCore["@switchyard/eval-core"]
        NodeSDK -->|"In-Memory Snapshot + Segment Map"| SnapshotState[("Cached JSON Snapshot")]
    end

    API -->|"GET /sdk/v1/snapshot (ETag 304 / Bounded 2s API TTL + SDK Poll)"| NodeSDK
    NodeSDK -->|"POST /sdk/v1/events (Opt-In Idempotent Server Batches)"| API
    BrowserApp["Browser React Client"] -->|"POST /sdk/v1/evaluate (Publishable Client Key)"| API
```

- **Control Plane (`apps/api`, `apps/dashboard`)**: Manages flags, variants, reusable segments, scheduled changes, production approvals, audited owner emergency break-glass disables, rollout guardrails, API keys, multi-organization workspaces, and append-only audit logs inside PostgreSQL 16.
- **Data Plane (`packages/sdk-node`, `packages/sdk-react`, `packages/eval-core`)**:
  - `@switchyard/sdk-node` evaluates flags locally in process memory using `@switchyard/eval-core` with zero per-call network I/O, bounded exponential backoff with jitter, stale-snapshot preservation on outages, and opt-in batched counter telemetry.
  - `@switchyard/sdk-react` evaluates remotely via publishable client keys (`sy_cli_...`) using abortable generation-guarded requests so rules and salts never ship to browser bundles.

---

## 2. Prerequisites & Technology Stack

### Prerequisites
- **Node.js**: v20.x or higher (verified on v22.21.0)
- **Package Manager**: npm v10.x or higher
- **PostgreSQL 16**: Local container via Docker Compose (`docker-compose.yml` + `docker-compose.dev.yml`) or managed PostgreSQL

### Technology Stack
- **Frontend**: React 18, Vite, TypeScript, Tailwind CSS, TanStack Query, Lucide Icons
- **Backend**: Node.js 20+, Express 4, TypeScript, Prisma ORM, PostgreSQL 16, Pino, Helmet, Zod
- **Packages**: `@switchyard/eval-core`, `@switchyard/sdk-node`, `@switchyard/sdk-react`
- **Demo**: Parcel & Co. storefront (`apps/demo-store`) integrating `@switchyard/sdk-node`
- **Testing & Quality**: Vitest, Supertest, Playwright, ESLint, Prettier

---

## 3. Local Setup & Quick Start

```bash
# 1. Clone and install dependencies
git clone <repo-url> switchyard && cd switchyard
npm install

# 2. Configure environment variables (NEVER commit .env)
cp .env.example .env
# Generate 32-byte hex secrets for JWT_ACCESS_SECRET and JWT_REFRESH_SECRET:
# node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# Set strong passwords for POSTGRES_PASSWORD and SWITCHYARD_APP_DB_PASSWORD.
# Ensure apps/api/.env has DATABASE_URL if running Prisma CLI directly from apps/api.

# 3. Start PostgreSQL 16 container (local loopback binding via docker-compose.dev.yml)
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres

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

### Production / Full-Stack Docker Compose
`docker-compose.yml` separates migration duties (`migrate` service running `scripts/docker-migrate.mjs`) from the runtime `api` container (which connects as least-privilege database role `switchyard_app`, never `postgres` superuser, and does not bind Postgres publicly):

```bash
docker compose --env-file .env up -d --build
```

### Free-Tier Cloud Deployment (Render + Supabase PostgreSQL)
Switchyard can be deployed at zero cost using [render.yaml](render.yaml) and [Dockerfile.railway](Dockerfile.railway) (single-origin API + Dashboard SPA so `HttpOnly; Secure; SameSite=Strict` cookies and background workers operate without CORS or proxy issues):

1. **Database (Supabase PostgreSQL)**: Provision a dedicated Supabase project and apply all 7 Prisma migrations in `apps/api/prisma/migrations/` (which create all tables, the `audit_logs_append_only` trigger, and the least-privilege `switchyard_app` role).
2. **Connection String**: Use Supabase's **IPv4-compatible Session Pooler** URI (port `5432`, ending with `?sslmode=require&schema=public`), not the IPv6-only direct host.
3. **Render Blueprint**: Deploy `render.yaml` (`switchyard-app` and `switchyard-demo-store`, both `plan: free`, `region: singapore`). Set:
   - `switchyard-app`: `DATABASE_URL` (Session Pooler URI), `APP_ORIGIN` (`https://<app>.onrender.com`). `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are auto-generated by Render.
   - `switchyard-demo-store`: `SWITCHYARD_BASE_URL` (`https://<app>.onrender.com`), `SWITCHYARD_DASHBOARD_URL` (`https://<app>.onrender.com`), and `SWITCHYARD_SERVER_KEY` (`sy_srv_...` generated from **API Keys & SDK → Production** in the deployed dashboard).

---

## 4. Environment Variables

| Variable | Description | Example / Default |
| :--- | :--- | :--- |
| `PORT` | API HTTP port | `4000` |
| `NODE_ENV` | `development`, `production`, or `test` | `development` |
| `APP_ORIGIN` | Allowed CORS origin(s), comma-separated | `http://localhost:5173` |
| `TRUST_PROXY` | Express `trust proxy` setting (`false`, `true`, hop count, or CIDR) | `false` (`uniquelocal` behind Compose Nginx) |
| `LOG_LEVEL` | Pino log level | `info` |
| `POSTGRES_USER` | PostgreSQL bootstrap admin user (Compose) | `postgres` |
| `POSTGRES_PASSWORD` | PostgreSQL bootstrap password (required in Compose) | Strong random secret |
| `SWITCHYARD_APP_DB_PASSWORD` | Password provisioned for runtime role `switchyard_app` (required in Compose) | Strong random secret (`>= 16` chars) |
| `DATABASE_URL` | PostgreSQL 16 connection string (`switchyard_app` role at runtime) | `postgresql://switchyard_app:<pw>@localhost:5432/switchyard?schema=public` |
| `ADMIN_DATABASE_URL` | Admin PostgreSQL connection for migrations & test cleanup | `postgresql://postgres:<pw>@localhost:5432/switchyard?schema=public` |
| `JWT_ACCESS_SECRET` | Min 32-char secret for signing 15m access JWTs | Generate 32-byte random hex |
| `JWT_REFRESH_SECRET` | Min 32-char secret for refresh token validation | Generate 32-byte random hex |
| `BCRYPT_COST` | Password hashing cost factor (`4..16`, dummy-hash parity enforced) | `12` |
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
npm run test:built                                  # Compiled ESM server tests
npm run test:e2e                                    # Playwright browser E2E suite (requires built apps & Postgres)
npm run bench                                       # In-process @switchyard/eval-core microbenchmark
npm run load-test -- --self-test                    # Real HTTP /sdk/v1/snapshot & /evaluate load test
docker compose --env-file .env up --build           # Full-stack Docker Compose (Postgres, Migrate, API, Dashboard, Demo Store)
```

### Verified Test Coverage (129 Vitest + 1 Playwright E2E = 130 Tests — 0 Skipped)
Executed against live **PostgreSQL 16** (`localhost:5432`) and real Express HTTP servers:

| Suite | Tests | Scope |
| :--- | :---: | :--- |
| `packages/eval-core/test/eval-core.test.ts` | 31 | SHA-256 uniformity, HRW multi-variant rollouts, all operators + segments, JSON `null` fidelity, own-property safety, scalar bucketing identity, defensive `structuredClone` isolation |
| `packages/sdk-node/test/sdk-node.test.ts` | 14 | Typed `SnapshotFetchResult`, `waitForReady` refusal on initial outage, stale snapshot retention, backoff with jitter, 304 ETags, single-flight batched counter flush (`batchId`), shutdown drain |
| `packages/sdk-react/test/sdk-react.test.ts` | 5 | `AbortController` cancellation, generation guards, clearing previous-user flags during context switch, `refresh()` polling preservation |
| `packages/sdk-react/test/sdk-react-provider.test.tsx` | 1 | React 18 `StrictMode` mount/unmount/remount lifecycle & user switching |
| `apps/demo-store/test/demo-store.test.ts` | 2 | Query & remote flag XSS HTML escaping, truthful `getStatus()` SDK state badge |
| `apps/dashboard/test/dashboard.test.ts` | 3 | IANA wall-clock -> UTC timezone conversion, DST spring-forward/fall-back handling, localhost leak guards |
| `apps/dashboard/test/dashboard-components.test.tsx` | 4 | Modal & SlideOver focus trap/Escape/restore focus, QueryErrorState retry, fractional RolloutEditor (0.01%) |
| `apps/api/test/api-foundation.test.ts` | 6 | `/healthz`, `/readyz`, centralized Zod/error formatting, validated `X-Request-Id` |
| `apps/api/test/sdk-cache.test.ts` | 2 | Base62 `sy_srv_` / `sy_cli_` generation, SHA-256 hashing, versioned cache invalidation |
| `apps/api/test/guardrails-safety-math.test.ts` | 3 | Exposure-safety proofs (`evaluateRollbackSafety`) and DDSketch p95 histogram merging |
| `apps/api/test/auth-tokens-and-cache.test.ts` | 3 | Bcrypt 72-byte cap, bounded outage stale cache expiry, `sanitizeReturnToPath` open-redirect blocks |
| `apps/api/test/postgres-integration.test.ts` | 8 | Live Postgres connectivity, signup ACID transaction + rollback, flag & config persistence, hashed API keys, audit logs, HTTP 409 optimistic concurrency, tenant isolation |
| `apps/api/test/auth-rbac.test.ts` | 6 | Bcrypt cost 12, 15m JWTs, refresh cookies, RBAC hierarchy (`viewer` < `editor` < `admin` < `owner`), rate limiting (HTTP 429) |
| `apps/api/test/end-to-end-workflow.test.ts` | 1 | Unmocked E2E flow: signup -> flag rollout 25% -> Node SDK fetch -> 1,000-user eval -> rollout 50% -> monotonic check -> kill switch -> audit verification -> cross-tenant 404 |
| `apps/api/test/flags-snapshots-revisions.test.ts` | 4 | Every SDK mutation bumps `snapshotVersion`, `restoreRevision` preserves `enabled`, variant-reference checks, `304` + `X-Switchyard-Stale`, cursor pagination & `422` validation |
| `apps/api/test/rbac-concurrency-audit.test.ts` | 7 | Concurrent refresh-token single-winner rotation, live membership revocation, concurrent last-owner `FOR UPDATE` protection, 5s key revocation TTL, shared rate-limit buckets, audit sanitization, client vs server key isolation |
| `apps/api/test/segments-approvals-schedules.test.ts` | 4 | Reusable segments & `snapshotVersion` sync, production approval policy + self-approval guard, idempotent scheduled execution across concurrent workers, rollout guardrails + analytics + lifecycle |
| `apps/api/test/approval-policy-guardrails-concurrency.test.ts` | 2 | Centralized approval checks across all 4 roles & production mutation paths; guardrail rollback safety + `rearmedAt` boundary + schedule `expectedVersion` kill-switch protection |
| `apps/api/test/outage-resilience-invitations-limits.test.ts` | 2 | Bounded 10m DB-outage evaluation, decoupled eval activity, `clientVisible` gating, refresh replay/grace window, scheduler backoff, `switchyard_app` append-only audit enforcement, invitations & 72-byte signup validation |
| `apps/api/test/guardrails-and-analytics-hardening.test.ts` | 9 | Client-key rejection & mandatory `batchId` on `/sdk/v1/events`, strict window containment, locked `evaluateGuardrail()` config consistency, separation from hourly counts, `FOR UPDATE` re-arm race protection, committed approval expiry before `409`, missing-target schedule failure audit |
| `apps/api/test/pagination-and-retention.test.ts` | 2 | 520-flag & 65-key cursor pagination, bounded retention cleanup preserving `audit_logs`, DB check constraints |
| `apps/api/test/remediation-p0-p1.test.ts` | 4 | Owner break-glass kill switch (audited bypass & non-owner blocks), multi-org login selection + refresh org binding + org switching + revocation invalidation, multi-reporter telemetry + variant attribution + stale-telemetry failsafe, batched cross-instance SDK rate limiting, dummy-bcrypt cost parity, non-lockout across IPs, pre-parsed snapshot cache, scheduler retry exhaustion |
| `apps/api/test/built-server.test.ts` | 6 | Compiled ESM dist verification, default `trust proxy = false`, `422` Zod errors, `413` body cap, `409` P2002/P2003 mapping |
| `tests/e2e/switchyard.spec.ts` | 1 | Playwright Chromium full browser E2E (`Signup -> Flag Creation -> Typed Rule -> Production Approval -> Show-Once API Key -> Audit Trail`) |

### Reproducible Benchmark & HTTP Load Test
Executed after `npm run build` on `Node.js v22.21.0`, `win32 x64`, `13th Gen Intel Core i5-13420H` (12 vCPU):
- **In-process `@switchyard/eval-core` (`npm run bench`, 10k warmup + 100 batches x 1k)**:
  - Disabled flag: `2,432,658 ops/sec` (`0.4111 µs` mean, `0.932 µs` p95)
  - Simple boolean flag: `1,348,951 ops/sec` (`0.7413 µs` mean, `1.4116 µs` p95)
  - Multi-clause rule: `2,356,512 ops/sec` (`0.4244 µs` mean, `1.1775 µs` p95)
  - Segment lookup + SHA-256 rollout: `97,720 ops/sec` (`10.2333 µs` mean, `21.0648 µs` p95)
- **Real HTTP Load Test (`npm run load-test -- --self-test`, concurrency 10)**:
  - `GET /sdk/v1/snapshot`: `250/250 OK` (`151.8 req/s`, `61.9ms` mean, `124.04ms` p95, `344.81ms` p99)
  - `POST /sdk/v1/evaluate`: `250/250 OK` (`63.1 req/s`, `117.29ms` mean, `227.94ms` p95, `1485.05ms` p99)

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
import { SwitchyardProvider, useFlag, useSwitchyard } from '@switchyard/sdk-react';

function AppRoot({ user }: { user: { id: string; plan: string } }) {
  return (
    <SwitchyardProvider
      clientKey={import.meta.env.VITE_SWITCHYARD_CLIENT_KEY} // sy_cli_...
      context={{ key: user.id, plan: user.plan }}
      baseUrl={import.meta.env.VITE_API_URL || 'http://localhost:4000'}
      pollIntervalMs={30000}
    >
      <Checkout />
    </SwitchyardProvider>
  );
}

function Checkout() {
  const value = useFlag('new-checkout', false);
  const { isLoading, isStale } = useSwitchyard();
  if (isLoading) return <span>Loading...</span>;
  return <span>{value ? 'Express Checkout' : 'Standard Checkout'}{isStale ? ' (stale cache)' : ''}</span>;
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

- **Snapshots are unsigned JSON over Bearer auth**: `GET /sdk/v1/snapshot` relies on HTTPS/TLS and Bearer token verification rather than asymmetric cryptographic payload signatures.
- **No SSE/WebSocket streaming push**: Snapshot propagation relies on HTTP `ETag`/`304` polling (`pollIntervalMs >= 5000ms`) paired with a `2s` bounded server snapshot cache TTL.
- **Telemetry ingestion required for threshold guardrails**: Guardrails evaluate signals posted to `/sdk/v1/telemetry` and refuse threshold triggers when telemetry is missing or below `minSampleSize` (unless explicit `staleAction` + `staleTimeoutMinutes` is configured).
- **Out of scope by design**: No Redis/Kafka microservices, no SSO/SAML, no billing integration, and no Bayesian/frequentist statistical significance engine.
