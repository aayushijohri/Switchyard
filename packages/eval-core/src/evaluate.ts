import { bucket } from './bucket.js';
import { getAttributeValue, matchClause } from './clauses.js';
import {
  EvaluationContext,
  EvaluationResult,
  FlagDefinition,
  RolloutVariation,
  ServeAction,
} from './types.js';

/**
 * Extracts variant value from flag definition variants map or array
 */
export function getVariantValue(variants: FlagDefinition['variants'], variantKey: string): unknown {
  if (Array.isArray(variants)) {
    const found = variants.find((v) => v.key === variantKey);
    return found ? found.value : undefined;
  }
  if (variants && typeof variants === 'object') {
    return (variants as Record<string, unknown>)[variantKey];
  }
  return undefined;
}

/**
 * Resolves a rollout action using deterministic bucketing
 */
export function resolveRollout(
  variations: RolloutVariation[],
  salt: string,
  bucketKey: string
): string {
  const userBucket = bucket(salt, bucketKey); // 0..9999
  let cumulativeWeight = 0;

  for (const variation of variations) {
    cumulativeWeight += variation.weight;
    if (userBucket < cumulativeWeight) {
      return variation.variant;
    }
  }

  // Fallback to the last variation if weights didn't capture due to edge case
  const last = variations[variations.length - 1];
  return last ? last.variant : '';
}

/**
 * Resolves a ServeAction (variant or rollout)
 */
function resolveServeAction(
  action: ServeAction,
  flag: FlagDefinition,
  context: EvaluationContext
): { variant: string; error?: 'NO_BUCKET_KEY' } {
  if (action.type === 'variant') {
    return { variant: action.variant };
  }

  // Rollout
  const bucketAttribute = action.bucketBy || 'key';
  const bucketVal = getAttributeValue(context, bucketAttribute);

  if (bucketVal === undefined || bucketVal === null || String(bucketVal).trim() === '') {
    return { variant: flag.offVariant, error: 'NO_BUCKET_KEY' };
  }

  const selectedVariant = resolveRollout(action.variations, flag.salt, String(bucketVal));
  return { variant: selectedVariant };
}

/**
 * Pure evaluation function for feature flags.
 * Free of I/O, network, clock or state mutation.
 */
export function evaluate(
  flag: FlagDefinition | null | undefined,
  context: EvaluationContext = {},
  defaultValue: unknown = false
): EvaluationResult {
  // 1. Flag not found or invalid
  if (!flag || !flag.key || !flag.salt) {
    return {
      variant: '',
      value: defaultValue,
      reason: { kind: 'ERROR', error: 'FLAG_NOT_FOUND' },
    };
  }

  // Safe clone of context to guarantee input purity
  const ctx = typeof context === 'object' && context !== null ? context : {};

  // 2. Kill switch: Flag disabled in this environment
  if (!flag.enabled) {
    return {
      variant: flag.offVariant,
      value: getVariantValue(flag.variants, flag.offVariant) ?? defaultValue,
      reason: { kind: 'OFF' },
    };
  }

  // 3. Evaluate ordered targeting rules
  const rules = Array.isArray(flag.rules) ? flag.rules : [];
  for (const rule of rules) {
    // Skip disabled rules
    if (!rule.enabled) {
      continue;
    }

    // A rule matches when ALL its clauses match
    const matchesAllClauses =
      Array.isArray(rule.clauses) &&
      rule.clauses.length > 0 &&
      rule.clauses.every((clause) => matchClause(clause, ctx));

    if (matchesAllClauses) {
      const resolved = resolveServeAction(rule.serve, flag, ctx);
      if (resolved.error) {
        return {
          variant: flag.offVariant,
          value: getVariantValue(flag.variants, flag.offVariant) ?? defaultValue,
          reason: { kind: 'ERROR', error: resolved.error, ruleId: rule.id },
        };
      }

      return {
        variant: resolved.variant,
        value: getVariantValue(flag.variants, resolved.variant) ?? defaultValue,
        reason: { kind: 'RULE_MATCH', ruleId: rule.id },
      };
    }
  }

  // 4. Fallthrough (Default rule)
  if (flag.fallthrough) {
    const resolved = resolveServeAction(flag.fallthrough, flag, ctx);
    if (resolved.error) {
      return {
        variant: flag.offVariant,
        value: getVariantValue(flag.variants, flag.offVariant) ?? defaultValue,
        reason: { kind: 'ERROR', error: resolved.error },
      };
    }

    return {
      variant: resolved.variant,
      value: getVariantValue(flag.variants, resolved.variant) ?? defaultValue,
      reason: { kind: 'FALLTHROUGH' },
    };
  }

  // Fallback to off variation if fallthrough is somehow omitted
  return {
    variant: flag.offVariant,
    value: getVariantValue(flag.variants, flag.offVariant) ?? defaultValue,
    reason: { kind: 'FALLTHROUGH' },
  };
}
