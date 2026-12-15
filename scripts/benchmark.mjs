import assert from 'node:assert/strict';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import {
  evaluate,
  FlagEnvironmentConfigSchema,
  FlagKindSchema,
  SegmentInputSchema,
} from '../packages/eval-core/dist/index.js';

function validateFlagFixture(flag, segments = {}) {
  FlagKindSchema.parse(flag.kind);
  assert.ok(typeof flag.key === 'string' && flag.key.length > 0, 'Flag key missing');
  assert.ok(typeof flag.salt === 'string' && flag.salt.length > 0, 'Flag salt missing');
  assert.ok(Array.isArray(flag.variants) && flag.variants.length >= 2, 'Variants missing');

  const config = FlagEnvironmentConfigSchema.parse({
    offVariant: flag.offVariant,
    fallthrough: flag.fallthrough,
    rules: flag.rules,
  });

  const variantKeys = new Set(flag.variants.map((v) => v.key));
  assert.ok(variantKeys.has(config.offVariant), `offVariant '${config.offVariant}' missing in variants`);

  const verifyServe = (serve) => {
    if (serve.type === 'variant') {
      assert.ok(variantKeys.has(serve.variant), `Variant '${serve.variant}' missing`);
    } else {
      const total = serve.variations.reduce((sum, v) => sum + v.weight, 0);
      assert.equal(total, 10000, `Rollout weights must total 10000 (got ${total})`);
      for (const slice of serve.variations) {
        assert.ok(variantKeys.has(slice.variant), `Rollout variant '${slice.variant}' missing`);
      }
    }
  };

  verifyServe(config.fallthrough);
  for (const rule of config.rules) {
    verifyServe(rule.serve);
  }

  for (const seg of Object.values(segments)) {
    SegmentInputSchema.parse({
      key: seg.key,
      name: seg.key,
      includedKeys: seg.includedKeys,
      excludedKeys: seg.excludedKeys,
      rules: seg.rules,
    });
  }
}

function percentile(sorted, p) {
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
}

function runBatchBench({ label, contexts, flag, segments, defaultValue, warmupCount = 10000, batchSize = 1000, batches = 100 }) {
  for (let i = 0; i < warmupCount; i += 1) {
    evaluate(flag, contexts[i % contexts.length], defaultValue, segments);
  }

  const batchMeansUs = new Array(batches);
  let totalMs = 0;
  for (let b = 0; b < batches; b += 1) {
    const start = performance.now();
    for (let i = 0; i < batchSize; i += 1) {
      evaluate(flag, contexts[(b * batchSize + i) % contexts.length], defaultValue, segments);
    }
    const elapsedMs = performance.now() - start;
    totalMs += elapsedMs;
    batchMeansUs[b] = (elapsedMs * 1000) / batchSize;
  }

  const sorted = [...batchMeansUs].sort((a, b) => a - b);
  const totalEvals = batchSize * batches;
  const meanUsPerEval = (totalMs * 1000) / totalEvals;
  const opsPerSec = Math.round((totalEvals / totalMs) * 1000);

  return {
    label,
    warmupEvals: warmupCount,
    batchSize,
    batches,
    totalEvals,
    totalMs: Number(totalMs.toFixed(2)),
    opsPerSec,
    meanUsPerEval: Number(meanUsPerEval.toFixed(4)),
    p50BatchUsPerEval: Number(percentile(sorted, 0.5).toFixed(4)),
    p95BatchUsPerEval: Number(percentile(sorted, 0.95).toFixed(4)),
  };
}

const disabledFlag = {
  key: 'bench-disabled',
  kind: 'boolean',
  salt: 'salt-disabled-01',
  variants: [
    { key: 'true', value: true },
    { key: 'false', value: false },
  ],
  enabled: false,
  offVariant: 'false',
  rules: [
    {
      id: 'never-reached',
      enabled: true,
      clauses: [{ attribute: 'plan', operator: 'eq', values: ['enterprise'] }],
      serve: { type: 'variant', variant: 'true' },
    },
  ],
  fallthrough: { type: 'variant', variant: 'true' },
  version: 1,
};

const simpleFlag = {
  key: 'bench-simple',
  kind: 'boolean',
  salt: 'salt-simple-02',
  variants: [
    { key: 'true', value: true },
    { key: 'false', value: false },
  ],
  enabled: true,
  offVariant: 'false',
  rules: [],
  fallthrough: { type: 'variant', variant: 'true' },
  version: 1,
};

const targetingFlag = {
  key: 'bench-targeting',
  kind: 'string',
  salt: 'salt-targeting-03',
  variants: [
    { key: 'vip', value: 'priority-checkout' },
    { key: 'standard', value: 'standard-checkout' },
    { key: 'off', value: 'disabled' },
  ],
  enabled: true,
  offVariant: 'off',
  rules: [
    {
      id: 'rule-enterprise-us',
      enabled: true,
      clauses: [
        { attribute: 'plan', operator: 'in', values: ['enterprise'] },
        { attribute: 'region', operator: 'eq', values: ['us-east'] },
      ],
      serve: { type: 'variant', variant: 'vip' },
    },
  ],
  fallthrough: { type: 'variant', variant: 'standard' },
  version: 2,
};

const segmentMap = {
  'beta-cohort': {
    key: 'beta-cohort',
    includedKeys: ['user_1'],
    excludedKeys: ['blocked-user'],
    rules: [
      {
        id: 'seg-r1',
        clauses: [
          { attribute: 'plan', operator: 'in', values: ['pro', 'enterprise'] },
          { attribute: 'region', operator: 'eq', values: ['us-east'] },
        ],
      },
    ],
  },
};

