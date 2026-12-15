# Switchyard — Implementation Status

Tracks implemented functionality and live-verified test, build, security, load, clean-DB, and browser E2E results.

---

## 1. Implementation Matrix

| Area | Status | Implemented Behavior |
| :--- | :--- | :--- |
| **Monorepo & Tooling** | **COMPLETE** | npm workspaces (`packages/*`, `apps/*`), unified ESM `"type": "module"` + `"exports"`, package READMEs & publish metadata, strict TypeScript, ESLint, Prettier, Playwright E2E, `scripts/benchmark.mjs` & `scripts/load-test.mjs`, GitHub Actions CI |
| **PostgreSQL Schema & Migrations** | **COMPLETE** | 7 Prisma migrations applied cleanly (`init` through `20261215120000_p0_remediation`): org-bound `refresh_tokens.org_id`, multi-reporter `telemetry_samples` (`reporter_id`, `variant_key`), guardrail `stale_action` / `stale_timeout_minutes` / `armed_at`, composite cursor indexes, append-only `audit_logs` trigger, least-privilege `switchyard_app` role (no hardcoded credentials) |
| **Auth, RBAC & Multi-Tenancy** | **COMPLETE** | Transactional signup, 15m JWTs, explicit multi-org login prompt (`requiresOrgSelection` + `POST /api/auth/select-org`), org-bound refresh tokens & `POST /api/auth/switch-org`, 10s bounded concurrent refresh grace + replay revocation, bcrypt 72-byte cap + `BCRYPT_COST`-matched dummy hash parity, `(ip, email)` rate limits (no remote victim lockout), live DB membership check, `FOR UPDATE` last-owner invariant, full org invitations + `/accept-invite` |
| **Pure Evaluation Engine (`@switchyard/eval-core`)** | **COMPLETE** | Weighted Rendezvous (HRW) multi-variant rollout stability, strict typed targeting, `getVariantValidationIssues()`, JSON `null` variant fidelity, defensive `structuredClone` variant isolation, own-property safe traversal, `Flag.clientVisible` gating |
| **Control Plane API (`apps/api`)** | **COMPLETE** | Cohesive refactored modules (`guardrails/ddsketch.ts`, `guardrails/safety.ts`, `flags/flag-validation.ts`, `flags/flag-lifecycle.ts`), centralized transactional production approvals + audited owner-only break-glass emergency kill switch, multi-reporter guardrail telemetry & bounded stale-telemetry failsafe (`evaluateDueStaleGuardrails`), pre-parsed `CachedSnapshotEntry` (`getParsedSnapshotData`) with `clientVisible` invalidation, pre-auth SDK key guard + batched cross-instance SDK rate limiting, cursor pagination, retention cleanup |
| **SDKs (`sdk-node`, `sdk-react`)** | **COMPLETE** | Node SDK typed `SnapshotFetchResult`, per-flag malformed entry skipping, jittered backoff, single-flight `batchId` analytics queue & `close()` drain, `reporterId`/`variantKey` telemetry support; React SDK StrictMode session safety, user-switch isolation, bounded poll failure backoff |
| **Dashboard UI (`apps/dashboard`)** | **COMPLETE** | Login multi-org selector, AppShell org switcher (`organizations.length > 1`), owner Emergency Kill Switch break-glass modal in `FlagsList` & `FlagDetail`, `AcceptInvitePage` quick org switch, shared `QueryErrorState` + retry across pages, accessible `Modal`/`SlideOver` focus management |
| **Containers & Deployment (`docker-compose.yml`, `scripts/docker-migrate.mjs`)** | **COMPLETE** | Multi-stage non-root Dockerfiles, dedicated `migrate` Compose init service provisioning `SWITCHYARD_APP_DB_PASSWORD`, `api` running as non-superuser `switchyard_app`, internal-only Postgres in Compose (`docker-compose.dev.yml` binds `127.0.0.1:5432`), Edge Nginx overwriting `X-Forwarded-For` with `$remote_addr` |

---

## 2. Verification Results (Measured Live Checks)

Executed against live **PostgreSQL 16** (`localhost:5432`) and **Node.js v22.21.0**:

| Check | Result | Measured Details |
| :--- | :--- | :--- |
| **Clean DB Migration (`scripts/docker-migrate.mjs`)** | **PASS** | Fresh database `switchyard_clean_verify` initialized all 7 migrations cleanly from scratch; verified `switchyard_app` `rolsuper=false, rolcanlogin=true` and successful least-privilege connection |
| **`docker compose config -q`** | **PASS** | Validated `docker-compose.yml` service graph and required env-var enforcement |
| **`npm run build`** | **PASS** | All 6 workspaces built cleanly (`eval-core`, `sdk-node`, `sdk-react`, `api`, `dashboard` Vite bundle, `demo-store`) |
| **`npm run lint`** | **PASS** | `eslint .` exited 0 |
| **`npm run typecheck`** | **PASS** | `tsc --noEmit` passed across all TypeScript workspaces |
| **`npm audit --omit=dev`** | **PASS** | `0` vulnerabilities |
| **`npm run test:unit`** | **74 / 74 PASS** | 11 files, 0 skipped, 0 failed |
| **`npm run test:integration`** | **49 / 49 PASS** | 11 PostgreSQL integration suites, 0 skipped, 0 failed (`remediation-p0-p1.test.ts` + all 10 feature suites) |
| **`npm run test:built`** | **6 / 6 PASS** | Compiled ESM server verification against `apps/api/dist` |
| **`npm run test:e2e`** | **1 / 1 PASS** | Playwright Chromium browser E2E (`Signup -> Flag Creation -> Typed Rule -> Production Approval -> Show-Once API Key -> Audit Trail`) |
| **`npm run load-test -- --self-test`** | **PASS** | Real HTTP load test (concurrency 10): `/sdk/v1/snapshot` `250/250 OK` (`151.8 req/s`, `61.9ms` mean, `124.04ms` p95); `/sdk/v1/evaluate` `250/250 OK` (`63.1 req/s`, `117.29ms` mean, `227.94ms` p95) |
| **`npm run bench`** | **PASS** | In-process `@switchyard/eval-core`: `2,432,658 ops/s` disabled, `1,348,951 ops/s` simple, `2,356,512 ops/s` multi-clause rule, `97,720 ops/s` segment + SHA-256 rollout |
