# Switchyard — Engineering Architecture & Interview Guide

This document is a technical walkthrough of Switchyard's architecture, design decisions, data structures, and edge-case behaviors. It connects the high-level system design to the exact source files and functions implemented in this repository.

---

## 1. Control Plane vs. Data Plane Architecture

### High-Level Distinction
Switchyard is strictly partitioned into two operational planes:

```
+-----------------------------------------------------------------------------------+
|                                  CONTROL PLANE                                    |
|                                                                                   |
|  [ React Dashboard ] ---> [ Express REST API ] ---> [ PostgreSQL 16 (Prisma) ]   |
|         |                        |                                                |
|   (Admin UI)               (Auth, RBAC,                                           |
|                           Versioned Writes)                                       |
+-----------------------------------------------------------------------------------+
                                   |
                Snapshot Poll (30s) / Conditional ETag
                                   v
+-----------------------------------------------------------------------------------+
|                                   DATA PLANE                                      |
|                                                                                   |
|  Customer App Worker Process:                                                     |
|  +-----------------------------------------------------------------------------+  |
|  | [ SwitchyardClient ]                                                        |  |
|  |       |                                                                     |  |
|  |  In-Memory Snapshot Cache <--- Cached JSON Flags & Targeting Rules           |  |
|  |       |                                                                     |  |
|  |  packages/eval-core                                                         |  |
|  |  `isEnabled()` / `getValue()` (Synchronous Pure Function Evaluation, <1µs)   |  |
|  +-----------------------------------------------------------------------------+  |
+-----------------------------------------------------------------------------------+
```

- **Control Plane (`apps/api` & `apps/dashboard`)**:
  - Purpose: Creation, configuration, auditing, versioning, and environment management of feature flags.
  - Access: Authenticated engineers and admins via JWT access tokens and HTTP-only rotating refresh cookies.
  - Read/Write Profile: Low write volume (tens of flag changes per day), strict ACID transaction requirements.
- **Data Plane (`packages/sdk-node` & `packages/eval-core`)**:
  - Purpose: Evaluating whether a feature is active for an incoming request or user in production.
  - Execution Location: Runs **in-process inside the customer's application**.
  - Read/Write Profile: Massive read volume (thousands of evaluations per second).
  - Network Cost: **0ms network latency per evaluation**. Flags are evaluated in memory from cached snapshots.

---

## 2. Feature Flag Evaluation Engine (`packages/eval-core`)

Flag evaluation is implemented as a pure mathematical function:
```typescript
evaluate(flag: FlagDefinition, context: EvaluationContext, defaultValue?: unknown): EvaluationResult
```
Source file: `packages/eval-core/src/evaluate.ts`.

### Strict Order of Checks
1. **Flag Existence Check**:
   If `!flag || !flag.key || !flag.salt`, returns `defaultValue` with reason `{ kind: 'ERROR', error: 'FLAG_NOT_FOUND' }`.
2. **Kill Switch (Master Environment Toggle)**:
   If `flag.enabled === false`, immediately short-circuits and serves `flag.offVariant` with reason `{ kind: 'OFF' }`. Rules are never inspected.
3. **Ordered Targeting Rules**:
   Iterates `flag.rules` sequentially from index `0` to `n-1`.
   - If `rule.enabled === false`, it is skipped.
   - A rule matches **if and only if all of its clauses match** (boolean `AND` conjunction).
   - **First matching rule wins**. Subsequent rules are ignored.
   - Serves the rule's variant or executes its rollout, returning reason `{ kind: 'RULE_MATCH', ruleId: rule.id }`.
4. **Default Rule (Fallthrough)**:
   If no targeting rules match, falls through to `flag.fallthrough`. Serves its variant or rollout with reason `{ kind: 'FALLTHROUGH' }`.

---

## 3. Deterministic Hashing & Rollout Allocation (`packages/eval-core/src/bucket.ts`)

### Why NOT `Math.random()`?
- `Math.random()` produces stateful flicker: a customer refreshing the checkout page would receive Variant A on request 1 and Variant B on request 2.
- Expanding a rollout from 10% to 50% using `Math.random()` would reshuffle the entire population, giving new bugs to already-tested users while taking the feature away from customers who were already using it.

### The Algorithm
```typescript
export function bucket(salt: string, keyValue: string): number {
  const input = `${salt}:${keyValue}`;
  const hash = createHash('sha256').update(input).digest();
  const n = hash.readUInt32BE(0); // First 4 bytes as unsigned 32-bit big-endian int
  return n % 10000;               // Range: 0..9999 (basis points)
}
```

