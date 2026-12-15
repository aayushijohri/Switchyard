# @switchyard/eval-core

Zero-network, pure TypeScript feature flag evaluation engine for Switchyard.

## Capabilities

- Deterministic user bucketing via SHA-256 (`salt:bucketKey`)
- Monotonic 2-variant rollouts and stable multi-variant allocation using Weighted Rendezvous (HRW) Hashing
- Own-property-safe targeting rule and segment evaluation (`equals`, `notEquals`, `contains`, `startsWith`, `in`, `notIn`, `gt`, `gte`, `lt`, `lte`, `semverGt`, `semverGte`, `semverLt`, `semverLte`, `segmentMatch`, `segmentNotMatch`)
- Strict JSON schema validation via Zod (`CreateFlagSchema`, `FlagEnvironmentConfigSchema`, `FlagVariantSchema`)
- Defensive deep cloning of structured variant values on lookup so callers cannot mutate cached snapshots

## Usage

```ts
import { evaluate, type FlagDefinition } from '@switchyard/eval-core';

const result = evaluate(
  flagDefinition,
  { key: 'user-42', plan: 'pro' },
  false,
  segmentsMap
);

console.log(result.value, result.variant, result.reason);
```
