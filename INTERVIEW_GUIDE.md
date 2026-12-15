# Switchyard — Engineering Architecture & Interview Guide

This guide connects Switchyard's core distributed systems, security, and evaluation concepts directly to their verified implementation in this repository.

---

## 1. Control Plane vs. Data Plane

Switchyard separates low-volume administrative writes from high-volume flag reads:

- **Control Plane (`apps/api`, `apps/dashboard`, PostgreSQL 16)**:
  - Stores normalized flags, per-environment configs, segments, scheduled changes, production approvals, guardrails, SHA-256 hashed API keys, and append-only audit logs.
  - Mutations execute in ACID Prisma transactions (`apps/api/src/modules/flags/flags.service.ts`) that atomically update configs, save revisions, write audit logs, and bump `environments.snapshotVersion`.
- **Node.js Data Plane (`packages/sdk-node`, `packages/eval-core`)**:
  - `SwitchyardClient` fetches an environment's JSON snapshot (`GET /sdk/v1/snapshot` over HTTPS/Bearer auth), checks the required payload fields (`version`, `flags`, per-flag `key`/`enabled`/`offVariant`/`fallthrough`), and holds it in process memory.
  - Evaluating a flag calls `evaluate()` synchronously in memory (`packages/eval-core/src/evaluate.ts`) with **zero per-evaluation network calls**. Note: snapshots are unsigned JSON over Bearer auth rather than cryptographically signed blobs.
- **Browser Data Plane (`packages/sdk-react`)**:
  - Browsers cannot safely cache server-side rules, flag salts, or `sy_srv_` keys, so `SwitchyardBrowserSession` (`packages/sdk-react/src/session.ts`) evaluates remotely via `POST /sdk/v1/evaluate` authenticated by a publishable client key (`sy_cli_`), exposing only flags with `clientVisible = true`.

---

## 2. Evaluation Order & Defensive Semantics (`packages/eval-core/src/evaluate.ts`)

`evaluate(flag, context, defaultValue, segments)` evaluates flags in deterministic order:

1. **Missing Flag**: Returns `defaultValue` with `{ kind: 'ERROR', error: 'FLAG_NOT_FOUND' }`.
2. **Kill Switch (`flag.enabled === false`)**: Short-circuits before inspecting rules or rollouts and returns `flag.offVariant` with `{ kind: 'OFF' }`.
3. **Ordered Targeting Rules**: Iterates `flag.rules` top-to-bottom (`packages/eval-core/src/clauses.ts`).
   - All clauses in a rule combine with boolean `AND`. First matching rule wins (`{ kind: 'RULE_MATCH', ruleId }`).
   - **Own-property-safe traversal**: Uses `Object.prototype.hasOwnProperty.call` and explicitly blocks `__proto__`, `constructor`, and `prototype` path segments.
   - **Strict Typed Targeting**: Preserves JSON types end-to-end (`30 !== "30"`, `true !== "true"`) without string coercion or comma-splitting arrays.
   - **Reusable Segments**: `segmentMatch` / `segmentNotMatch` resolve against `segments` (supporting `includedKeys`, `excludedKeys`, and rule lists while safely treating missing segments as non-matching).
   - **JSON `null` Variant Fidelity**: Uses explicit `!== undefined` checks rather than `??` so a JSON variant whose value is legitimately `null` is returned rather than falling back to `defaultValue`.
   - **Mutable Object Isolation**: `lookupVariant()` deep-clones structured object/array variant values with `structuredClone()` so callers mutating returned objects never corrupt shared cached snapshots.
4. **Fallthrough Default**: Evaluates `flag.fallthrough` (fixed variant or percentage rollout) with `{ kind: 'FALLTHROUGH' }`.

---

## 3. Deterministic Multi-Variant Rollouts (`packages/eval-core/src/bucket.ts`, `evaluate.ts`)

- **Weighted Rendezvous (HRW) Hashing**: For multi-variant rollouts, each positive-weight variant computes a deterministic uniform score $u \in (0, 1]$ derived from `SHA-256(salt + ":" + bucketKey + ":" + variant)` and ranks variants by $-\ln(u) / w_i$. Increasing one variant's weight pulls keys monotonically without reshuffling unrelated variants into each other.
- **Scalar Bucketing Identity**: In `evaluate.ts`, `normalizeBucketIdentity()` accepts only strings, finite numbers, or booleans; objects and arrays are rejected (`ERROR:NO_BUCKET_KEY`) rather than coerced to `"[object Object]"`.

---

## 4. Production Governance, Break-Glass & Guardrail Safety

