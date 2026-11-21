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

## 3. Test Coverage Summary

### Pure Evaluation Core (`packages/eval-core`)
- Deterministic bucketing across 1,000 iterations for identical inputs
- Range boundaries: strictly 0..9999 for random, Unicode, and 10KB strings
- **Statistical uniformity test**: 100,000 generated keys at 25% rollout confirmed to land within 24.0% - 26.0% (±1.0 percentage point tolerance)
- **Monotonic ramp-up test**: 20,000 keys verified to ensure 10% cohort is a strict subset of 50% and 100% cohorts without user reshuffling
- Salt independence: different salts yield independent distributions (<5% deviation from theoretical 25% intersection)
- All 12 targeting operators verified with true, false, and boundary cases
- Defensive evaluation: missing context attributes and type mismatches evaluate cleanly to `false` without throwing
- Immutability: deep-frozen flag objects and contexts verified against mutation

### Node.js SDK (`packages/sdk-node`)
- Synchronous evaluation from in-memory snapshot
- Default fallback before ready (`ERROR:NOT_READY`)
- HTTP 304 Not Modified preservation
- Server outage fallback: continues evaluating from last valid snapshot without throwing
- Revoked key handling: HTTP 401 terminates polling and calls `onError(INVALID_KEY)`
- Malformed snapshot rejection: preserves prior valid snapshot

### Backend API (`apps/api`)
- Health endpoint (`GET /healthz`)
- Readiness endpoint (`GET /readyz`) with simulated DB failure (503) and success (200)
- Request ID generation and client header propagation
- Bcrypt cost 12 password hashing and verification
- 15-minute JWT access token signing and verification
- Refresh token generation and SHA-256 hash comparison
- Table-driven RBAC hierarchy (`viewer` < `editor` < `owner`)
- Audit log credential sanitization (passwords, tokens, API key hashes redacted to `[REDACTED]`)
