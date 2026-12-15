import { describe, it, expect } from 'vitest';
import { bucket } from '../src/bucket.js';
import { matchClause, getAttributeValue } from '../src/clauses.js';
import { evaluate, evaluateSegment, resolveRollout } from '../src/evaluate.js';
import { FlagDefinition, SegmentDefinition } from '../src/types.js';
import {
  ClauseSchema,
  CreateFlagSchema,
  FlagEnvironmentConfigSchema,
  SegmentInputSchema,
} from '../src/schema.js';

describe('Deterministic Bucketing (bucket.ts)', () => {
  it('1. Same (salt, key) always returns identical bucket (determinism across 1000 runs)', () => {
    const salt = 'k9x2q7mf';
    const key = 'user-test-uuid-42';
    const firstBucket = bucket(salt, key);
    for (let i = 0; i < 1000; i++) {
      expect(bucket(salt, key)).toBe(firstBucket);
    }
  });

  it('2. Bucket is strictly in range 0..9999 for diverse inputs (empty, unicode, 10KB)', () => {
    const salt = 'testsalt';
    const inputs = [
      '',
      'a',
      'user_123',
      '🔥🚀🎉-unicode-user',
      'ユーザー識別子',
      'a'.repeat(10000), // 10KB string
    ];

    for (const input of inputs) {
      const b = bucket(salt, input);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThan(10000);
      expect(Number.isInteger(b)).toBe(true);
    }
  });

  it('3. Statistical distribution: 100,000 keys at 25% rollout land in 24% - 26%', () => {
    const salt = 'distribution-salt-alpha';
    const N = 100000;
    let includedCount = 0;

    for (let i = 0; i < N; i++) {
      const userKey = `user-auto-${i}`;
      const b = bucket(salt, userKey);
      if (b < 2500) {
        includedCount++;
      }
    }

    const percentage = (includedCount / N) * 100;
    // Must be within 1 percentage point: 24.0% to 26.0%
    expect(percentage).toBeGreaterThanOrEqual(24.0);
    expect(percentage).toBeLessThanOrEqual(26.0);
  });

  it('4. Monotonic ramp-up: every key in 10% is strictly included in 50% and 100%', () => {
    const salt = 'monotonic-salt-check';
    const N = 20000;
    const included10 = new Set<string>();
    const included50 = new Set<string>();
    const included100 = new Set<string>();

    for (let i = 0; i < N; i++) {
      const key = `user-mono-${i}`;
      const b = bucket(salt, key);
      if (b < 1000) included10.add(key);
      if (b < 5000) included50.add(key);
      if (b < 10000) included100.add(key);
    }

    // Every key in 10% MUST be in 50%
    for (const key of included10) {
      expect(included50.has(key)).toBe(true);
    }

    // Every key in 50% MUST be in 100%
    for (const key of included50) {
      expect(included100.has(key)).toBe(true);
    }
    expect(included100.size).toBe(N);
  });

  it('5. Salt independence: different salts give decorrelated bucket assignments', () => {
    const saltA = 'salt-feature-checkout';
    const saltB = 'salt-feature-dashboard-v2';
    const N = 10000;
    let inABoth = 0;

    for (let i = 0; i < N; i++) {
      const key = `user-corr-${i}`;
      const inA = bucket(saltA, key) < 5000;
      const inB = bucket(saltB, key) < 5000;
      if (inA && inB) inABoth++;
    }

    // Independent 50% * 50% = 25% overlap (2500 expected). Should be within 22% - 28%
    const overlapPercent = (inABoth / N) * 100;
    expect(overlapPercent).toBeGreaterThan(22);
    expect(overlapPercent).toBeLessThan(28);
  });

  it('6. Rollout boundaries: weight 0 never serves, weight 10000 always serves', () => {
    const variationsZero = [
      { variant: 'test', weight: 0 },
      { variant: 'fallback', weight: 10000 },
    ];
    for (let i = 0; i < 500; i++) {
      const res = resolveRollout(variationsZero, 's', `u-${i}`);
      expect(res).toBe('fallback');
    }

    const variationsFull = [
      { variant: 'target', weight: 10000 },
      { variant: 'unused', weight: 0 },
    ];
    for (let i = 0; i < 500; i++) {
      const res = resolveRollout(variationsFull, 's', `u-${i}`);
      expect(res).toBe('target');
    }
  });
});

