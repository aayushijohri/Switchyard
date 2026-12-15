# Switchyard — Engineering Architecture & Interview Guide

This guide connects Switchyard's core distributed systems, security, and evaluation concepts directly to their actual implementation in this repository.

---

## 1. Control Plane vs. Data Plane

Switchyard separates low-volume administrative writes from high-volume flag reads:

- **Control Plane (`apps/api`, `apps/dashboard`, PostgreSQL 16)**:
  - Stores normalized flags, per-environment configs, segments, scheduled changes, production approvals, guardrails, hashed API keys, and append-only audit logs.
  - All mutations execute in ACID Prisma transactions (`apps/api/src/modules/flags/flags.service.ts`) that atomically update configs, save revisions, write audit logs, and bump `environments.snapshotVersion`.
- **Data Plane (`packages/sdk-node`, `packages/eval-core`)**:
  - `SwitchyardClient` downloads an environment's signed snapshot (`GET /sdk/v1/snapshot`), validates it with Zod, and holds it in process memory.
  - Evaluating a flag calls `evaluate()` synchronously in memory (`packages/eval-core/src/evaluate.ts`) with **zero per-evaluation network calls** (measured via schema-validated `scripts/benchmark.mjs` on Node v22.21.0: `~0.38 µs` simple flag, `~0.55 µs` targeting rule, `~7.05 µs` segment + SHA-256 rollout).
- **Browser Data Plane (`packages/sdk-react`)**:
  - Browsers cannot safely cache server-side rules or `sy_srv_` keys, so `SwitchyardBrowserSession` (`packages/sdk-react/src/session.ts`) evaluates remotely via `POST /sdk/v1/evaluate` authenticated by a publishable client key (`sy_cli_`).

---

## 2. Evaluation Order & Defensive Semantics (`packages/eval-core/src/evaluate.ts`)

`evaluate(flag, context, defaultValue, options)` evaluates flags in deterministic order:

1. **Missing Flag**: Returns `defaultValue` with `{ kind: 'ERROR', errorCode: 'FLAG_NOT_FOUND' }`.
2. **Kill Switch (`flag.enabled === false`)**: Short-circuits before inspecting rules or rollouts and returns `flag.offVariant` with `{ kind: 'OFF' }`.
3. **Ordered Targeting Rules**: Iterates `flag.rules` top-to-bottom (`packages/eval-core/src/clauses.ts`).
   - All clauses in a rule combine with boolean `AND`. First matching rule wins (`{ kind: 'RULE_MATCH', ruleId }`).
   - **Own-property-safe traversal**: Uses `Object.prototype.hasOwnProperty.call` and explicitly blocks `__proto__`, `constructor`, and `prototype` path segments.
   - **Reusable Segments**: `segmentMatch` / `segmentNotMatch` resolve against `options.segments` (supporting `includedKeys`, `excludedKeys`, and rule lists while safely evaluating missing segments as non-matching).
   - **JSON `null` Variant Fidelity**: Uses explicit `!== undefined` checks rather than `??` so a JSON variant whose legitimate value is `null` is returned instead of falling back to `defaultValue`.
4. **Fallthrough Default**: Evaluates `flag.fallthrough` (fixed variant or percentage rollout) with `{ kind: 'FALLTHROUGH' }`.

---

## 3. Deterministic Multi-Variant Rollouts (`packages/eval-core/src/bucket.ts`)

```ts
// Weighted Rendezvous (HRW) score per variant:
// - Evaluates -ln(u) / weight deterministically per (salt, bucketKey, variantKey)
// - Guarantees zero churn between unchanged variants and proportional monotonic shifts
```

- **Weighted Rendezvous (HRW) Stability**: For multi-variant rollouts, each variant computes a deterministic uniform hash score $u \in (0, 1]$ from `SHA-256(salt + ":" + key + ":" + variant)` and ranks by $-\ln(u) / w_i$. Increasing one variant's weight only pulls users cleanly into that variant without reshuffling unrelated variants into each other.
- **Scalar Bucketing Identity**: In `evaluate.ts`, `bucketBy` resolves safely to string/number/boolean primitives; objects, arrays, and functions are never coerced via `String(obj)` into `[object Object]`.
- **Per-Flag Salt Independence & Strict Typed Targeting**: Random flag `salt` decorrelates cohorts across flags, while `clauses.ts` enforces strict JSON type equality (`30 !== "30"`, `true !== "true"`) with explicit array values for `in`/`notIn`.

---

## 4. Additional Hardening Highlights (Stages 2–5)

