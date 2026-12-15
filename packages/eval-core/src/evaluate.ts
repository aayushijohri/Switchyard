import { uniformVariantScore } from './bucket.js';
import { getAttributeValue, matchClause } from './clauses.js';
import {
  Clause,
  EvaluationContext,
  EvaluationReason,
  EvaluationReasonKind,
  EvaluationResult,
  FlagDefinition,
  RolloutVariation,
  SegmentDefinition,
  ServeAction,
} from './types.js';

export type VariantLookup = { found: true; value: unknown } | { found: false };

/**
 * Looks up a variant explicitly so valid JSON null values can be distinguished from missing variants.
 */
function cloneVariantValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  return structuredClone(value);
}

export function lookupVariant(variants: FlagDefinition['variants'], variantKey: string): VariantLookup {
  if (!variantKey) {
    return { found: false };
  }
  if (Array.isArray(variants)) {
    const found = variants.find((v) => v && typeof v === 'object' && v.key === variantKey);
    return found && found.value !== undefined
      ? { found: true, value: cloneVariantValue(found.value) }
      : { found: false };
  }
  if (variants && typeof variants === 'object') {
    if (Object.prototype.hasOwnProperty.call(variants, variantKey)) {
      const value = (variants as Record<string, unknown>)[variantKey];
      if (value !== undefined) {
        return { found: true, value: cloneVariantValue(value) };
      }
    }
  }
  return { found: false };
}

/**
 * Extracts variant value from flag definition variants map or array.
 */
export function getVariantValue(variants: FlagDefinition['variants'], variantKey: string): unknown {
  const res = lookupVariant(variants, variantKey);
  return res.found ? res.value : undefined;
}

/**
 * Resolves a canonical scalar bucketing identity.
 * Accepts non-empty strings or finite numbers. Rejects objects, arrays, booleans,
 * functions, symbols, null, undefined, NaN, and Infinity to prevent `[object Object]` collisions.
 */
export function normalizeBucketIdentity(
  raw: unknown
): { ok: true; value: string } | { ok: false; error: 'NO_BUCKET_KEY' | 'TYPE_MISMATCH' } {
  if (raw === undefined || raw === null) {
    return { ok: false, error: 'NO_BUCKET_KEY' };
  }
  if (typeof raw === 'string') {
    if (raw.trim() === '') {
      return { ok: false, error: 'NO_BUCKET_KEY' };
    }
    return { ok: true, value: raw };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { ok: false, error: 'TYPE_MISMATCH' };
    }
    return { ok: true, value: String(raw) };
  }
  return { ok: false, error: 'TYPE_MISMATCH' };
}

/**
 * Evaluates whether an EvaluationContext belongs to a reusable Targeting Segment.
 * Precedence:
 * 1. excludedKeys always evaluates to false (overrides includedKeys and rules)
 * 2. includedKeys evaluates to true
 * 3. Any rule whose clauses all match evaluates to true (AND within rule, OR across rules)
 */
export function evaluateSegment(segment: SegmentDefinition, context: EvaluationContext): boolean {
  if (!segment || typeof segment !== 'object') {
    return false;
  }

  const rawKey = getAttributeValue(context, 'key');
  const identity = normalizeBucketIdentity(rawKey);
  const keyStr = identity.ok ? identity.value : null;

  if (keyStr !== null && Array.isArray(segment.excludedKeys) && segment.excludedKeys.includes(keyStr)) {
    return false;
  }

  if (keyStr !== null && Array.isArray(segment.includedKeys) && segment.includedKeys.includes(keyStr)) {
    return true;
  }

  const rules = Array.isArray(segment.rules) ? segment.rules : [];
  for (const rule of rules) {
    if (!rule || !Array.isArray(rule.clauses) || rule.clauses.length === 0) {
      continue;
    }
    // Segments only evaluate direct attribute clauses (nested segment references are disallowed)
    const allMatch = rule.clauses.every(
      (clause) =>
        clause &&
        clause.operator !== 'segmentMatch' &&
        clause.operator !== 'segmentNotMatch' &&
        matchClause(clause, context)
    );
    if (allMatch) {
      return true;
    }
  }

  return false;
}

