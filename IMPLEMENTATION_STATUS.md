# Switchyard — Implementation Status

Tracks verified functionality, test execution results, security posture, and deployment readiness.

---

## 1. Implementation Matrix

| Area | Status | Verified Behavior |
| :--- | :--- | :--- |
| **Monorepo & Tooling** | **COMPLETE** | npm workspaces (`packages/*`, `apps/*`), strict TypeScript, ESLint, Prettier, `scripts/benchmark.mjs`, GitHub Actions CI |
| **PostgreSQL Schema & Migrations** | **COMPLETE** | 18 models in Prisma schema with 3 applied migrations (`20261121000000_init`, `20261209122339_add_phase4_capabilities`, `20261209160000_final_quality_hardening`) |
| **Auth, RBAC & Multi-Tenancy** | **COMPLETE** | Transactional signup, 15m JWTs, atomic single-winner refresh-token rotation + reuse family revocation, live DB membership role verification in `requireAuth`, `FOR UPDATE` org lock for last-owner invariant, shared Postgres `RateLimitBucket` auth limiter |
| **Pure Evaluation Engine (`@switchyard/eval-core`)** | **COMPLETE** | Deterministic `SHA-256(salt + ":" + key)` bucketing (`0..9999`), monotonic rollouts, JSON `null` variant preservation, own-property safe traversal, scalar rollout key validation, all 12 operators + `segmentMatch`/`segmentNotMatch` |
| **Control Plane API (`apps/api`)** | **COMPLETE** | Flag CRUD & variants, reference validation across rollouts, `enabled`-preserving `restoreRevision`, HTTP 409 optimistic locking, cursor pagination (`nextCursor`, `422` bounds), sanitized append-only audit logs, Helmet CSP, CORS origin list, `TRUST_PROXY`, validated `X-Request-Id`, bounded 10s shutdown |
| **Snapshot Cache & Dual SDKs** | **COMPLETE** | `sy_srv_` / `sy_cli_` SHA-256 keys (5s cross-instance revocation TTL), `${envId}:v${ver}` snapshot cache (2s cross-instance TTL), `304` + `X-Switchyard-Stale`, typed `SnapshotFetchResult`, `waitForReady` gating, jittered backoff, `@switchyard/sdk-react` `AbortController` + generation guards |
| **Phase 4 Capabilities** | **COMPLETE** | Reusable segments (dependency checks + snapshot bump), production approval policies & self-approval blocking, idempotent scheduled flag changes + background worker, telemetry-backed rollout guardrails, privacy-safe aggregated `evaluation_counts` analytics, stale flag lifecycle report |
| **Dashboard UI (`apps/dashboard`)** | **COMPLETE** | Preserved `Landing.tsx` intact; redesigned shell & 15+ authenticated views (`Overview`, `Flags`, `FlagDetail` 5 tabs, `Segments`, `Approvals`, `Schedules`, `Guardrails`, `Lifecycle`, `Analytics`, `Environments`, `API Keys & SDK`, `Audit Log`, `Team`) with responsive drawer |
| **Parcel & Co. Demo (`apps/demo-store`)** | **COMPLETE** | XSS-safe HTML escaping, strict Helmet CSP, truthful `client.getStatus()` badge, opt-in SDK analytics emission, clearly labeled simulated checkout POST flow |

---

## 2. Verification Results

All checks executed locally against live **PostgreSQL 16** (`localhost:5432`):