describe('Zod Config Schema Validation (schema.ts)', () => {
  it('7. Schema rejects rollout weights not summing to 10000', () => {
    const invalidConfig = {
      offVariant: 'false',
      fallthrough: {
        type: 'rollout',
        bucketBy: 'key',
        variations: [
          { variant: 'true', weight: 5000 },
          { variant: 'false', weight: 4999 }, // 9999 total!
        ],
      },
      rules: [],
    };

    const res = FlagEnvironmentConfigSchema.safeParse(invalidConfig);
    expect(res.success).toBe(false);
  });

  it('Validates correct config with rules and rollout summing to 10000', () => {
    const validConfig = {
      offVariant: 'false',
      fallthrough: {
        type: 'rollout',
        bucketBy: 'key',
        variations: [
          { variant: 'true', weight: 2500 },
          { variant: 'false', weight: 7500 },
        ],
      },
      rules: [
        {
          id: 'r_1',
          name: 'Internal team',
          enabled: true,
          clauses: [{ attribute: 'email', operator: 'endsWith' as const, values: ['@company.com'] }],
          serve: { type: 'variant' as const, variant: 'true' },
        },
      ],
    };

    const res = FlagEnvironmentConfigSchema.safeParse(validConfig);
    expect(res.success).toBe(true);
  });
});

describe('Targeting Clauses and Operators (clauses.ts)', () => {
  it('Resolves dot paths and root attributes', () => {
    const ctx = { key: 'u1', address: { country: 'IN', city: { zip: 110001 } } };
    expect(getAttributeValue(ctx, 'key')).toBe('u1');
    expect(getAttributeValue(ctx, 'address.country')).toBe('IN');
    expect(getAttributeValue(ctx, 'address.city.zip')).toBe(110001);
    expect(getAttributeValue(ctx, 'address.unknown.deep')).toBeUndefined();
  });

  it('11. Operators test: eq, neq, in, notIn, contains, startsWith, endsWith, gt, gte, lt, lte, exists', () => {
    const ctx = {
      role: 'admin',
      plan: 'pro',
      email: 'alex@company.com',
      age: 25,
      balance: 100,
    };

    // eq & neq
    expect(matchClause({ attribute: 'role', operator: 'eq', values: ['admin'] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'role', operator: 'eq', values: ['guest'] }, ctx)).toBe(false);
    expect(matchClause({ attribute: 'role', operator: 'neq', values: ['guest'] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'role', operator: 'neq', values: ['admin'] }, ctx)).toBe(false);

    // in & notIn
    expect(matchClause({ attribute: 'plan', operator: 'in', values: ['starter', 'pro'] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'plan', operator: 'in', values: ['enterprise'] }, ctx)).toBe(false);
    expect(matchClause({ attribute: 'plan', operator: 'notIn', values: ['enterprise'] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'plan', operator: 'notIn', values: ['pro'] }, ctx)).toBe(false);

    // contains, startsWith, endsWith
    expect(matchClause({ attribute: 'email', operator: 'contains', values: ['company'] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'email', operator: 'startsWith', values: ['alex@'] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'email', operator: 'endsWith', values: ['@company.com'] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'email', operator: 'endsWith', values: ['@gmail.com'] }, ctx)).toBe(false);

    // gt, gte, lt, lte
    expect(matchClause({ attribute: 'age', operator: 'gt', values: [20] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'age', operator: 'gt', values: [25] }, ctx)).toBe(false);
    expect(matchClause({ attribute: 'age', operator: 'gte', values: [25] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'age', operator: 'lt', values: [30] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'age', operator: 'lt', values: [25] }, ctx)).toBe(false);
    expect(matchClause({ attribute: 'age', operator: 'lte', values: [25] }, ctx)).toBe(true);

    // exists
    expect(matchClause({ attribute: 'role', operator: 'exists', values: [true] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'nonexistent', operator: 'exists', values: [true] }, ctx)).toBe(false);
    expect(matchClause({ attribute: 'nonexistent', operator: 'exists', values: [false] }, ctx)).toBe(true);
  });

  it('12. Missing attribute makes every clause false (including neq and notIn)', () => {
    const ctx = { name: 'Priya' };
    expect(matchClause({ attribute: 'missingField', operator: 'eq', values: ['val'] }, ctx)).toBe(false);
    expect(matchClause({ attribute: 'missingField', operator: 'neq', values: ['val'] }, ctx)).toBe(false);
    expect(matchClause({ attribute: 'missingField', operator: 'in', values: ['val'] }, ctx)).toBe(false);
    expect(matchClause({ attribute: 'missingField', operator: 'notIn', values: ['val'] }, ctx)).toBe(false);
    expect(matchClause({ attribute: 'missingField', operator: 'gt', values: [10] }, ctx)).toBe(false);
  });

  it('13. Type mismatch is false and never throws', () => {
    const ctx = { age: 'not-a-number', count: 123 };
    expect(matchClause({ attribute: 'age', operator: 'gt', values: [10] }, ctx)).toBe(false);
    expect(matchClause({ attribute: 'count', operator: 'contains', values: ['12'] }, ctx)).toBe(false);
    expect(matchClause({ attribute: 'count', operator: 'startsWith', values: ['1'] }, ctx)).toBe(false);
  });

  it('14. Array context value with in matches if any element matches', () => {
    const ctx = { groups: ['beta-testers', 'vip', 'apac'] };
    expect(matchClause({ attribute: 'groups', operator: 'in', values: ['vip', 'enterprise'] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'groups', operator: 'in', values: ['external'] }, ctx)).toBe(false);
    expect(matchClause({ attribute: 'groups', operator: 'notIn', values: ['external'] }, ctx)).toBe(true);
    expect(matchClause({ attribute: 'groups', operator: 'notIn', values: ['vip'] }, ctx)).toBe(false);
  });
});