- **Centralized Production Approval Boundary (`approvalPolicy.ts`)**: All mutations touching protected environments (flags, variants, targeting, rollouts, segments, revision restores, schedules, and production API keys) verify approval requirements inside the database transaction before writing.
- **Bounded DB-Outage Evaluation & Append-Only Audit Logs**: API keys and snapshots carry a bounded 10-minute stale outage fallback (`MAX_STALE_OUTAGE_MS`) while keeping normal healthy revocation TTLs at 5s (`API_KEY_CACHE_TTL_MS`). `audit_logs` are protected at the PostgreSQL layer by a `BEFORE UPDATE OR DELETE` trigger (`audit_logs_append_only`) and revoked privileges on the `switchyard_app` runtime role.
- **Guardrail Rollback Safety & Re-arm Boundary (`guardrails.service.ts`)**: Guardrails persist explicit `rollbackEnabled` / `rollbackConfig` targets, enforce non-increasing exposure checks (`evaluateRollbackSafety`), lock the guardrail row `FOR UPDATE` before computing telemetry windows, validate DDSketch histogram `alpha` consistency, and ignore pre-`rearmedAt` samples.

---

## 4. Snapshot Caching, ETags & Multi-Instance Bounds (`apps/api/src/modules/sdk`)

- **Version-Keyed Cache (`snapshotCache.ts`)**: Cache entries are keyed by `${environmentId}:v${snapshotVersion}` inside bounded `Map` caches (`MAX_CACHE_ENTRIES = 2000`).
- **Cross-Instance Staleness Bound (`SNAPSHOT_API_CACHE_TTL_MS = 2000`)**: Each API process caches the environment's current `snapshotVersion` pointer for at most **2,000 ms**, after which it performs a lightweight version check against PostgreSQL. Any flag, variant, archive, segment, approval, or scheduled mutation atomically increments `environments.snapshotVersion` and immediately invalidates the local process cache.
- **Conditional `304` & Graceful Stale Serving (`snapshot.service.ts`)**:
  - Requests carrying `If-None-Match: "snap-<version>"` receive `304 Not Modified` with empty payload.
  - Authentic client/domain failures (`NotFoundError`, `UnauthenticatedError`) propagate immediately and are never masked as stale caches.
  - Only transient PostgreSQL connectivity failures fall back to `staleFallbackCache`, attaching `X-Switchyard-Stale: true` on both `200` and `304` responses.

---

## 5. Optimistic Concurrency & Revision Integrity (`flags.service.ts`)

- **HTTP 409 Conflict Guard**: Every `FlagEnvironmentConfig` carries an integer `version`. Updates run:
  ```ts
  await tx.flagEnvironmentConfig.updateMany({
    where: { id: existingConfig.id, version: input.expectedVersion },
    data: { ..., version: { increment: 1 } },
  });
  ```
  If `count === 0`, the transaction aborts and throws `ConflictError(409, 'VERSION_CONFLICT')`.
- **Revision Restore Semantics**: `restoreRevision(flagKey, envKey, revisionId)` restores both `config` **and** the revision's `enabled` state forward as a brand-new revision + version increment, preventing a previously disabled flag from silently turning ON during rollback.
- **Variant Referential Integrity**: Removing or renaming a variant checks both direct references (`offVariant`, `rule.serve.variant`, `fallthrough.variant`) and weighted rollout slices (`rule.serve.rollout.variations`, `fallthrough.rollout.variations`), rejecting broken deletions with HTTP 400.

---

## 6. Security & Concurrency Invariants

- **Atomic Refresh-Token Rotation (`auth.service.ts`)**: Token rotation uses a conditional SQL `UPDATE refresh_tokens SET revoked_at = NOW(), ... WHERE token_hash = $1 AND revoked_at IS NULL RETURNING ...`. If two concurrent requests race with the same token, only one succeeds (`count = 1`); the second sees an already-revoked token, triggers token-family reuse detection, and revokes the entire family.
- **Immediate Membership Freshness (`auth-middleware.ts`)**: `requireAuth` re-verifies the caller's live `Membership` row in PostgreSQL so demoted or removed users lose permissions immediately rather than remaining privileged until their 15m JWT expires.
- **Last-Owner Invariant (`orgs.service.ts`)**: Role demotions and member removals lock the parent organization row (`SELECT id FROM organizations WHERE id = $1 FOR UPDATE`) inside a transaction before counting owners, guaranteeing an organization can never end up with zero owners even under concurrent requests.
- **Dual API Key Model & Bounds (`apikeys.service.ts`)**: Keys use 32 random bytes Base62-encoded (`sy_srv_`, `sy_cli_`) and only SHA-256 hashes are stored. Key lookups and `lastUsedAt` throttles use bounded FIFO `Map` caches (max 5,000 entries) with a **5,000 ms** cross-instance revocation TTL (`API_KEY_CACHE_TTL_MS`).
- **Shared Rate Limiting & Audit Sanitization**: `authRateLimiter` persists sliding buckets to `RateLimitBucket` in PostgreSQL (`rateLimiter.ts`) so limits hold across multiple API instances without unbounded RAM growth. `audit.service.ts` preserves `false`, `0`, `null`, and ISO `Date` strings while recursively redacting credentials, tokens, hashes, and auth headers.