| Check | Result | Notes |
| :--- | :--- | :--- |
| `npm run lint` | **PASS** | `eslint .` exited 0 (0 errors, 0 warnings) |
| `npm run typecheck` | **PASS** | All TypeScript packages & apps passed (`tsc --noEmit`) |
| `npm run build` | **PASS** | `eval-core`, `sdk-node`, `sdk-react`, `api`, `dashboard` (`tsc && vite build`), `demo-store` all built cleanly |
| `npx prisma validate` & `migrate status` | **PASS** | Schema valid; 3 migrations applied, database up to date |
| `npx vitest run` | **95 / 95 PASS** | **14 test files, 95 tests passed, 0 failed, 0 skipped** |
| `npm run bench` | **PASS** | Schema-validated batches (`eval-core`): `2.65M ops/s` (disabled), `2.60M ops/s` (simple), `1.81M ops/s` (targeting rule), `141.9K ops/s` / `7.05µs` (segment + SHA-256 rollout) |
| Live Browser Verification (Playwright / Webview) | **PASS** | Verified Landing (`1440`, `1024`, `768`, `390`, `0` overflow), Signup, and all 13 authenticated routes (Overview, Flags, Flag Detail, Segments, Schedules, Guardrails, Lifecycle, Approvals, Analytics, Environments, SDK Keys, Audit DiffViewer, Team Settings) across Dark & Light themes + Tablet `768` & Mobile `390` drawer (`0` JS console errors, `0` failed requests) |
| `npm audit --omit=dev` | **INFO (3 advisories)** | Existing upstream advisories in `react-router` (v6 SSR paths unused in SPA) and `zod <4.6.6` (breaking major upgrade; API limits JSON payloads to `64kb`) |

### Vitest Suite Breakdown
- `packages/eval-core/test/eval-core.test.ts`: **27 passed**
- `packages/sdk-node/test/sdk-node.test.ts`: **12 passed**
- `packages/sdk-react/test/sdk-react.test.ts`: **4 passed**
- `apps/demo-store/test/demo-store.test.ts`: **2 passed**
- `apps/dashboard/test/dashboard.test.ts`: **3 passed**
- `apps/api/test/api-foundation.test.ts`: **6 passed**
- `apps/api/test/auth-rbac.test.ts`: **6 passed**
- `apps/api/test/sdk-cache.test.ts`: **2 passed**
- `apps/api/test/postgres-integration.test.ts`: **8 passed** (live PostgreSQL)
- `apps/api/test/end-to-end-workflow.test.ts`: **1 passed** (live Express + PostgreSQL + Node SDK)
- `apps/api/test/phase1-correctness.test.ts`: **4 passed** (live Express + PostgreSQL + Node SDK)
- `apps/api/test/phase2-security-concurrency.test.ts`: **7 passed** (live Express + PostgreSQL + SDK keys)
- `apps/api/test/phase4-capabilities.test.ts`: **4 passed** (live Express + PostgreSQL + analytics + guardrails)
- `apps/api/test/final-hardening.test.ts`: **9 passed** (live Express + PostgreSQL security/math/window containment/locked eval policy/hourly separation/re-arm lock/schedule audit/batchId/pagination)

---

## 3. Remaining Limitations & Operational Notes

1. **Polling Propagation Bound**: Real-time updates use bounded snapshot caching (`2s` API TTL) plus ETag `304` polling (`pollIntervalMs >= 5000ms`), rather than SSE/WebSockets.
2. **Audit Append-Only Enforcement**: Application services only perform inserts/reads on `audit_logs`. For hardened production deployments, restrict the PostgreSQL runtime role via `REVOKE UPDATE, DELETE ON audit_logs`.
3. **Browser Desktop Embedded Width**: During automated browser verification, signup, all authenticated routes, mobile `390x844` drawer navigation, and the demo store ran cleanly with zero JS console errors; full-width `>= 1024px` CSS breakpoint rendering used a standard Tailwind `lg:flex` sidebar.
4. **Telemetry Prerequisites**: Guardrails remain inactive unless real metric samples are ingested via `POST /sdk/v1/telemetry`, and SDK counters populate `Analytics` only when `analytics: { enabled: true }` is configured or client-key remote evaluation is used.

---

## 4. Deployment Readiness

- **Database**: `docker-compose.yml` configures PostgreSQL 16 locally; Neon / Render Postgres supported via `DATABASE_URL` and `prisma migrate deploy`.
- **Single-Origin Asset Serving**: When built, `apps/api` serves `apps/dashboard/dist` directly with SPA history fallback and configures Helmet CSP and multi-origin `APP_ORIGIN` CORS.
- **Secrets Safety**: `.env` and `apps/api/.env` remain untracked (verified via `git ls-files "*env*"`); `.env.example` contains placeholders only.