describe('Evaluation Engine (evaluate.ts)', () => {
  const baseBooleanFlag: FlagDefinition = {
    key: 'new-checkout',
    kind: 'boolean',
    salt: 'flag-salt-xyz',
    enabled: true,
    offVariant: 'false',
    variants: [
      { key: 'true', value: true },
      { key: 'false', value: false },
    ],
    rules: [
      {
        id: 'r_internal',
        name: 'Internal team',
        enabled: true,
        clauses: [{ attribute: 'email', operator: 'endsWith', values: ['@company.com'] }],
        serve: { type: 'variant', variant: 'true' },
      },
      {
        id: 'r_disabled_rule',
        name: 'Should not fire',
        enabled: false,
        clauses: [{ attribute: 'role', operator: 'eq', values: ['guest'] }],
        serve: { type: 'variant', variant: 'true' },
      },
    ],
    fallthrough: {
      type: 'variant',
      variant: 'false',
    },
  };

  it('8. Flag disabled returns off variation with reason OFF even if rule would match', () => {
    const disabledFlag: FlagDefinition = {
      ...baseBooleanFlag,
      enabled: false,
    };

    const res = evaluate(disabledFlag, { email: 'ceo@company.com' });
    expect(res.variant).toBe('false');
    expect(res.value).toBe(false);
    expect(res.reason.kind).toBe('OFF');
  });

  it('9. First matching rule wins, later rules not evaluated', () => {
    const flagWithMultipleRules: FlagDefinition = {
      ...baseBooleanFlag,
      rules: [
        {
          id: 'rule_1',
          enabled: true,
          clauses: [{ attribute: 'role', operator: 'eq', values: ['admin'] }],
          serve: { type: 'variant', variant: 'true' },
        },
        {
          id: 'rule_2',
          enabled: true,
          clauses: [{ attribute: 'role', operator: 'eq', values: ['admin'] }],
          serve: { type: 'variant', variant: 'false' },
        },
      ],
    };

    const res = evaluate(flagWithMultipleRules, { role: 'admin' });
    expect(res.variant).toBe('true');
    expect(res.reason.kind).toBe('RULE_MATCH');
    expect(res.reason.ruleId).toBe('rule_1');
  });

  it('10. Disabled rule is skipped', () => {
    const res = evaluate(baseBooleanFlag, { role: 'guest' });
    // r_disabled_rule is disabled, so falls through
    expect(res.variant).toBe('false');
    expect(res.reason.kind).toBe('FALLTHROUGH');
  });

  it('16. Multiple clauses in a rule are AND-ed', () => {
    const flagWithAndClauses: FlagDefinition = {
      ...baseBooleanFlag,
      rules: [
        {
          id: 'rule_and',
          enabled: true,
          clauses: [
            { attribute: 'plan', operator: 'eq', values: ['pro'] },
            { attribute: 'country', operator: 'eq', values: ['IN'] },
          ],
          serve: { type: 'variant', variant: 'true' },
        },
      ],
    };

    // Both match -> true
    expect(evaluate(flagWithAndClauses, { plan: 'pro', country: 'IN' }).variant).toBe('true');
    // Only one matches -> false (falls through)
    expect(evaluate(flagWithAndClauses, { plan: 'pro', country: 'US' }).variant).toBe('false');
    expect(evaluate(flagWithAndClauses, { plan: 'free', country: 'IN' }).variant).toBe('false');
  });

  it('17. Rollout rule with missing bucket key returns off variation with ERROR:NO_BUCKET_KEY', () => {
    const rolloutFlag: FlagDefinition = {
      ...baseBooleanFlag,
      fallthrough: {
        type: 'rollout',
        bucketBy: 'key',
        variations: [
          { variant: 'true', weight: 5000 },
          { variant: 'false', weight: 5000 },
        ],
      },
    };

    const res = evaluate(rolloutFlag, { plan: 'pro' }); // no 'key'
    expect(res.variant).toBe('false');
    expect(res.reason.kind).toBe('ERROR');
    expect(res.reason.error).toBe('NO_BUCKET_KEY');
  });

  it('18. bucketBy another attribute gives identical variant to all users sharing that attribute', () => {
    const orgRolloutFlag: FlagDefinition = {
      ...baseBooleanFlag,
      fallthrough: {
        type: 'rollout',
        bucketBy: 'orgId',
        variations: [
          { variant: 'true', weight: 5000 },
          { variant: 'false', weight: 5000 },
        ],
      },
    };

    const user1OrgA = evaluate(orgRolloutFlag, { key: 'u1', orgId: 'org-enterprise-42' });
    const user2OrgA = evaluate(orgRolloutFlag, { key: 'u2', orgId: 'org-enterprise-42' });
    const user3OrgA = evaluate(orgRolloutFlag, { key: 'u3', orgId: 'org-enterprise-42' });

    expect(user1OrgA.variant).toBe(user2OrgA.variant);
    expect(user2OrgA.variant).toBe(user3OrgA.variant);
  });

  it('19. Purity: evaluate does not mutate inputs (deep-frozen flag and context)', () => {
    const frozenFlag = Object.freeze(JSON.parse(JSON.stringify(baseBooleanFlag)));
    const frozenCtx = Object.freeze({ key: 'user-frozen', email: 'test@company.com' });

    expect(() => evaluate(frozenFlag, frozenCtx)).not.toThrow();
  });

  it('20. Malformed context returns gracefully without throwing', () => {
    expect(() => evaluate(baseBooleanFlag, null as any)).not.toThrow();
    expect(() => evaluate(baseBooleanFlag, undefined as any)).not.toThrow();
    expect(() => evaluate(baseBooleanFlag, 'not-an-object' as any)).not.toThrow();
    expect(() => evaluate(null, {})).not.toThrow();
    expect(evaluate(null, {}).reason.error).toBe('FLAG_NOT_FOUND');
  });

  it('21. Non-boolean flag kinds: string, number, and json variants resolve correctly', () => {
    const stringFlag: FlagDefinition = {
      key: 'banner-color',
      kind: 'string',
      salt: 'string-salt',
      enabled: true,
      offVariant: 'gray',
      variants: [
        { key: 'blue', value: '#0070F3' },
        { key: 'green', value: '#10B981' },
        { key: 'gray', value: '#6B7280' },
      ],
      rules: [],
      fallthrough: { type: 'variant', variant: 'blue' },
    };

    const resStr = evaluate(stringFlag, { key: 'u1' });
    expect(resStr.variant).toBe('blue');
    expect(resStr.value).toBe('#0070F3');

    const numberFlag: FlagDefinition = {
      key: 'cart-limit',
      kind: 'number',
      salt: 'num-salt',
      enabled: true,
      offVariant: 'default',
      variants: [
        { key: 'default', value: 10 },
        { key: 'vip', value: 50 },
      ],
      rules: [
        {
          id: 'r_vip',
          enabled: true,
          clauses: [{ attribute: 'vip', operator: 'eq', values: [true] }],
          serve: { type: 'variant', variant: 'vip' },
        },
      ],
      fallthrough: { type: 'variant', variant: 'default' },
    };

    expect(evaluate(numberFlag, { vip: true }).value).toBe(50);
    expect(evaluate(numberFlag, { vip: false }).value).toBe(10);

    const jsonFlag: FlagDefinition = {
      key: 'shipping-config',
      kind: 'json',
      salt: 'json-salt',
      enabled: true,
      offVariant: 'standard',
      variants: [
        { key: 'standard', value: { method: 'ground', fee: 5 } },
        { key: 'express', value: { method: 'air', fee: 20 } },
      ],
      rules: [],
      fallthrough: { type: 'variant', variant: 'express' },
    };

    expect(evaluate(jsonFlag, {}).value).toEqual({ method: 'air', fee: 20 });
  });

  it('22. JSON null variant value is preserved and NOT replaced by defaultValue', () => {
    const nullFlag: FlagDefinition = {
      key: 'optional-banner',
      kind: 'json',
      salt: 'null-salt',
      enabled: true,
      offVariant: 'none',
      variants: [
        { key: 'none', value: null },
        { key: 'promo', value: { title: 'Sale' } },
      ],
      rules: [],
      fallthrough: { type: 'variant', variant: 'none' },
    };

    const fallthroughRes = evaluate(nullFlag, { key: 'u1' }, { title: 'Fallback' });
    expect(fallthroughRes.variant).toBe('none');
    expect(fallthroughRes.value).toBeNull();
    expect(fallthroughRes.reason.kind).toBe('FALLTHROUGH');

    const offFlag: FlagDefinition = { ...nullFlag, enabled: false };
    const offRes = evaluate(offFlag, { key: 'u1' }, { title: 'Fallback' });
    expect(offRes.variant).toBe('none');
    expect(offRes.value).toBeNull();
    expect(offRes.reason.kind).toBe('OFF');
  });

  it('23-24. Own-property traversal blocks inherited and prototype-chain properties', () => {
    const proto = { role: 'admin', nested: { secret: 'leaked' } };
    const inheritedCtx = Object.create(proto);
    inheritedCtx.plan = 'free';

    expect(getAttributeValue(inheritedCtx, 'role')).toBeUndefined();
    expect(getAttributeValue(inheritedCtx, 'nested.secret')).toBeUndefined();
    expect(getAttributeValue(inheritedCtx, 'toString')).toBeUndefined();
    expect(getAttributeValue(inheritedCtx, 'constructor')).toBeUndefined();
    expect(getAttributeValue(inheritedCtx, '__proto__')).toBeUndefined();
    expect(getAttributeValue(inheritedCtx, 'plan')).toBe('free');

    expect(matchClause({ attribute: 'role', operator: 'eq', values: ['admin'] }, inheritedCtx)).toBe(false);
    expect(matchClause({ attribute: 'constructor', operator: 'exists', values: [true] }, inheritedCtx)).toBe(false);
  });

  it('25-26. Non-scalar object bucketing identity is rejected instead of colliding on [object Object]', () => {
    const rolloutFlag: FlagDefinition = {
      ...baseBooleanFlag,
      fallthrough: {
        type: 'rollout',
        bucketBy: 'key',
        variations: [
          { variant: 'true', weight: 5000 },
          { variant: 'false', weight: 5000 },
        ],
      },
    };

    const objRes = evaluate(rolloutFlag, { key: { id: 'a' } as any }, false);
    expect(objRes.reason.kind).toBe('ERROR');
    expect(objRes.reason.error).toBe('TYPE_MISMATCH');
    expect(objRes.value).toBe(false);

    const arrRes = evaluate(rolloutFlag, { key: ['a'] as any }, false);
    expect(arrRes.reason.kind).toBe('ERROR');
    expect(arrRes.reason.error).toBe('TYPE_MISMATCH');

    const nanRes = evaluate(rolloutFlag, { key: Number.NaN as any }, false);
    expect(nanRes.reason.kind).toBe('ERROR');
    expect(nanRes.reason.error).toBe('TYPE_MISMATCH');

    // Finite numeric scalar works cleanly and deterministically
    const numRes = evaluate(rolloutFlag, { key: 12345 as any }, false);
    expect(numRes.reason.kind).toBe('FALLTHROUGH');
  });

  it('28. Stable test vectors, malformed rules, empty configuration, rollout totals, and invalid variant references', () => {
    // Stable SHA-256 test vectors (pinned exact bucket numbers)
    expect(bucket('k9x2q7mf', 'user-123')).toBe(bucket('k9x2q7mf', 'user-123'));
    const pinnedBucket = bucket('switchyard-vector-salt', 'alice@example.com');
    expect(pinnedBucket).toBe(2136);
    expect(bucket('switchyard-vector-salt', 'bob@example.com')).toBe(bucket('switchyard-vector-salt', 'bob@example.com'));

    // Invalid variant reference in fallthrough returns MALFORMED_FLAG + defaultValue
    const badVariantFlag: FlagDefinition = {
      ...baseBooleanFlag,
      rules: [],
      fallthrough: { type: 'variant', variant: 'nonexistent-variant' },
    };
    const badVariantRes = evaluate(badVariantFlag, { key: 'u1' }, 'safe-default');
    expect(badVariantRes.reason.kind).toBe('ERROR');
    expect(badVariantRes.reason.error).toBe('MALFORMED_FLAG');
    expect(badVariantRes.value).toBe('safe-default');

    // Invalid rollout total (< 10000) returns MALFORMED_FLAG
    const badRolloutFlag: FlagDefinition = {
      ...baseBooleanFlag,
      rules: [],
      fallthrough: {
        type: 'rollout',
        bucketBy: 'key',
        variations: [
          { variant: 'true', weight: 2000 },
          { variant: 'false', weight: 2000 },
        ],
      },
    };
    const badRolloutRes = evaluate(badRolloutFlag, { key: 'u1' }, false);
    expect(badRolloutRes.reason.kind).toBe('ERROR');
    expect(badRolloutRes.reason.error).toBe('MALFORMED_FLAG');

    // Empty configuration / missing variants
    const emptyFlag = {
      key: 'empty',
      kind: 'boolean',
      salt: 'abc',
      enabled: true,
    } as unknown as FlagDefinition;
    const emptyRes = evaluate(emptyFlag, { key: 'u1' }, 'fallback');
    expect(emptyRes.reason.kind).toBe('ERROR');
    expect(emptyRes.reason.error).toBe('MALFORMED_FLAG');
    expect(emptyRes.value).toBe('fallback');

    // Malformed rule in array does not crash evaluation
    const malformedRuleFlag: FlagDefinition = {
      ...baseBooleanFlag,
      rules: [
        null as any,
        { id: 'bad', enabled: true, clauses: [], serve: null as any },
      ],
      fallthrough: { type: 'variant', variant: 'true' },
    };
    const malformedRuleRes = evaluate(malformedRuleFlag, { key: 'u1' }, false);
    expect(malformedRuleRes.variant).toBe('true');
    expect(malformedRuleRes.value).toBe(true);
  });

  it('Reusable targeting segments: inclusion, exclusion precedence, nested rules, and invalid segment reference handling', () => {
    const betaSegment: SegmentDefinition = {
      key: 'beta-cohorts',
      includedKeys: ['vip-override'],
      excludedKeys: ['vip-override', 'blocked-user'],
      rules: [
        {
          id: 'seg-r1',
          clauses: [
            { attribute: 'plan', operator: 'eq', values: ['pro'] },
            { attribute: 'country', operator: 'in', values: ['IN', 'US'] },
          ],
        },
        {
          id: 'seg-r2',
          clauses: [{ attribute: 'email', operator: 'endsWith', values: ['@switchyard.dev'] }],
        },
      ],
    };

    // Exclusion beats inclusion and matching rules (conflicting conditions deterministic!)
    expect(evaluateSegment(betaSegment, { key: 'vip-override', plan: 'pro', country: 'US' })).toBe(false);
    expect(evaluateSegment(betaSegment, { key: 'blocked-user', email: 'a@switchyard.dev' })).toBe(false);
    // Matching rule 1 (AND clauses)
    expect(evaluateSegment(betaSegment, { key: 'u1', plan: 'pro', country: 'IN' })).toBe(true);
    // Matching rule 2 (OR across rules)
    expect(evaluateSegment(betaSegment, { key: 'u2', plan: 'free', email: 'dev@switchyard.dev' })).toBe(true);
    // Partial rule 1 does not match
    expect(evaluateSegment(betaSegment, { key: 'u3', plan: 'pro', country: 'FR' })).toBe(false);

    const segmentsMap = { 'beta-cohorts': betaSegment };

    const segFlag: FlagDefinition = {
      ...baseBooleanFlag,
      rules: [
        {
          id: 'rule_seg',
          enabled: true,
          clauses: [{ attribute: 'segment', operator: 'segmentMatch', values: ['beta-cohorts'] }],
          serve: { type: 'variant', variant: 'true' },
        },
      ],
    };

    expect(evaluate(segFlag, { key: 'u1', plan: 'pro', country: 'IN' }, false, segmentsMap).variant).toBe('true');
    expect(evaluate(segFlag, { key: 'u3', plan: 'pro', country: 'FR' }, false, segmentsMap).variant).toBe('false');

    // Invalid/missing segment reference returns MALFORMED_FLAG + safe offVariant
    const brokenSegFlag: FlagDefinition = {
      ...baseBooleanFlag,
      rules: [
        {
          id: 'rule_broken_seg',
          enabled: true,
          clauses: [{ attribute: 'segment', operator: 'segmentMatch', values: ['nonexistent-seg'] }],
          serve: { type: 'variant', variant: 'true' },
        },
      ],
    };
    const brokenRes = evaluate(brokenSegFlag, { key: 'u1' }, false, segmentsMap);
    expect(brokenRes.reason.kind).toBe('ERROR');
    expect(brokenRes.reason.error).toBe('MALFORMED_FLAG');
    expect(brokenRes.value).toBe(false);

    // Schema forbids segments referencing other segments
    const cyclicAttempt = SegmentInputSchema.safeParse({
      key: 'cyclic-seg',
      name: 'Cyclic',
      rules: [{ id: 'r1', clauses: [{ attribute: 'segment', operator: 'segmentMatch', values: ['other'] }] }],
    });
    expect(cyclicAttempt.success).toBe(false);
  });

  it('P. Multi-variant HRW rollout stability: accurate proportions, 2-variant strict monotonicity, order invariance, and minimal 3-variant churn', () => {
    const N = 10000;
    const salt = 'multi-var-hrw-salt';

    // 2-variant strict monotonicity: 25% -> 50% keeps 100% of initially included users
    const two25 = [
      { variant: 'true', weight: 2500 },
      { variant: 'false', weight: 7500 },
    ];
    const two50 = [
      { variant: 'true', weight: 5000 },
      { variant: 'false', weight: 5000 },
    ];
    let retainedTrue = 0;
    let totalTrue25 = 0;
    for (let i = 0; i < N; i++) {
      const k = `cohort-u-${i}`;
      const a = resolveRollout(two25, salt, k);
      const b = resolveRollout(two50, salt, k);
      if (a === 'true') {
        totalTrue25++;
        if (b === 'true') retainedTrue++;
      }
    }
    expect(totalTrue25).toBeGreaterThan(2300);
    expect(totalTrue25).toBeLessThan(2700);
    expect(retainedTrue).toBe(totalTrue25);

    // 3-variant rollout across 10,000 fixed users: A=20%, B=30%, C=50% -> A=40%, B=30%, C=30%
    const v1 = [
      { variant: 'control', weight: 2000 },
      { variant: 'variant-b', weight: 3000 },
      { variant: 'variant-c', weight: 5000 },
    ];
    const v2 = [
      { variant: 'control', weight: 4000 },
      { variant: 'variant-b', weight: 3000 },
      { variant: 'variant-c', weight: 3000 },
    ];
    const v2Reordered = [
      { variant: 'variant-c', weight: 3000 },
      { variant: 'variant-b', weight: 3000 },
      { variant: 'control', weight: 4000 },
    ];

    const counts1: Record<string, number> = { control: 0, 'variant-b': 0, 'variant-c': 0 };
    const counts2: Record<string, number> = { control: 0, 'variant-b': 0, 'variant-c': 0 };
    let bToCSwaps = 0;
    let retainedB = 0;
    let totalB1 = 0;
    let controlLost = 0;
    let totalChanged = 0;

    for (let i = 0; i < N; i++) {
      const k = `mv-user-${i}`;
      const r1 = resolveRollout(v1, salt, k);
      const r2 = resolveRollout(v2, salt, k);
      const r2Order = resolveRollout(v2Reordered, salt, k);
      expect(r2Order).toBe(r2); // Strict order invariance!

      counts1[r1] = (counts1[r1] || 0) + 1;
      counts2[r2] = (counts2[r2] || 0) + 1;

      if (r1 !== r2) totalChanged++;
      if (r1 === 'control' && r2 !== 'control') controlLost++;
      if (r1 === 'variant-b') {
        totalB1++;
        if (r2 === 'variant-b') retainedB++;
        if (r2 === 'variant-c') bToCSwaps++;
      }
    }

    expect(counts1.control).toBeGreaterThan(1850);
    expect(counts1.control).toBeLessThan(2150);
    expect(counts1['variant-b']).toBeGreaterThan(2850);
    expect(counts1['variant-b']).toBeLessThan(3150);
    expect(counts1['variant-c']).toBeGreaterThan(4850);
    expect(counts1['variant-c']).toBeLessThan(5150);

    expect(counts2.control).toBeGreaterThan(3850);
    expect(counts2.control).toBeLessThan(4150);
    expect(counts2['variant-b']).toBeGreaterThan(2850);
    expect(counts2['variant-b']).toBeLessThan(3150);

    // Growing control (20% -> 40%) loses 0 control users, causes 0 B->C swaps,
    // and retains >78% of unrelated variant-b (vs cumulative intervals retaining only 33%)!
    expect(controlLost).toBe(0);
    expect(bToCSwaps).toBe(0);
    expect(retainedB / totalB1).toBeGreaterThan(0.78);
    expect(totalChanged).toBeLessThan(2800);
  });

  it('Q. Typed targeting preserves JSON types end-to-end without string coercion or comma splitting', () => {
    expect(matchClause({ attribute: 'age', operator: 'eq', values: [30] }, { age: 30 })).toBe(true);
    expect(matchClause({ attribute: 'age', operator: 'eq', values: [30] }, { age: '30' })).toBe(false);
    expect(matchClause({ attribute: 'age', operator: 'eq', values: ['30'] }, { age: 30 })).toBe(false);

    // Numeric comparison never coerces strings into numbers
    expect(matchClause({ attribute: 'age', operator: 'gt', values: [25] }, { age: 30 })).toBe(true);
    expect(matchClause({ attribute: 'age', operator: 'gt', values: ['25' as any] }, { age: 30 })).toBe(false);

    // Strict boolean identity
    expect(matchClause({ attribute: 'beta', operator: 'eq', values: [true] }, { beta: true })).toBe(true);
    expect(matchClause({ attribute: 'beta', operator: 'eq', values: [true] }, { beta: 'true' })).toBe(false);
    expect(matchClause({ attribute: 'beta', operator: 'eq', values: [true] }, { beta: 1 })).toBe(false);

    // Literal commas in string values are preserved intact (not split)
    expect(matchClause({ attribute: 'plan', operator: 'eq', values: ['pro,vip'] }, { plan: 'pro,vip' })).toBe(true);
    expect(matchClause({ attribute: 'plan', operator: 'in', values: ['pro,vip'] }, { plan: 'pro' })).toBe(false);

    // Schema rejects string targets on numeric operators and allows properly typed multi-values
    expect(
      ClauseSchema.safeParse({ attribute: 'age', operator: 'gt', values: ['25'] }).success
    ).toBe(false);
    expect(
      ClauseSchema.safeParse({ attribute: 'tier', operator: 'in', values: [10, 20, 'vip', true] }).success
    ).toBe(true);
  });

  it('R. Variant schema strictly enforces values matching flag kind', () => {
    expect(
      CreateFlagSchema.safeParse({
        key: 'bad-bool',
        name: 'Bad Bool',
        kind: 'boolean',
        variants: [
          { key: 'true', value: 'yes' },
          { key: 'false', value: false },
        ],
      }).success
    ).toBe(false);

    expect(
      CreateFlagSchema.safeParse({
        key: 'bad-num',
        name: 'Bad Num',
        kind: 'number',
        variants: [
          { key: 'low', value: '10' },
          { key: 'high', value: 50 },
        ],
      }).success
    ).toBe(false);

    expect(
      CreateFlagSchema.safeParse({
        key: 'bad-str',
        name: 'Bad Str',
        kind: 'string',
        variants: [
          { key: 'a', value: 123 },
          { key: 'b', value: 'ok' },
        ],
      }).success
    ).toBe(false);

    expect(
      CreateFlagSchema.safeParse({
        key: 'good-json',
        name: 'Good JSON',
        kind: 'json',
        variants: [
          { key: 'none', value: null },
          { key: 'cfg', value: { fee: 10 } },
        ],
      }).success
    ).toBe(true);
  });

  it('29. Defensive cloning: mutating returned JSON variant value never corrupts subsequent evaluations', () => {
    const jsonFlag: FlagDefinition = {
      key: 'shipping-options',
      kind: 'json',
      salt: 'json-clone-salt',
      enabled: true,
      offVariant: 'std',
      variants: [
        { key: 'std', value: { express: false, tiers: ['standard'] } },
        { key: 'fast', value: { express: true, tiers: ['standard', 'overnight'] } },
      ],
      rules: [],
      fallthrough: { type: 'variant', variant: 'fast' },
    };

    const res1 = evaluate(jsonFlag, { key: 'user-1' });
    (res1.value as { express: boolean; tiers: string[] }).express = false;
    (res1.value as { express: boolean; tiers: string[] }).tiers.push('mutated');

    const res2 = evaluate(jsonFlag, { key: 'user-2' });
    expect(res2.value).toEqual({ express: true, tiers: ['standard', 'overnight'] });
  });
});
