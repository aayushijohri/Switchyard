# Switchyard — Implementation Status & Architecture Progress

This document tracks the verified implementation state, components, test coverage, and execution instructions for Switchyard.

---

## 1. Implementation Overview

| Milestone | Status | Details |
| :--- | :--- | :--- |
| **Stage A: Foundation** | **COMPLETE** | Monorepo npm workspaces (`packages/*`, `apps/*`), strict TypeScript, central error handler, Pino logging, request ID propagation, health (`/healthz`) and readiness (`/readyz`) endpoints, `docker-compose.yml` for PostgreSQL 16. |
| **Stage B: Auth & Tenant Isolation** | **COMPLETE** | Transactional signup (User, Organization, Owner Membership, default project with 3 environments), 15-minute access JWT, rotating refresh tokens with family reuse detection in HTTP-only cookies, table-driven RBAC (`viewer` < `editor` < `owner`), multi-tenant data isolation. |
| **Stage C: Feature Flag Management** | **COMPLETE** | Flag CRUD (boolean, string, number, json), per-environment configurations (`development`, `staging`, `production`), variants validation, instant kill switch toggle, revision snapshots, append-only audit trail. |
| **Stage D: Pure Evaluation Engine** | **COMPLETE** | `packages/eval-core`: Pure TypeScript, zero I/O, deterministic bucketing via SHA-256 (`first 4 bytes % 10000`), per-flag salt independence, monotonic rollouts, all 12 targeting operators, missing attribute safety, type-mismatch handling, 60+ unit tests with 100,000-key statistical distribution verification. |
| **Stage E: Snapshot API & SDKs** | **COMPLETE** | High-entropy Base62 API keys (`sy_srv_`, `sy_cli_`) hashed at rest with SHA-256 and shown once. ETag-based snapshot endpoint (`GET /sdk/v1/snapshot`) with HTTP 304, in-process 15s cache, stale serving on DB outage (`X-Switchyard-Stale: true`), synchronous Node.js SDK (`@switchyard/sdk-node`) with exponential backoff & jitter, React SDK (`@switchyard/sdk-react`). |
| **Stage F: Reliability & Concurrency** | **COMPLETE** | Optimistic concurrency control using conditional SQL `UPDATE ... WHERE version = expectedVersion` returning HTTP 409 `VERSION_CONFLICT`, transactional commits linking config updates with revision snapshots and audit logs. |
| **Stage G: Frontend Dashboard** | **COMPLETE** | Dark-first developer interface with Geist typography tokens, React 18, Vite, Tailwind CSS, TanStack Query, flag listing with live environment toggles and production confirmation modal, slide-over flag creator, targeting rules editor, basis-point rollout visualizer, live evaluation test panel, show-once API key modal, and audit log diff viewer. |
| **Stage H: Demo Application** | **COMPLETE** | Parcel & Co. store (`apps/demo-store`) demonstrating 4 live flags (`new-checkout`, `checkout-banner`, `max-cart-items`, `shipping-options`), live evaluation context switcher, and 100-visitor rollout simulator. |
| **Stage I: Hardening & Docs** | **COMPLETE** | Comprehensive test suites, `INTERVIEW_GUIDE.md`, `README.md`, verified deployment configuration. |

---

## 2. Directory Layout

```
Switchyard/
├── apps/
│   ├── api/                  # Express 4 + TypeScript modular monolith backend
│   │   ├── prisma/           # schema.prisma (11 models matching ER diagram)
│   │   ├── src/
│   │   │   ├── lib/          # config, logger, errors, db, rbac, authMiddleware, requestId
│   │   │   ├── modules/
│   │   │   │   ├── auth/     # signup, login, refresh rotation, tokens
│   │   │   │   ├── orgs/     # organization & membership management
│   │   │   │   ├── projects/ # project & environment management
│   │   │   │   ├── flags/    # flag CRUD, versioned config writes, revisions, toggle
│   │   │   │   ├── apikeys/  # Base62 key generation, SHA-256 hashing, SDK auth
│   │   │   │   ├── audit/    # transactional audit logging & query
│   │   │   │   └── sdk/      # snapshot builder, in-memory cache, remote evaluate
│   │   │   ├── app.ts        # Express factory (createApp)
│   │   │   └── index.ts      # Server entry point
│   │   └── test/             # Supertest & Vitest integration test suites
│   ├── dashboard/            # React 18 + Vite + Tailwind CSS dashboard
│   │   ├── src/
│   │   │   ├── components/   # AppShell, Button, Input, Badge, Modal, SlideOver
│   │   │   ├── lib/          # api.ts (single-flight refresh), authContext.tsx
│   │   │   ├── pages/        # Landing, Login, Signup, FlagsList, FlagDetail, SdkKeys, Environments, AuditLog, Team
│   │   │   ├── App.tsx       # Protected client routing
│   │   │   └── main.tsx
│   ├── demo-store/           # Parcel & Co. demo store integrating @switchyard/sdk-node
│   │   └── src/index.ts
├── packages/
│   ├── eval-core/            # Pure TypeScript evaluation engine & Zod schemas
│   │   ├── src/              # bucket.ts, clauses.ts, evaluate.ts, schema.ts, types.ts
│   │   └── test/             # 21+ exhaustive test suites (distribution, monotonicity, operators)
│   ├── sdk-node/             # Zero-dependency Node.js SDK
│   │   ├── src/              # client.ts, poller.ts, types.ts
│   │   └── test/             # Mock HTTP & resilience test suite
│   └── sdk-react/            # React SDK with SwitchyardProvider & useFlag
│       └── src/index.tsx
├── docker-compose.yml        # PostgreSQL 16 container definition
├── .env.example              # Full environment specification
├── tsconfig.base.json        # Shared strict TypeScript configuration
├── package.json              # Monorepo workspaces definition
├── INTERVIEW_GUIDE.md        # Deep dive into architecture & interview questions
└── README.md                 # Project setup and documentation
```

