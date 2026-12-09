import { Clause, EvaluationContext } from './types.js';

const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Resolves own-property dot-path value from an object (e.g. "address.country" or "key").
 * Never traverses prototype-chain or inherited properties.
 */
export function getAttributeValue(context: EvaluationContext, path: string): unknown {
  if (!context || typeof context !== 'object' || typeof path !== 'string' || path.length === 0) {
    return undefined;
  }

  // Direct own-property match first (for keys that literally contain dots)
  if (!FORBIDDEN_PATH_SEGMENTS.has(path) && hasOwn(context, path)) {
    return (context as Record<string, unknown>)[path];
  }

  // Nested dot-path traversal using own properties only
  const parts = path.split('.');
  let current: unknown = context;
  for (const part of parts) {
    if (!part || FORBIDDEN_PATH_SEGMENTS.has(part)) {
      return undefined;
    }
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    if (!hasOwn(current, part)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function parseFiniteTargetNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Evaluates whether a single targeting clause matches the evaluation context.
 */
export function matchClause(clause: Clause, context: EvaluationContext): boolean {
  if (!clause || typeof clause !== 'object' || typeof clause.attribute !== 'string') {
    return false;
  }

  const { attribute, operator, values } = clause;
  const safeValues = Array.isArray(values) ? values : [];
  const actualValue = getAttributeValue(context, attribute);

  // Special operator: 'exists'
  if (operator === 'exists') {
    const shouldExist = safeValues.length === 0 || safeValues[0] !== false;
    const doesExist = actualValue !== undefined && actualValue !== null;
    return shouldExist ? doesExist : !doesExist;
  }

  // Rule: If attribute is missing or null from context, clause is FALSE for all other operators
  if (actualValue === undefined || actualValue === null) {
    return false;
  }

  if (safeValues.length === 0) {
    return false;
  }

  switch (operator) {
    case 'eq': {
      return safeValues.some((val) => actualValue === val);
    }

    case 'neq': {
      return safeValues.every((val) => actualValue !== val);
    }

    case 'in': {
      if (Array.isArray(actualValue)) {
        return actualValue.some((item) => safeValues.includes(item));
      }
      return safeValues.includes(actualValue);
    }

    case 'notIn': {
      if (Array.isArray(actualValue)) {
        return !actualValue.some((item) => safeValues.includes(item));
      }
      return !safeValues.includes(actualValue);
    }

    case 'contains': {
      if (typeof actualValue === 'string') {
        return safeValues.some((val) => typeof val === 'string' && actualValue.includes(val));
      }
      return false;
    }

    case 'startsWith': {
      if (typeof actualValue === 'string') {
        return safeValues.some((val) => typeof val === 'string' && actualValue.startsWith(val));
      }
      return false;
    }

    case 'endsWith': {
      if (typeof actualValue === 'string') {
        return safeValues.some((val) => typeof val === 'string' && actualValue.endsWith(val));
      }
      return false;
    }

    case 'gt': {
      if (typeof actualValue !== 'number' || !Number.isFinite(actualValue)) return false;
      const target = parseFiniteTargetNumber(safeValues[0]);
      if (target === null) return false;
      return actualValue > target;
    }

    case 'gte': {
      if (typeof actualValue !== 'number' || !Number.isFinite(actualValue)) return false;
      const target = parseFiniteTargetNumber(safeValues[0]);
      if (target === null) return false;
      return actualValue >= target;
    }

    case 'lt': {
      if (typeof actualValue !== 'number' || !Number.isFinite(actualValue)) return false;
      const target = parseFiniteTargetNumber(safeValues[0]);
      if (target === null) return false;
      return actualValue < target;
    }

    case 'lte': {
      if (typeof actualValue !== 'number' || !Number.isFinite(actualValue)) return false;
      const target = parseFiniteTargetNumber(safeValues[0]);
      if (target === null) return false;
      return actualValue <= target;
    }

    default:
      return false;
  }
}
