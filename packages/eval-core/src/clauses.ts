import { Clause, EvaluationContext } from './types.js';

/**
 * Resolves dot-path property from object (e.g. "address.country" or "key")
 */
export function getAttributeValue(context: EvaluationContext, path: string): unknown {
  if (!context || typeof context !== 'object') {
    return undefined;
  }

  // Direct match first (including 'key')
  if (path in context) {
    return context[path];
  }

  // Nested dot-path traversal
  const parts = path.split('.');
  let current: any = context;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = current[part];
  }
  return current;
}

/**
 * Evaluates whether a single targeting clause matches the evaluation context.
 */
export function matchClause(clause: Clause, context: EvaluationContext): boolean {
  const { attribute, operator, values } = clause;
  const actualValue = getAttributeValue(context, attribute);

  // Special operator: 'exists'
  if (operator === 'exists') {
    const shouldExist = values.length === 0 || values[0] !== false;
    const doesExist = actualValue !== undefined && actualValue !== null;
    return shouldExist ? doesExist : !doesExist;
  }

  // Rule: If attribute is missing from context, clause is FALSE for all other operators
  if (actualValue === undefined || actualValue === null) {
    return false;
  }

  switch (operator) {
    case 'eq': {
      return values.some((val) => actualValue === val);
    }

    case 'neq': {
      // Must be present (checked above) and not equal to any value in clause
      return values.every((val) => actualValue !== val);
    }

    case 'in': {
      if (Array.isArray(actualValue)) {
        // If context value is array, matches if any element matches
        return actualValue.some((item) => values.includes(item));
      }
      return values.includes(actualValue);
    }

    case 'notIn': {
      if (Array.isArray(actualValue)) {
        return !actualValue.some((item) => values.includes(item));
      }
      return !values.includes(actualValue);
    }

    case 'contains': {
      if (typeof actualValue === 'string') {
        return values.some((val) => typeof val === 'string' && actualValue.includes(val));
      }
      return false;
    }

    case 'startsWith': {
      if (typeof actualValue === 'string') {
        return values.some((val) => typeof val === 'string' && actualValue.startsWith(val));
      }
      return false;
    }

    case 'endsWith': {
      if (typeof actualValue === 'string') {
        return values.some((val) => typeof val === 'string' && actualValue.endsWith(val));
      }
      return false;
    }

    case 'gt': {
      if (typeof actualValue !== 'number' || isNaN(actualValue)) return false;
      const target = Number(values[0]);
      if (isNaN(target)) return false;
      return actualValue > target;
    }

    case 'gte': {
      if (typeof actualValue !== 'number' || isNaN(actualValue)) return false;
      const target = Number(values[0]);
      if (isNaN(target)) return false;
      return actualValue >= target;
    }

    case 'lt': {
      if (typeof actualValue !== 'number' || isNaN(actualValue)) return false;
      const target = Number(values[0]);
      if (isNaN(target)) return false;
      return actualValue < target;
    }

    case 'lte': {
      if (typeof actualValue !== 'number' || isNaN(actualValue)) return false;
      const target = Number(values[0]);
      if (isNaN(target)) return false;
      return actualValue <= target;
    }

    default:
      return false;
  }
}
