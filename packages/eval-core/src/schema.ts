import { z } from 'zod';

export const AttributeOperatorSchema = z.enum([
  'eq',
  'neq',
  'in',
  'notIn',
  'contains',
  'startsWith',
  'endsWith',
  'gt',
  'gte',
  'lt',
  'lte',
  'exists',
]);

export const OperatorSchema = z.enum([
  'eq',
  'neq',
  'in',
  'notIn',
  'contains',
  'startsWith',
  'endsWith',
  'gt',
  'gte',
  'lt',
  'lte',
  'exists',
  'segmentMatch',
  'segmentNotMatch',
]);

const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

function hasSafePath(path: string): boolean {
  if (!path || FORBIDDEN_PATH_SEGMENTS.has(path)) return false;
  return path.split('.').every((seg) => seg.length > 0 && !FORBIDDEN_PATH_SEGMENTS.has(seg));
}

function validateTypedClauseValues(
  clause: { operator: string; values: unknown[] },
  ctx: z.RefinementCtx
): void {
  const op = clause.operator;
  const vals = clause.values;

  if (op === 'exists') {
    if (vals.length > 1 || (vals.length === 1 && typeof vals[0] !== 'boolean')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'exists operator accepts empty values or a single boolean',
        path: ['values'],
      });
    }
    return;
  }

  if (vals.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Values cannot be empty for this operator',
      path: ['values'],
    });
    return;
  }

  if (op === 'segmentMatch' || op === 'segmentNotMatch') {
    if (!vals.every((v) => typeof v === 'string' && v.length > 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Segment operators require non-empty string segment keys',
        path: ['values'],
      });
    }
    return;
  }

  if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
    if (!vals.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Numeric operator '${op}' requires finite number target values`,
        path: ['values'],
      });
    }
    return;
  }

  if (op === 'contains' || op === 'startsWith' || op === 'endsWith') {
    if (!vals.every((v) => typeof v === 'string')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `String operator '${op}' requires string target values`,
        path: ['values'],
      });
    }
    return;
  }

  if (op === 'eq' || op === 'neq' || op === 'in' || op === 'notIn') {
    const validScalar = vals.every(
      (v) =>
        typeof v === 'string' ||
        typeof v === 'boolean' ||
        (typeof v === 'number' && Number.isFinite(v))
    );
    if (!validScalar) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Operator '${op}' requires typed string, boolean, or finite number values`,
        path: ['values'],
      });
    }
  }
}

export const ClauseSchema = z
  .object({
    attribute: z
      .string()
      .min(1, 'Attribute is required')
      .refine(hasSafePath, 'Attribute path contains forbidden or empty segments'),
    operator: OperatorSchema,
    values: z.array(z.unknown()).max(100, 'Max 100 values allowed per clause'),
  })
  .superRefine(validateTypedClauseValues);

// Segment clauses may NOT reference other segments (prevents cycles at schema boundary)
export const SegmentClauseSchema = z
  .object({
    attribute: z
      .string()
      .min(1, 'Attribute is required')
      .refine(hasSafePath, 'Attribute path contains forbidden or empty segments'),
    operator: AttributeOperatorSchema,
    values: z.array(z.unknown()).max(100, 'Max 100 values allowed per clause'),
  })
  .superRefine(validateTypedClauseValues);

export const SegmentRuleSchema = z.object({
  id: z.string().min(1),
  clauses: z.array(SegmentClauseSchema).min(1).max(10),
});

export const SegmentInputSchema = z.object({
  key: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,62}$/, 'Key must be lowercase letters, numbers, and hyphens (2-63 chars)'),
  name: z.string().min(2).max(80),
  description: z.string().max(500).optional(),
  includedKeys: z.array(z.string().min(1)).max(1000).default([]),
  excludedKeys: z.array(z.string().min(1)).max(1000).default([]),
  rules: z.array(SegmentRuleSchema).max(25).default([]),
});

export const RolloutVariationSchema = z.object({
  variant: z.string().min(1, 'Variant key is required'),
  weight: z.number().int().min(0).max(10000),
});

export const VariantServeSchema = z.object({
  type: z.literal('variant'),
  variant: z.string().min(1, 'Variant key is required'),
});

export const RolloutServeSchema = z.object({
  type: z.literal('rollout'),
  bucketBy: z.string().refine(hasSafePath, 'bucketBy path contains forbidden or empty segments').default('key'),
  variations: z.array(RolloutVariationSchema).min(1, 'At least one variation is required'),
});