/**
 * Resolves a multi-variant rollout deterministically using Weighted Rendezvous (HRW) Hashing.
 * For each positive-weight variant v, computes exponential-race score:
 *   score(v) = -ln(uniformVariantScore(salt, bucketKey, v.variant)) / v.weight
 * and picks the variant with minimum score.
 *
 * Properties:
 * 1. Exact target distribution proportional to variant weights (w_v / 10000).
 * 2. Strict 2-variant monotonicity (raising weight keeps 100% of previously included keys).
 * 3. Order-independent and minimal multi-variant churn: increasing one variant never triggers
 *    cascading cumulative-interval shifts displacing unrelated variants.
 */
export function resolveRollout(
  variations: RolloutVariation[],
  salt: string,
  bucketKey: string
): string {
  const positive = variations.filter((v) => v.weight > 0);
  if (positive.length === 0) {
    const last = variations[variations.length - 1];
    return last ? last.variant : '';
  }
  if (positive.length === 1) {
    return positive[0]!.variant;
  }

  let bestVariant = positive[0]!.variant;
  let bestScore = Infinity;

  for (const variation of positive) {
    const u = uniformVariantScore(salt, bucketKey, variation.variant);
    const score = -Math.log(u) / variation.weight;
    if (score < bestScore || (score === bestScore && variation.variant < bestVariant)) {
      bestScore = score;
      bestVariant = variation.variant;
    }
  }

  return bestVariant;
}

function resolveVariantOutput(
  flag: FlagDefinition,
  variantKey: string,
  defaultValue: unknown,
  kind: EvaluationReasonKind,
  ruleId?: string
): EvaluationResult {
  const lookedUp = lookupVariant(flag.variants, variantKey);
  if (!lookedUp.found) {
    const reason: EvaluationReason = {
      kind: 'ERROR',
      error: 'MALFORMED_FLAG',
      ...(ruleId ? { ruleId } : {}),
    };
    return {
      variant: '',
      value: defaultValue,
      reason,
    };
  }

  return {
    variant: variantKey,
    value: lookedUp.value,
    reason: ruleId ? { kind, ruleId } : { kind },
  };
}

function resolveOffOutput(
  flag: FlagDefinition,
  defaultValue: unknown,
  error: EvaluationReason['error'],
  ruleId?: string
): EvaluationResult {
  const lookedUp = lookupVariant(flag.variants, flag.offVariant);
  return {
    variant: lookedUp.found ? flag.offVariant : '',
    value: lookedUp.found ? lookedUp.value : defaultValue,
    reason: {
      kind: 'ERROR',
      error,
      ...(ruleId ? { ruleId } : {}),
    },
  };
}

function resolveServeAction(
  action: ServeAction | undefined | null,
  flag: FlagDefinition,
  context: EvaluationContext
): { variant: string; error?: 'NO_BUCKET_KEY' | 'TYPE_MISMATCH' | 'MALFORMED_FLAG' } {
  if (!action || typeof action !== 'object') {
    return { variant: flag.offVariant, error: 'MALFORMED_FLAG' };
  }

  if (action.type === 'variant') {
    if (typeof action.variant !== 'string' || action.variant.length === 0) {
      return { variant: flag.offVariant, error: 'MALFORMED_FLAG' };
    }
    return { variant: action.variant };
  }

  if (action.type !== 'rollout' || !Array.isArray(action.variations) || action.variations.length === 0) {
    return { variant: flag.offVariant, error: 'MALFORMED_FLAG' };
  }

  let totalWeight = 0;
  for (const v of action.variations) {
    if (!v || typeof v.variant !== 'string' || !Number.isInteger(v.weight) || v.weight < 0 || v.weight > 10000) {
      return { variant: flag.offVariant, error: 'MALFORMED_FLAG' };
    }
    totalWeight += v.weight;
  }
  if (totalWeight !== 10000) {
    return { variant: flag.offVariant, error: 'MALFORMED_FLAG' };
  }

  const bucketAttribute = action.bucketBy || 'key';
  const bucketVal = getAttributeValue(context, bucketAttribute);
  const identity = normalizeBucketIdentity(bucketVal);

  if (!identity.ok) {
    return { variant: flag.offVariant, error: identity.error };
  }

  const selectedVariant = resolveRollout(action.variations, flag.salt, identity.value);
  return { variant: selectedVariant };
}