const rolloutAndSegmentFlag = {
  key: 'bench-segment-rollout',
  kind: 'string',
  salt: 'salt-rollout-04',
  variants: [
    { key: 'control', value: 'control-v1' },
    { key: 'treatment', value: 'treatment-v2' },
    { key: 'off', value: 'off' },
  ],
  enabled: true,
  offVariant: 'off',
  rules: [
    {
      id: 'rule-beta-split',
      enabled: true,
      clauses: [{ attribute: 'key', operator: 'segmentMatch', values: ['beta-cohort'] }],
      serve: {
        type: 'rollout',
        bucketBy: 'key',
        variations: [
          { variant: 'control', weight: 5000 },
          { variant: 'treatment', weight: 5000 },
        ],
      },
    },
  ],
  fallthrough: {
    type: 'rollout',
    bucketBy: 'key',
    variations: [
      { variant: 'treatment', weight: 2500 },
      { variant: 'control', weight: 7500 },
    ],
  },
  version: 3,
};

// 1. Strictly validate every fixture against real Zod schemas before benchmarking
validateFlagFixture(disabledFlag);
validateFlagFixture(simpleFlag);
validateFlagFixture(targetingFlag);
validateFlagFixture(rolloutAndSegmentFlag, segmentMap);

const contexts = Array.from({ length: 1000 }, (_, i) => ({
  key: `user_${i}`,
  plan: i % 3 === 0 ? 'enterprise' : i % 2 === 0 ? 'pro' : 'free',
  region: i % 4 === 0 ? 'us-east' : 'eu-west',
}));

// 2. Assert evaluation correctness, reasons, determinism & rollout distribution before timing
const disabledCheck = evaluate(disabledFlag, contexts[0], true);
assert.equal(disabledCheck.reason.kind, 'OFF');
assert.equal(disabledCheck.value, false);

const simpleCheck = evaluate(simpleFlag, contexts[0], false);
assert.equal(simpleCheck.reason.kind, 'FALLTHROUGH');
assert.equal(simpleCheck.value, true);

const vipCheck = evaluate(targetingFlag, { key: 'u0', plan: 'enterprise', region: 'us-east' }, 'off');
assert.equal(vipCheck.reason.kind, 'RULE_MATCH');
assert.equal(vipCheck.variant, 'vip');

const fallthroughCheck = evaluate(targetingFlag, { key: 'u1', plan: 'free', region: 'eu-west' }, 'off');
assert.equal(fallthroughCheck.reason.kind, 'FALLTHROUGH');
assert.equal(fallthroughCheck.variant, 'standard');

let fallthroughTreatmentCount = 0;
let fallthroughTotal = 0;
for (let i = 0; i < contexts.length; i += 1) {
  const res1 = evaluate(rolloutAndSegmentFlag, contexts[i], 'off', segmentMap);
  const res2 = evaluate(rolloutAndSegmentFlag, contexts[i], 'off', segmentMap);
  assert.deepEqual(res1, res2, 'Evaluation must be deterministic');
  assert.ok(res1.reason.kind === 'RULE_MATCH' || res1.reason.kind === 'FALLTHROUGH');
  if (res1.reason.kind === 'FALLTHROUGH') {
    fallthroughTotal += 1;
    if (res1.variant === 'treatment') fallthroughTreatmentCount += 1;
  }
}
const observedRate = fallthroughTreatmentCount / fallthroughTotal;
assert.ok(observedRate > 0.18 && observedRate < 0.32, `Unexpected fallthrough treatment share: ${observedRate}`);

// 3. Execute batched timings
const results = [
  runBatchBench({ label: 'Disabled flag (kill switch short-circuit)', contexts, flag: disabledFlag, segments: {}, defaultValue: false }),
  runBatchBench({ label: 'Simple boolean flag (fallthrough variant)', contexts, flag: simpleFlag, segments: {}, defaultValue: false }),
  runBatchBench({ label: 'Multi-clause targeting rule evaluation', contexts, flag: targetingFlag, segments: {}, defaultValue: 'off' }),
  runBatchBench({ label: 'Segment lookup + SHA-256 rollout allocation', contexts, flag: rolloutAndSegmentFlag, segments: segmentMap, defaultValue: 'off' }),
];

console.log(
  JSON.stringify(
    {
      kind: 'in_process_microbenchmark',
      scope: 'Pure synchronous @switchyard/eval-core evaluation in Node.js memory (zero HTTP, zero Express middleware, zero PostgreSQL). Use scripts/load-test.mjs for real HTTP endpoint load testing.',
      methodology:
        'Schema-validated fixtures; 10,000-eval JIT warmup followed by 100 timed batches of 1,000 evaluations (100,000 evals per case) measured synchronously in-process.',
      runtime: {
        nodeVersion: process.version,
        platform: `${os.platform()} ${os.arch()}`,
        cpuModel: os.cpus()[0]?.model || 'unknown',
        cpuCount: os.cpus().length,
      },
      verifiedAssertions: {
        offReason: disabledCheck.reason.kind,
        simpleReason: simpleCheck.reason.kind,
        targetingMatchReason: vipCheck.reason.kind,
        rolloutFallthroughShareObserved: Number(observedRate.toFixed(4)),
      },
      results,
    },
    null,
    2
  )
);