export const ServeActionSchema = z
  .discriminatedUnion('type', [VariantServeSchema, RolloutServeSchema])
  .superRefine((data, ctx) => {
    if (data.type === 'rollout') {
      const total = data.variations.reduce((sum, v) => sum + v.weight, 0);
      if (total !== 10000) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Rollout weights must sum to exactly 10000 basis points (100%)',
          path: ['variations'],
        });
      }
    }
  });

export const RuleSchema = z.object({
  id: z.string().min(1),
  name: z.string().optional(),
  enabled: z.boolean().default(true),
  clauses: z.array(ClauseSchema).min(1, 'At least one clause is required').max(10, 'Max 10 clauses per rule'),
  serve: ServeActionSchema,
});

export const FlagEnvironmentConfigSchema = z.object({
  offVariant: z.string().min(1, 'Off variant is required'),
  fallthrough: ServeActionSchema,
  rules: z.array(RuleSchema).max(50, 'Max 50 rules allowed').default([]),
});

export const FlagVariantSchema = z.object({
  key: z.string().min(1, 'Variant key is required'),
  value: z.unknown(),
});

export const FlagKindSchema = z.enum(['boolean', 'string', 'number', 'json']);

/**
 * Validates that variant keys and values strictly conform to the flag's declared `kind`.
 * Shared by flag creation (CreateFlagSchema) and flag variant updates (FlagsService.updateFlag).
 */
export function getVariantValidationIssues(
  kind: z.infer<typeof FlagKindSchema>,
  variants: Array<{ key: string; value?: unknown }>
): Array<{ message: string; path: (string | number)[] }> {
  const issues: Array<{ message: string; path: (string | number)[] }> = [];

  if (kind === 'boolean') {
    const keys = variants.map((v) => v.key);
    if (keys.length !== 2 || !keys.includes('true') || !keys.includes('false')) {
      issues.push({
        message: 'Boolean flags must have exactly true and false variants',
        path: ['variants'],
      });
    }
    variants.forEach((v, idx) => {
      if (typeof v.value !== 'boolean') {
        issues.push({
          message: `Boolean flag variant '${v.key}' must have a boolean value`,
          path: ['variants', idx, 'value'],
        });
      } else if ((v.key === 'true' && v.value !== true) || (v.key === 'false' && v.value !== false)) {
        issues.push({
          message: `Boolean flag variant '${v.key}' must have value ${v.key}`,
          path: ['variants', idx, 'value'],
        });
      }
    });
    return issues;
  }

  if (variants.length < 2 || variants.length > 20) {
    issues.push({
      message: 'Non-boolean flags must have between 2 and 20 variants',
      path: ['variants'],
    });
  }

  const seenKeys = new Set<string>();
  variants.forEach((v, idx) => {
    if (seenKeys.has(v.key)) {
      issues.push({
        message: `Duplicate variant key: ${v.key}`,
        path: ['variants', idx, 'key'],
      });
    }
    seenKeys.add(v.key);

    if (kind === 'number') {
      if (typeof v.value !== 'number' || !Number.isFinite(v.value)) {
        issues.push({
          message: `Number flag variant '${v.key}' must have a finite number value`,
          path: ['variants', idx, 'value'],
        });
      }
    } else if (kind === 'string') {
      if (typeof v.value !== 'string') {
        issues.push({
          message: `String flag variant '${v.key}' must have a string value`,
          path: ['variants', idx, 'value'],
        });
      }
    } else if (kind === 'json') {
      if (v.value === undefined) {
        issues.push({
          message: `JSON flag variant '${v.key}' must define a valid JSON value`,
          path: ['variants', idx, 'value'],
        });
      }
    }
  });

  return issues;
}

export const CreateFlagSchema = z
  .object({
    key: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{1,62}$/, 'Key must be lowercase letters, numbers, and hyphens (2-63 chars)'),
    name: z.string().min(2, 'Name must be at least 2 characters').max(80, 'Name must be under 80 characters'),
    description: z.string().max(500).optional(),
    kind: FlagKindSchema,
    variants: z.array(FlagVariantSchema),
    tags: z.array(z.string()).optional().default([]),
    clientVisible: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    const issues = getVariantValidationIssues(data.kind, data.variants);
    for (const issue of issues) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: issue.message,
        path: issue.path,
      });
    }
  });

export type FlagEnvironmentConfigInput = z.infer<typeof FlagEnvironmentConfigSchema>;
export type CreateFlagInput = z.infer<typeof CreateFlagSchema>;
export type SegmentInput = z.infer<typeof SegmentInputSchema>;