### Essential Properties
1. **Deterministic & Pure**: `(salt, key)` will calculate the identical bucket integer across any Node.js process, server, or client with zero shared state.
2. **Monotonic Ramp-Up**:
   - A 10% rollout covers buckets `0..999`.
   - A 50% rollout covers buckets `0..4999`.
   - Every user in `0..999` is strictly contained in `0..4999`. No user is ever displaced when a rollout is increased.
3. **Per-Flag Salt Independence**:
   - Each flag has a cryptographically random salt generated upon creation (e.g. `salt = "k9x2q7mf"`).
   - Without salt, User 42 would fall into the first 10% on *every* flag in the company. Salt decorrelates user buckets across distinct flags.
4. **Negligible Modulo Bias**:
   - $2^{32} \pmod{10000} = 4,294,967,296 \pmod{10000} = 7296$.
   - The theoretical bias is $\approx 0.0002\%$, which is mathematically negligible for feature releases.

---

## 4. Targeting Rules & Clause Matching (`packages/eval-core/src/clauses.ts`)

### Supported Operators
- Equality: `eq`, `neq`
- Set Membership: `in`, `notIn`
- String Matching: `contains`, `startsWith`, `endsWith` (case-sensitive)
- Numerical Comparisons: `gt`, `gte`, `lt`, `lte`
- Existence: `exists`

### Defensive Edge Cases
- **Missing Context Attribute**:
  If an attribute is undefined or missing from the user context, the clause evaluates to `false` for **all operators** (including `neq` and `notIn`), except `exists: [false]`.
  *Why?* To prevent accidentally targeting unknown users with negative rules (e.g. `country != "US"` must not match anonymous visitors whose country is unknown).
- **Type Mismatches**:
  Comparing a string with `gt` or a number with `startsWith` evaluates cleanly to `false` and **never throws an exception**.
- **Dot-Path Resolution**:
  Context attributes support nested property access (e.g. `address.country` or `billing.plan.tier`).

---

## 5. Snapshot Caching, ETags & Propagation (`apps/api/src/modules/sdk`)

### Snapshot Storage & Invalidation
- The snapshot endpoint `GET /sdk/v1/snapshot` is protected by high-entropy Server API keys.
- **Server Cache**: A process-level `Map<environmentId, CachedSnapshotEntry>` stores the serialized snapshot JSON and its ETag (`"snap-<snapshot_version>"`).
- **TTL**: 15 seconds. After TTL expires, a lightweight query checks `environments.snapshot_version`. If unchanged, the cached payload is extended without querying flags or rules.
- **Immediate Invalidation**: Any write in `flags.service.ts` immediately evicts the cached entry for that environment on the instance.

### HTTP ETag Conditional Requests
- The Node.js SDK sends `If-None-Match: "snap-42"`.
- If no configuration change occurred, the API immediately responds with **`304 Not Modified`** and an empty body.
- Network bandwidth is minimized and deserialization overhead is zero.

---

## 6. Optimistic Concurrency Control (`apps/api/src/modules/flags/flags.service.ts`)

### Preventing Overwrite Races
Two developers open Flag A at version 7 simultaneously. Developer 1 saves a 20% rollout. Developer 2 saves a rule change.
Without concurrency control, Developer 2 would silently wipe out Developer 1's rollout.

### Implementation
The update query requires an exact version match:
```sql
UPDATE flag_environment_configs
SET config = $1, enabled = $2, version = version + 1, updated_at = NOW(), updated_by = $3
WHERE id = $4 AND version = $5
RETURNING *;
```
If another transaction updated the record first, the row count is `0`.
The service catches this and throws a `ConflictError(409, 'VERSION_CONFLICT')` returning the current version and configuration:
```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "Flag was modified by another user",
    "currentVersion": 8,
    "current": { ... }
  }
}
```
The React dashboard detects HTTP 409, preserves the user's local edits in draft state, and displays the conflict resolution banner.

---

## 7. Transactional Audit Logging & Revision Rollback

### Atomicity Guarantee
Every configuration update, kill switch toggle, or revision restore executes inside a single `prisma.$transaction`:
1. Atomic conditional update on `flag_environment_configs`
2. Insert immutable snapshot into `flag_config_revisions`
3. Insert entry into `audit_logs` (with before/after states)
4. Increment `environments.snapshot_version`

If the audit log insert fails, the configuration change rolls back. There is **no valid database state where a configuration change exists without an audit record**.

