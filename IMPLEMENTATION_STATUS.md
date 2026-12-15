# Switchyard — Implementation Status

Tracks implemented functionality and live-verified test, build, security, load, and browser E2E results.

---

## 1. Implementation Matrix (Stages 1–6)

| Area | Status | Implemented Behavior |
| :--- | :--- | :--- |
| **Monorepo & Tooling** | **COMPLETE** | npm workspaces (`packages/*`, `apps/*`), unified ESM `"type": "module"` + `"exports"`, strict TypeScript, ESLint (`no-explicit-any: warn`), Prettier, Playwright E2E, `scripts/benchmark.mjs` (in-process) & `scripts/load-test.mjs` (HTTP), GitHub Actions CI |
| **PostgreSQL Schema & Migrations** | **COMPLETE** | 6 Prisma migrations: `init`, `add_phase4_capabilities`, `final_quality_hardening`, `stage2_hardening`, `stage3_reliability_security`, `stage5_indexes_constraints` (composite cursor indexes, enum/domain `CHECK` constraints, append-only `audit_logs` trigger, `switchyard_app` non-superuser role) |
| **Auth, RBAC & Multi-Tenancy** | **COMPLETE** | Transactional signup, 15m JWTs, 10s bounded concurrent refresh grace + malicious replay family revocation, bcrypt 72-byte UTF-8 enforcement + timing-safe login, `returnTo` safe redirect sanitizer, live DB membership role check (`viewer < editor < admin < owner`), `FOR UPDATE` org lock for last-owner invariant, full organization invitations + `/accept-invite` UI, shared Postgres `RateLimitBucket` auth & SDK limiters |
| **Pure Evaluation Engine (`@switchyard/eval-core`)** | **COMPLETE** | Weighted Rendezvous (HRW) multi-variant rollout stability, strict typed targeting (no numeric/boolean string coercion or blind comma splitting), `getVariantValidationIssues()`, JSON `null` variant fidelity, own-property safe traversal, `Flag.clientVisible` gating |
| **Control Plane API (`apps/api`)** | **COMPLETE** | Centralized transactional production approval enforcement (`approvalPolicy.ts`), explicit persisted guardrail rollback targets + exposure safety verification + `rearmedAt` boundary + locked `FOR UPDATE` evaluation + DDSketch validation, schedule `expectedVersion` kill-switch conflict detection + persisted exponential backoff retries, decoupled `flag_evaluation_activity`, bounded DB-outage key & snapshot stale caches (`10m` max), cursor pagination (`projects`, `flags`, `revisions`, `segments`, `approvals`, `schedules`, `apiKeys`, `guardrails`, `members`, `audit`), batched guardrail telemetry (no N+1), bounded retention cleanup (`retention.ts`) |
| **SDKs (`sdk-node`, `sdk-react`)** | **COMPLETE** | Node SDK single-flight analytics queue, stable `batchId` retries, 4xx poison batch isolation, `close()` drain with timeout error reporting; React SDK StrictMode session recreation, user-switch isolation, `refresh()` preserving active polling |
| **Dashboard UI (`apps/dashboard`)** | **COMPLETE** | Modular `Landing.tsx` (preserved design/copy) and `FlagDetail.tsx` (`TargetingRulesEditor`, `RolloutEditor` with 0.01% fractional support & immutable updates, `FlagDetailTabs`), shared `QueryErrorState` + retry on all pages, removed hardcoded `my-first-project` fallback via `useResolvedProjectKey` + `/app` route, focus-trapping & focus-restoring `Modal` / `SlideOver` dialogs, `clientVisible` toggle |
| **Containers & E2E (`docker-compose.yml`, `tests/e2e`)** | **COMPLETE** | Multi-stage non-root Dockerfiles for `api`, `dashboard` (nginx SPA + `/api` & `/sdk` proxy), and `demo-store`; full-stack `docker-compose.yml` with healthchecks; Playwright Chromium E2E test suite |

---

## 2. Verification Results (All Live Checks Passing)

Executed against live **PostgreSQL 16** (`localhost:5432` via `switchyard-postgres`) and **Node.js v22.21.0**:

| Check | Result | Measured Details |
| :--- | :--- | :--- |
| **`prisma migrate deploy` & `migrate status`** | **PASS** | All 6 migrations applied; database schema up to date |
| **`npm run build`** | **PASS** | All 6 workspaces built (`eval-core`, `sdk-node`, `sdk-react`, `api`, `dashboard` Vite bundle, `demo-store`) |
| **`npm run lint`** | **PASS** | `eslint .` exited 0 (0 errors, 0 warnings) |
| **`npm run typecheck`** | **PASS** | `tsc --noEmit` passed across all TypeScript workspaces |
| **`npm audit --omit=dev`** | **PASS** | **0 production vulnerabilities** (upgraded `zod@^4.6.7`, `react-router-dom@^7.18.7`) |
| **`npm run test:unit`** | **73 / 73 PASS** | 11 files (`eval-core`: 30, `sdk-node`: 14, `sdk-react`: 5 + 1 DOM `StrictMode`, `dashboard`: 3 + 4 UI/a11y, `demo-store`: 2, `api-foundation`: 6, `sdk-cache`: 2, `stage2-unit`: 3, `stage3-unit`: 3) |
| **`npm run test:integration`** | **45 / 45 PASS** | 10 PostgreSQL integration suites (`postgres-integration`: 8, `auth-rbac`: 6, `end-to-end-workflow`: 1, `final-hardening`: 9, `phase1-correctness`: 4, `phase2-security-concurrency`: 7, `phase4-capabilities`: 4, `stage2-hardening`: 2, `stage3-hardening`: 2, `stage5-pagination-retention`: 2 — 520-flag & 65-key cursor pagination, retention cleanup, DB check constraints) |
| **`npm run test:built`** | **6 / 6 PASS** | Compiled ESM server smoke tests against `apps/api/dist` |
| **`npm run test:e2e`** | **1 / 1 PASS** | Playwright Chromium real browser E2E (`Signup -> Flag Creation -> Typed Rule -> Production Approval Policy -> Show-Once API Key -> Audit Trail`) |
| **`npm run load-test -- --self-test`** | **PASS** | Real HTTP load test (concurrency 10): `/sdk/v1/snapshot` `250/250 OK` (`231.6 req/s`, `41.72ms` mean, `73.76ms` p95, `134.95ms` p99); `/sdk/v1/evaluate` `250/250 OK` (`84.3 req/s`, `116.87ms` mean, `155.37ms` p95, `161.28ms` p99) |
| **`npm run bench`** | **PASS** | In-process `@switchyard/eval-core` microbenchmark (zero HTTP/DB): `4.67M ops/s` disabled, `6.05M ops/s` simple, `5.10M ops/s` targeting rule, `150.6K ops/s` (`6.64µs`) segment + SHA-256 rollout |
| **`docker compose build`** | **PASS** | Multi-stage Docker images built for `api`, `dashboard`, and `demo-store` |
