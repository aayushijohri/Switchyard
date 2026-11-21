# Switchyard

> **Feature Flag and Remote Configuration Platform**  
> Ship dark, release gradually, and roll back in a second with local-evaluation SDKs, deterministic SHA-256 percentage rollouts, and transactional audit trails.

---

## 1. Architecture Overview

Switchyard is built as a modular monolith inside an npm workspaces monorepo:

```mermaid
flowchart TD
    subgraph ControlPlane["Control Plane"]
        Dashboard["React Dashboard (Vite + Tailwind)"] -->|"REST + JWT"| API["Express 4 API Server"]
        API -->|"Prisma ORM"| DB[("PostgreSQL 16")]
    end

    subgraph DataPlane["Data Plane (Customer Worker Process)"]
        CustomerApp["Host Application / Worker"] -->|"Method Call (<1µs)"| NodeSDK["@switchyard/sdk-node"]
        NodeSDK -->|"Local Evaluation"| EvalCore["@switchyard/eval-core"]
        NodeSDK -->|"In-Memory Cache"| SnapshotState[("Cached JSON Snapshot")]
    end

    API -->|"GET /sdk/v1/snapshot (ETag 304 / Polling 30s)"| NodeSDK
    Dashboard -.->|"Direct Evaluation Simulation"| EvalCore
```

- **Control Plane (`apps/api`, `apps/dashboard`)**: Manages flags, environments, targeting rules, and audit history. All mutations execute inside atomic PostgreSQL transactions.
- **Data Plane (`packages/sdk-node`, `packages/eval-core`)**: Evaluates feature flags locally in memory with **zero network latency** per evaluation call. The host application keeps running uninterrupted even if the Switchyard control plane goes offline.

---

## 2. Quick Start (Run Locally in 5 Commands)

```bash
# 1. Clone repository and install dependencies
git clone <repo-url> switchyard && cd switchyard
npm install

# 2. Start PostgreSQL 16 container
docker compose up -d

# 3. Configure environment and apply migrations
cp .env.example .env
npm run --workspace=@switchyard/api prisma:generate

# 4. Start API and React Dashboard
npm run dev:api &
npm run dev:dashboard &

# 5. Start Parcel & Co. Demo Store
npm run dev:demo
```