function matchClauseWithSegments(
  clause: Clause,
  context: EvaluationContext,
  segments?: Record<string, SegmentDefinition>
): { matched: boolean; error?: 'MALFORMED_FLAG' } {
  if (!clause || typeof clause !== 'object') {
    return { matched: false };
  }

  if (clause.operator === 'segmentMatch' || clause.operator === 'segmentNotMatch') {
    const segKeys = Array.isArray(clause.values) ? clause.values : [];
    if (segKeys.length === 0) {
      return { matched: false, error: 'MALFORMED_FLAG' };
    }
    for (const rawKey of segKeys) {
      if (typeof rawKey !== 'string' || !segments || !Object.prototype.hasOwnProperty.call(segments, rawKey)) {
        return { matched: false, error: 'MALFORMED_FLAG' };
      }
    }
    const anySegmentMatched = segKeys.some((segKey) =>
      evaluateSegment(segments![segKey as string]!, context)
    );
    return {
      matched: clause.operator === 'segmentMatch' ? anySegmentMatched : !anySegmentMatched,
    };
  }

  return { matched: matchClause(clause, context) };
}

/**
 * Pure evaluation function for feature flags.
 * Free of I/O, network, clock or state mutation.
 */
export function evaluate(
  flag: FlagDefinition | null | undefined,
  context: EvaluationContext = {},
  defaultValue: unknown = false,
  segments?: Record<string, SegmentDefinition>
): EvaluationResult {
  if (!flag || typeof flag !== 'object' || !flag.key || !flag.salt) {
    return {
      variant: '',
      value: defaultValue,
      reason: { kind: 'ERROR', error: 'FLAG_NOT_FOUND' },
    };
  }

  if (!flag.variants || !flag.offVariant) {
    return {
      variant: '',
      value: defaultValue,
      reason: { kind: 'ERROR', error: 'MALFORMED_FLAG' },
    };
  }

  const ctx: EvaluationContext =
    typeof context === 'object' && context !== null && !Array.isArray(context) ? context : {};

  if (!flag.enabled) {
    return resolveVariantOutput(flag, flag.offVariant, defaultValue, 'OFF');
  }

  const rules = Array.isArray(flag.rules) ? flag.rules : [];
  for (const rule of rules) {
    if (!rule || typeof rule !== 'object' || !rule.enabled) {
      continue;
    }

    if (!Array.isArray(rule.clauses) || rule.clauses.length === 0) {
      continue;
    }

    let ruleMatches = true;
    for (const clause of rule.clauses) {
      const outcome = matchClauseWithSegments(clause, ctx, segments);
      if (outcome.error) {
        return resolveOffOutput(flag, defaultValue, outcome.error, rule.id);
      }
      if (!outcome.matched) {
        ruleMatches = false;
        break;
      }
    }

    if (ruleMatches) {
      const resolved = resolveServeAction(rule.serve, flag, ctx);
      if (resolved.error) {
        return resolveOffOutput(flag, defaultValue, resolved.error, rule.id);
      }

      return resolveVariantOutput(flag, resolved.variant, defaultValue, 'RULE_MATCH', rule.id);
    }
  }

  if (flag.fallthrough) {
    const resolved = resolveServeAction(flag.fallthrough, flag, ctx);
    if (resolved.error) {
      return resolveOffOutput(flag, defaultValue, resolved.error);
    }

    return resolveVariantOutput(flag, resolved.variant, defaultValue, 'FALLTHROUGH');
  }

  return resolveVariantOutput(flag, flag.offVariant, defaultValue, 'FALLTHROUGH');
}