- **Centralized Production Approval Boundary (`approvalPolicy.ts`)**: Production-scoped mutations (flag config, variants, archive state, referenced segments, revision restores, schedules, and production API keys) enforce change approvals inside the mutating transaction after locking `environments` `FOR SHARE`.
- **Audited Owner Break-Glass Kill Switch (`flags.service.ts`, `approvalPolicy.ts`)**: Organization `owner`s can immediately disable (`enabled: false`) an active flag in an approval-protected environment via `POST /toggle` with `{ emergencyDisable: true, reason }`. Non-owners (admins, editors, viewers), enable attempts, and config edits are rejected; every break-glass action records actor identity, role, reason, flag, environment, and `approvalBypassed` metadata in immutable `audit_logs`.
- **Guardrail Rollback Safety & Multi-Reporter Telemetry (`guardrailsService`, `ddsketch.ts`, `safety.ts`)**:
  - Guardrails persist explicit `rollbackEnabled` / `rollbackConfig` targets, enforce non-increasing exposure checks (`evaluateRollbackSafety`), and lock `rollout_guardrails` `FOR UPDATE` before computing the observation window and threshold decision.
  - Telemetry ingestion supports per-instance `reporterId` and optional `variantKey` attribution so horizontally scaled pods can report overlapping `[windowStart, windowEnd]` windows independently without false `409` conflicts, while still rejecting overlaps from the same `(reporterId, variantKey)`.
  - Latency `latency_p95_ms` merges DDSketch histograms via logarithmic bins (validated for consistent `alpha`); when histograms are omitted across reporters, the worst latest reporter window is used rather than averaging percentiles.
  - Explicit `staleAction` (`none | pause | rollback`) + `staleTimeoutMinutes` allow bounded fail-safe triggers via background sweeps (`evaluateDueStaleGuardrails`) if telemetry stops arriving.
  - Coarse hourly `evaluation_counts` are strictly separated from rolling-window guardrail decisions.

---

## 5. Snapshot Caching, ETags & Multi-Instance Bounds (`apps/api/src/modules/sdk`)

- **Pre-Parsed Version-Keyed Cache (`snapshotCache.ts`)**: Cache entries keyed by `${environmentId}:v${snapshotVersion}` store both serialized JSON (`body`, `etag`) and pre-parsed `{ flags, segments, allFlagKeys, clientVisibleFlagKeys }` structures so `POST /sdk/v1/evaluate` executes without reparsing the full snapshot JSON on every request.
- **Cross-Instance Staleness Bound (`SNAPSHOT_API_CACHE_TTL_MS = 2000`)**: Each API process caches `snapshotVersion` for at most **2,000 ms** before verifying against PostgreSQL. Every config, variant, archive, `clientVisible`, or segment mutation bumps `environments.snapshotVersion` in PostgreSQL and invalidates the local cache immediately.
- **Conditional `304` & Bounded Stale Serving (`snapshot.service.ts`)**:
  - `If-None-Match` matches return `304 Not Modified` (including `X-Switchyard-Stale: true` when serving from outage fallback).
  - Domain errors (`NotFoundError`, `UnauthenticatedError`) propagate directly; transient PostgreSQL outages fall back to `staleFallbackCache` up to `MAX_STALE_OUTAGE_MS` (10 minutes) before failing closed (`503`).

---

## 6. Optimistic Concurrency & Revision Integrity (`flags.service.ts`)

- **HTTP 409 Conflict Guard**: Every `FlagEnvironmentConfig` carries an integer `version`. `commitConfigInTx` executes atomic conditional SQL:
  ```sql
  UPDATE flag_environment_configs
  SET config = ..., enabled = ..., version = version + 1, updated_at = NOW(), updated_by = ...
  WHERE id = ...::uuid AND version = ...
  RETURNING *;
  ```
  If zero rows update, the transaction rolls back and throws `ConflictError` (`409 VERSION_CONFLICT` with current state).
- **Revision Restore Semantics**: `restoreRevision(orgId, projectKey, flagKey, envKey, { expectedVersion, fromVersion, comment }, actorId)` restores both `config` and the revision's `enabled` state as a new versioned revision so disabled flags cannot accidentally re-enable on restore.
- **Variant Referential Integrity**: Variant updates validate references across `offVariant`, direct rules/fallthrough, and rollout slice weights, rejecting broken removals with HTTP `422`.

---

## 7. Security, Multi-Tenancy & Rate Limiting (`auth.service.ts`, `rateLimiter.ts`, DB Roles)