- **React Dashboard**: [http://localhost:5173](http://localhost:5173)
- **API Server**: [http://localhost:4000](http://localhost:4000)
- **Demo Store**: [http://localhost:3001](http://localhost:3001)

---

## 3. Environment Variables

| Variable | Description | Default / Example |
| :--- | :--- | :--- |
| `PORT` | API server listen port | `4000` |
| `NODE_ENV` | Runtime environment (`development`, `production`, `test`) | `development` |
| `DATABASE_URL` | PostgreSQL 16 connection string | `postgresql://postgres:postgres@localhost:5432/switchyard` |
| `JWT_ACCESS_SECRET` | 32+ character secret for signing 15-minute access JWTs | Set in `.env` |
| `JWT_REFRESH_SECRET` | 32+ character secret for HMAC refresh token validation | Set in `.env` |
| `BCRYPT_COST` | Salt rounds for password hashing | `12` |
| `APP_ORIGIN` | Public URL of dashboard for CORS / cookie configuration | `http://localhost:5173` |
| `SWITCHYARD_SERVER_KEY` | Server API key for SDK snapshot downloads | `sy_srv_...` |
| `SWITCHYARD_BASE_URL` | Base URL for SDK client communication | `http://localhost:4000` |

---

## 4. How Evaluation Works in 10 Lines

1. Application invokes `client.isEnabled('new-checkout', context)`.
2. SDK reads the environment's cached snapshot from process memory.
3. If flag does not exist or SDK is not ready, returns the caller's default value.
4. If flag is toggled OFF (kill switch), immediately serves the off variation.
5. Walks targeting rules from top to bottom; a rule matches only if all clauses evaluate to true.
6. The first matching rule serves its assigned variant or percentage rollout.
7. If no rules match, falls through to the default rule.
8. If a percentage rollout is evaluated, computes `SHA-256(salt + ":" + key)`.
9. The first 4 bytes modulo 10000 yield a deterministic bucket from `0..9999`.
10. Returns the variant synchronously in **under 1 microsecond without network I/O**.

---

## 5. SDK Usage

```typescript
import { SwitchyardClient } from '@switchyard/sdk-node';

const client = new SwitchyardClient({
  apiKey: process.env.SWITCHYARD_SERVER_KEY!,
  pollIntervalMs: 30000, // 30-second polling fallback with HTTP 304 ETags
  onError: (err) => console.warn('[Switchyard]', err.message),
});

// Wait for initial snapshot (resolves false on timeout, never throws)
await client.waitForReady({ timeoutMs: 3000 });

// Synchronous evaluations
const showNewCheckout = client.isEnabled('new-checkout', {
  key: user.id,
  plan: user.plan,
  country: user.country,
});

const maxCartItems = client.getValue<number>('max-cart-items', { key: user.id }, 10);
```

---

## 6. Key Design Decisions & Trade-Offs

### 1. Why No Redis?
- **Decision**: In-process memory caching for snapshots and SDK keys rather than a Redis cluster.
- **Trade-Off**: The snapshot cache has a 15-second TTL on each server instance. Writing a flag change invalidates the local instance immediately and propagates across others within 15 seconds. For the MVP scale, this eliminates infrastructure complexity, extra cost, and network failure modes between the API and cache.

### 2. Why JSONB for Targeting Rules?
- **Decision**: Rules and rollouts are stored as a validated JSON document inside `flag_environment_configs.config`.
- **Trade-Off**: Rules cannot be queried relationally (e.g. "find all rules checking attribute = 'country'"). In return, we gain atomic versioning, zero join overhead when reading an environment config, and trivial revision snapshots.

### 3. Why Optimistic Concurrency (HTTP 409)?
- **Decision**: Every environment configuration has an integer `version`. Writes send `expectedVersion` and perform `UPDATE ... WHERE id = $1 AND version = $2`.
- **Trade-Off**: If two engineers edit the same flag concurrently, the second save receives HTTP 409 `VERSION_CONFLICT` and must reload. This avoids holding database row locks while users edit web forms.

### 4. Why SHA-256 for Deterministic Rollouts?
- **Decision**: `SHA-256(salt + ":" + key)` modulo 10000.
- **Trade-Off**: SHA-256 is slightly slower than non-cryptographic hashes like Murmur3, but it is built into `node:crypto` with zero external dependencies, provides uniform distribution across $2^{32}$ states with negligible bias ($\approx 0.0002\%$), and guarantees monotonic cohort preservation when scaling from 10% to 50% rollout.

---

## 7. Known Limitations (Explicit Out of Scope)

The following features were deliberately excluded from the MVP scope:
- **A/B Testing & Statistical Significance**: Multivariate rollouts are supported for traffic splitting, but automated conversion tracking and Bayesian/frequentist hypothesis testing are excluded.
- **Scheduled Flag Activation**: Flags must be enabled or disabled manually via the UI or API.
- **Webhooks**: Downstream event webhooks on flag changes are not implemented.
- **Reusable Segments**: Targeting rules evaluate attributes inline per flag rather than linking shared segment definitions.
- **SSO / SAML**: Authentication uses email, password, and JWTs.

---

## 8. Parcel & Co. Demo Walkthrough

The demo store (`apps/demo-store`) showcases:
1. **Kill Switch**: Toggling `new-checkout` in the dashboard turns the express checkout button into a multi-step legacy checkout in real time.
2. **Targeting Rule**: Targeting users with `email endsWith "@company.com"` displays the express checkout exclusively for internal testers.
3. **Deterministic Rollout**: Setting default rollout to 25% and clicking **"Simulate 100 visitors"** shows ~25% of simulated users receiving the new experience. Increasing to 50% strictly includes all users from the 25% cohort without reshuffling.
4. **Remote Configuration**: Changing `checkout-banner` (string) or `max-cart-items` (number) immediately alters store behavior without redeploying the application.