---

## 7. SDK Resilience & Context Safety

- **Node SDK (`packages/sdk-node/src/client.ts`, `poller.ts`)**:
  - `fetchSnapshot()` returns a discriminated `SnapshotFetchResult` (`updated | not_modified | transient_error | fatal_error`). `waitForReady()` returns `false` if initial fetch fails rather than claiming readiness with an empty snapshot.
  - Failed fetches (both thrown network errors and returned HTTP `5xx` errors) drive bounded exponential backoff with jitter (`maxBackoffMs`) and reset cleanly on recovery, while preserving any previously fetched valid snapshot (`isStale: true`).
  - `401/403` invalid key responses stop polling immediately and invoke `onError`.
- **React SDK (`packages/sdk-react/src/session.ts`)**:
  - `SwitchyardBrowserSession` attaches an `AbortController` to every evaluation request, increments a monotonic request generation counter, resets stale flags immediately when the canonical context key changes, and drops any late responses from superseded contexts or generations.

---

## 8. Product Workflow Extensions (Phase 4)

- **Reusable Segments (`modules/segments`)**: Evaluated first-class inside `eval-core` snapshots; dependency lookups use PostgreSQL `jsonb_path_exists` filtering and mutations atomically increment `environments.snapshotVersion`.
- **Production Approval Workflows (`modules/approvals`)**: Environments with `requireApproval = true` block direct edits (`APPROVAL_REQUIRED`, HTTP 403) and route mutations through reviewable diffs (`ApprovalRequest`), optionally enforcing separation of duties (`requireSelfApprovalBlock`). Expiry commits `status = 'expired'` + `approval.expired` audit record before throwing `409 APPROVAL_EXPIRED`.
- **Scheduled Changes (`modules/schedules`)**: Background worker claims due schedules atomically via `FOR UPDATE SKIP LOCKED`, and failure handlers use conditional `UPDATE ... WHERE status = 'pending'` so concurrent completions can never be overwritten with failures.
- **Rollout Guardrails & Genuine Analytics (`modules/guardrails`, `modules/analytics`)**: Opt-in SDK batched event counters (`POST /sdk/v1/events`) require server keys (`sy_srv_`), validate timestamp/count limits, and deduplicate by `batchId` inside `analytics_ingestion_batches`. Guardrails merge `latency_p95_ms` using logarithmic DDSketch histograms (never averaging p95 values), reject overlapping windows (`409`), transition atomically `armed` -> `triggered` (system audit `actorUserId: null` preserving `createdBy`), and require explicit re-arming (`POST /guardrails/:id/rearm`).

---

## 9. Top 5 Files to Review Before an Interview

1. **`packages/eval-core/src/evaluate.ts` & `bucket.ts`** — Pure deterministic evaluation, own-property traversal, scalar bucketing identity, and `null`-preserving JSON evaluation.
2. **`packages/sdk-node/src/client.ts` & `poller.ts`** — Typed `SnapshotFetchResult`, readiness guarantees, bounded jittered backoff on outages, stale snapshot preservation, and opt-in telemetry flushing.
3. **`apps/api/src/modules/flags/flags.service.ts`** — Optimistic concurrency (`expectedVersion`), ACID transactions linking revisions/audit/snapshot versions, `enabled`-preserving rollbacks, and variant integrity.
4. **`apps/api/src/modules/sdk/snapshot.service.ts` & `snapshotCache.ts`** — Version-keyed bounded caching (`2000ms` TTL), `304 Not Modified`, strict `AppError` propagation vs transient Postgres `X-Switchyard-Stale` fallback.
5. **`apps/api/src/modules/auth/auth.service.ts` & `apps/api/src/lib/auth-middleware.ts`** — Single-winner SQL refresh-token rotation, family reuse revocation, and real-time DB membership validation.