### Rollback / Restore Semantics
Restoring a previous configuration revision (e.g. rolling back from v12 to v9) **never decrements or rewrites version history**. It reads the snapshot of v9 and writes it forward as **v13** with action `flag.config.restored`. Audit history remains strictly append-only.

---

## 8. API Key Security & Dual-Key Model (`apps/api/src/modules/apikeys`)

| Property | Server Key (`sy_srv_...`) | Client Key (`sy_cli_...`) |
| :--- | :--- | :--- |
| **Exposure** | Backend services only. Keep secret. | Safe in frontend bundles (React/Browser). |
| **Permissions** | Snapshot download (`GET /sdk/v1/snapshot`), Remote evaluate. | Remote evaluate only (`POST /sdk/v1/evaluate`). |
| **Rules Visibility** | Full rule definitions and salt downloaded. | **Zero rules returned**. Returns evaluated variant only. |
| **Storage at Rest** | SHA-256 hash. Plaintext discarded after creation. | SHA-256 hash. Plaintext discarded after creation. |
| **Revocation** | Immediate on current instance, <30s across cluster. | Immediate on current instance, <30s across cluster. |

### Why SHA-256 for API keys instead of Bcrypt?
- Bcrypt is designed with high computational cost to slow down dictionary attacks on low-entropy human passwords (8-16 characters).
- API keys are 256-bit cryptographically random strings (`randomBytes(32)` in Base62). Brute-force and rainbow table attacks are computationally impossible against 256 bits of entropy.
- Fast SHA-256 hashing allows sub-millisecond authentication verification for high-throughput SDK snapshot requests.

---

## 9. Multi-Tenancy & Data Isolation

- Every database query in the control plane is strictly filtered by `orgId` extracted from the cryptographically verified JWT access token.
- Accessing a project, flag, or API key belonging to another organization returns **`404 NOT_FOUND`** (never `403 FORBIDDEN`) to prevent leaking the existence of competitor entities.
- Table-driven RBAC ensures:
  - `viewer`: Read-only access across flags, environments, audit logs.
  - `editor`: Can create and toggle flags, manage rules, and generate keys.
  - `owner`: Can update organization details, manage billing, change roles, and delete projects.

---

## 10. SDK Failure Modes & Graceful Degradation

| Failure Mode | SDK Behavior | Host Application Impact |
| :--- | :--- | :--- |
| **API Unreachable on Startup** | `waitForReady({ timeoutMs })` resolves `false`. | `isEnabled()` returns caller's `defaultValue`. Host app boots normally. |
| **API Goes Down After Startup** | Poller fails silently; retries with exponential backoff and jitter. | `isEnabled()` continues evaluating from cached snapshot. Zero degradation. |
| **ETag Matches (304)** | Snapshot remains untouched in memory. | Zero deserialization, zero network payload. |
| **API Key Revoked (401)** | SDK terminates polling timer immediately; fires `onError(INVALID_KEY)`. | Serves last valid cached snapshot until process restarts. |
| **Malformed Snapshot Received** | Zod schema validation fails; payload rejected. | Previous valid snapshot is preserved. |
| **Postgres Outage at Server** | API detects DB error; checks in-process cache; serves stale snapshot with `X-Switchyard-Stale: true`. | SDK refreshes successfully from stale server snapshot. |

---

## 11. Authentication Security, Rate Limiting & Token Rotation

### Refresh Token Rotation with Family Reuse Detection
- **Mechanism**: Every refresh request revokes the previous refresh token and generates a new token pair within the token family.
- **Reuse Detection**: If a previously consumed or revoked refresh token is presented again (indicating token theft or replay), the entire token family is immediately invalidated, forcing re-authentication.
- **Storage**: Plaintext refresh tokens are never stored in the database; only cryptographic SHA-256 hashes are persisted. Tokens are transmitted exclusively in `Secure`, `HttpOnly`, `SameSite=Lax` cookies.

### Authentication Rate Limiting
- **Protection**: Brute-force and credential-stuffing protection on `/api/v1/auth/signup` and `/api/v1/auth/login`.
- **Implementation**: In-memory token bucket limiter (`apps/api/src/lib/rateLimiter.ts`) enforcing a strict limit of 10 requests per 15 minutes per IP address.
- **Headers & Response**: Excess requests receive `429 Too Many Requests` with a standard `Retry-After: <seconds>` response header and JSON error payload conforming to the Switchyard API error format.

---

## 12. Verified 21-Step Genuine Integration Workflow