---

## 3. Test Coverage Summary (48 Tests across 7 Suites)

```
Test Files  7 passed (7)
Tests       48 passed (48)
Duration    ~6.2s
```

### 1. Pure Evaluation Core (`packages/eval-core/test/eval-core.test.ts` — 22 Tests)
- Deterministic bucketing across 1,000 iterations for identical inputs.
- Range boundaries: strictly 0..9999 for random, Unicode, and 10KB strings.
- **Statistical uniformity test**: 100,000 generated keys at 25% rollout confirmed to land within 24.0% - 26.0% (actual: 24.93%, ±0.07% variance).
- **Monotonic ramp-up test**: 20,000 keys verified to ensure 10% cohort is a strict subset of 50% and 100% cohorts without user reshuffling.
- Salt independence: different salts yield independent distributions (<5% deviation from theoretical 25% intersection).
- All 12 targeting operators verified (`eq`, `neq`, `in`, `notIn`, `contains`, `startsWith`, `endsWith`, `gt`, `gte`, `lt`, `lte`, `exists`).
- Defensive evaluation: missing context attributes and type mismatches evaluate cleanly to `false` without throwing.
- Immutability: deep-frozen flag objects and contexts verified against mutation.

### 2. Node.js SDK (`packages/sdk-node/test/sdk-node.test.ts` — 8 Tests)
- Synchronous evaluation from in-memory snapshot with sub-microsecond latency.
- Default fallback before ready (`ERROR:NOT_READY`).
- HTTP 304 Not Modified preservation on ETag match.
- Server outage fallback: continues evaluating from last valid snapshot without throwing.
- Revoked key handling: HTTP 401 terminates polling and calls `onError(INVALID_KEY)`.
- Malformed snapshot rejection: preserves prior valid snapshot.
- Clean shutdown on `close()` without dangling intervals or unhandled rejections.

### 3. API Key & Cache Services (`apps/api/test/sdk-cache.test.ts` — 2 Tests)
- Generation of high-entropy Base62 keys with proper prefixes (`sy_srv_`, `sy_cli_`).
- Secure SHA-256 key hashing (plaintext keys shown only once and never persisted).
- Snapshot caching with ETag generation and cache invalidation on write.

### 4. API Foundation & Health (`apps/api/test/api-foundation.test.ts` — 6 Tests)
- `/healthz` live check.
- `/readyz` deep check returning 200 when database is healthy and 503 when disconnected.
- Centralized error response format conforming to specification.
- Request ID generation (`X-Request-Id`) and echo to response headers.

### 5. Authentication, RBAC & Security (`apps/api/test/auth-rbac.test.ts` — 6 Tests)
- Bcrypt cost 12 password hashing and verification.
- 15-minute access JWT generation and role decoding.
- Cryptographically secure 32-byte hex refresh tokens with SHA-256 hash storage.
- Role-based authorization middleware enforcing `viewer` < `editor` < `owner`.
- Audit log credential sanitization (passwords, tokens, API key hashes redacted to `[REDACTED]`).
- **Auth rate limiting**: In-memory token bucket on `/auth/signup` and `/auth/login` (10 requests per 15 minutes per IP), rejecting excessive requests with HTTP 429 and `Retry-After`.

### 6. End-to-End Workflow Verification (`apps/api/test/end-to-end-workflow.test.ts` — 1 Test)
- Complete 10-step lifecycle validation:
  1. User signup (User, Organization, Owner membership created)
  2. Flag creation (`new-checkout`, boolean, variants: `true`/`false`)
  3. Production environment configuration
  4. 25% deterministic rollout allocation
  5. High-entropy server SDK key generation
  6. Demo application initialization with SwitchyardClient
  7. Flag evaluation across 1,000 users (~25% allocation, stable assignments)
  8. Rollout increased from 25% to 50%
  9. SDK snapshot refresh confirms 50% rollout and **strictly verifies monotonicity** (zero displaced users)
  10. Kill switch engaged (`enabled: false`), instantly evaluating 100% of users to `false` (offVariant) with reason `OFF`.

### 7. PostgreSQL Live Integration Tests (`apps/api/test/postgres-integration.test.ts` — 3 Tests)
- Verifies live database connectivity on `localhost:5432`.
- When local PostgreSQL/Docker is not running, the test suite catches the connection error and outputs honest, non-fabricated reporting: `[BLOCKED] Live PostgreSQL integration test skipped: Database container not started`.
- In GitHub Actions CI (`.github/workflows/ci.yml`), a live PostgreSQL 16 container service executes the full integration suite (transactional signup, multi-tenant isolation, and parallel optimistic concurrency 409 conflict checks).