- **Explicit Multi-Organization Context & Bound Refresh Tokens (`auth.service.ts`, `tokens.ts`)**:
  - Multi-organization logins without `orgId` return `{ requiresOrgSelection: true, selectionToken, organizations }` instead of guessing the oldest membership, followed by `POST /api/auth/select-org`. Authenticated users can switch contexts via `POST /api/auth/switch-org`.
  - `refresh_tokens.org_id` binds every refresh token family to its active organization; atomic conditional rotation (`UPDATE ... WHERE revoked_at IS NULL RETURNING *`) preserves and re-validates that exact organization membership, revoking the family on replay past the 10s concurrent-tab grace window or membership removal.
- **Timing Parity, Password Bounds & Non-Lockout Auth Limits (`tokens.ts`, `rateLimiter.ts`)**:
  - Unknown-email logins execute `comparePassword()` against `getDummyBcryptHash()` matching the live `BCRYPT_COST` (default 12), and `assertPasswordByteLength()` enforces bcrypt's 72 UTF-8 byte ceiling cleanly (`422`).
  - `authRateLimiter` keys on `(trustedIp, email)` + `trustedIp`, preventing unauthenticated attackers from locking out arbitrary victim accounts from remote IPs. `TRUST_PROXY` defaults to `false` (and Nginx overwrites `X-Forwarded-For` with `$remote_addr`).
- **Pre-Auth Guard + Batched Cross-Instance SDK Limiting (`sdk.routes.ts`, `rateLimiter.ts`)**:
  - `sdkPreAuthLimiter` (pure in-memory IP burst shield) and `requireSdkKey` (with regex format guard + 10s negative cache + 5s valid key cache) execute **before** per-key limits so invalid/unauthenticated SDK calls cause zero PostgreSQL writes.
  - `createBatchedSharedRateLimiter` tracks authenticated per-key counts in memory and flushes deltas in batches to `rate_limit_buckets` (`2s` interval or `max/20` batch, tightening near 90% of cap), eliminating a PostgreSQL write per SDK call while enforcing shared multi-instance caps.
- **Least-Privilege DB Role & Append-Only Audit (`schema.prisma`, migrations, `docker-compose.yml`)**:
  - `audit_logs` are protected by a PostgreSQL `BEFORE UPDATE OR DELETE` trigger (`audit_logs_append_only`) and revoked DML privileges on runtime role `switchyard_app`. In Docker Compose, a separate `migrate` job runs migrations and provisions `SWITCHYARD_APP_DB_PASSWORD`, while `api` connects solely as non-superuser `switchyard_app` and Postgres is not exposed publicly.

---

## 8. SDK Resilience & Context Safety

- **Node SDK (`packages/sdk-node/src/client.ts`, `poller.ts`)**:
  - `fetchSnapshot()` returns typed `SnapshotFetchResult` (`updated | not_modified | transient_error | fatal_error`). `waitForReady()` returns `false` rather than marking empty readiness on initial failure.
  - Both returned `5xx` and thrown network errors drive jittered exponential backoff (`Poller`), keeping any last known valid snapshot (`isStale: true`) while `401/403` stops polling immediately.
  - Optional analytics buffer evaluation counters (`batchId` idempotency, single-flight flushes, 4xx poison batch isolation, bounded `close()` drain).
- **React SDK (`packages/sdk-react/src/session.ts`, `index.tsx`)**:
  - Attaches `AbortController` per request, increments `generation` on `clientKey`/`context` change, clears previous-user flags immediately during context transitions, isolates `StrictMode` mount/unmount cycles, and applies bounded backoff on repeated poll failures (resetting on recovery).

---

## 9. Top 5 Files to Review Before an Interview

1. **`packages/eval-core/src/evaluate.ts` & `bucket.ts`** — Deterministic evaluation, HRW multi-variant stability, scalar bucketing identity, own-property safety, and variant cloning.
2. **`apps/api/src/modules/flags/flags.service.ts` & `approvals/approvalPolicy.ts`** — Transactional optimistic locking (`expectedVersion`), centralized production approvals, audited owner break-glass kill switch, and revision/snapshot sync.
3. **`apps/api/src/modules/sdk/snapshot.service.ts` & `snapshotCache.ts`** — Pre-parsed version-keyed snapshot cache (`2s` TTL), `304 Not Modified`, strict `AppError` separation, and bounded 10m outage fallback.
4. **`apps/api/src/modules/auth/auth.service.ts` & `lib/rateLimiter.ts`** — Org-bound atomic refresh rotation, explicit multi-org selection/switching, bcrypt cost parity, `(ip, email)` auth limits, and batched cross-instance SDK limiters.
5. **`apps/api/src/modules/guardrails/guardrails.service.ts`, `ddsketch.ts` & `safety.ts`** — `FOR UPDATE` evaluation locking, multi-reporter DDSketch aggregation, non-increasing rollback verification, and bounded stale-telemetry failsafe.