The entire system is continuously verified through an automated end-to-end integration test (`apps/api/test/end-to-end-workflow.test.ts`) that executes against the live Express server and real PostgreSQL 16 database with zero network or database mocks:
1. **Signup**: Transactionally creates User, Organization, and Owner membership via real HTTP `POST /api/auth/signup`.
2. **PostgreSQL Persistence**: Queries database directly with Prisma to confirm User and Organization records exist.
3. **Login Authentication**: Authenticates via `POST /api/auth/login` and receives 15-minute JWT access token.
4. **Project Access**: Queries `GET /api/projects` and retrieves default project `my-first-project`.
5. **Flag Creation**: Defines a new boolean flag (`new-checkout`) with `true`/`false` variants.
6. **Environment Configuration**: Configures production targeting rules.
7. **25% Rollout**: Sets deterministic percentage rollout using basis points (`2500` and `7500`).
8. **Server Key Generation**: Generates high-entropy `sy_srv_...` key, persists its SHA-256 hash.
9. **SDK Initialization**: Instantiates `SwitchyardClient` with that key and connects to real Express API.
10. **Snapshot Synchronization**: `client.waitForReady()` fetches live JSON snapshot from `GET /sdk/v1/snapshot`.
11. **Local Evaluation**: Evaluates 1,000 unique user keys; confirms statistical allocation (~25%) and stable assignments.
12. **Assignment Stability**: Re-evaluates 100 users to prove 100% stable assignments without flicker.
13. **Rollout Increase to 50%**: Updates production rollout configuration to 5,000 basis points via real API.
14. **SDK Snapshot Refresh**: `client.fetchSnapshot()` retrieves updated version 3 configuration.
15. **Monotonicity Verification**: Refreshes SDK snapshot and verifies that 100% of users who evaluated to `true` at 25% **still evaluate to `true` at 50%** (zero displaced users).
16. **Kill Switch (Instant Off)**: Toggles `enabled: false` via `POST .../toggle`.
17. **Kill Switch Verification**: `client.fetchSnapshot()` verifies that 100% of user evaluations immediately return `false` (offVariant) with reason `OFF`.
18. **Audit Log Verification**: Queries `GET /api/audit` and verifies `flag.created`, `flag.config.updated`, and `apikey.created` audit records.
19. **Tenant Isolation**: Registers Tenant Beta and confirms that attempting to read Tenant Alpha's flag returns HTTP 404 `NotFoundError` (preventing entity existence leakage).
20. **Session Identity**: Verifies `GET /api/auth/me` returns authenticated user identity and role.
21. **Token Rotation & Logout**: Verifies `POST /api/auth/refresh` rotates the refresh cookie and `POST /api/auth/logout` cleans up the session.

---

## 13. The 5 Core Source Files Every Candidate Must Master

When reverse-engineering and discussing Switchyard in technical interviews, focus on these 5 core files:

1. **`packages/eval-core/src/bucket.ts`** *(Deterministic Rollout Mathematics)*:
   - Demonstrates how `SHA-256(salt + ":" + key)` produces a uniform distribution over 0..9999 basis points.
   - Explains why the algorithm guarantees monotonic cohort preservation when expanding rollouts from 10% to 50%.
2. **`packages/eval-core/src/evaluate.ts`** *(Pure Evaluation Engine)*:
   - Contains the evaluation decision tree: Flag existence -> Kill switch short-circuit -> Ordered rule evaluation -> Fallthrough default.
   - Shows how missing attributes and type mismatches fail safely without throwing exceptions.
3. **`packages/sdk-node/src/client.ts`** *(Data Plane Client & Resilience)*:
   - Implements local evaluation from in-memory snapshots with sub-microsecond latency.
   - Demonstrates HTTP 304 ETag caching, background polling with exponential backoff and jitter, and graceful fallback to the last valid snapshot during network partitions.
4. **`apps/api/src/modules/flags/flags.service.ts`** *(Optimistic Concurrency & ACID Mutations)*:
   - Implements conditional SQL `UPDATE ... WHERE id = $1 AND version = $2` to prevent lost-update anomalies, returning HTTP 409 `VERSION_CONFLICT`.
   - Links flag updates, revision history snapshots, and audit log entries inside atomic PostgreSQL transactions.
5. **`apps/api/src/modules/auth/auth.service.ts`** *(Enterprise Authentication & Token Security)*:
   - Implements transactional tenant signup (User, Organization, Owner Membership, default Project).
   - Manages cryptographically secure rotating refresh tokens with token family reuse detection and immediate family revocation upon replay attack.


