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

export const ClauseSchema = z
  .object({
    attribute: z
      .string()
      .min(1, 'Attribute is required')
      .refine(hasSafePath, 'Attribute path contains forbidden or empty segments'),
    operator: OperatorSchema,
    values: z.array(z.unknown()).max(100, 'Max 100 values allowed per clause'),
  })
  .refine(
    (clause) => {
      if (clause.operator === 'exists') return true;
      if (clause.operator === 'segmentMatch' || clause.operator === 'segmentNotMatch') {
        return clause.values.length > 0 && clause.values.every((v) => typeof v === 'string' && v.length > 0);
      }
      return clause.values.length > 0;
    },
    { message: 'Values cannot be empty (and segment operators require string segment keys)', path: ['values'] }
  );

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
  .refine(
    (clause) => {
      if (clause.operator === 'exists') return true;
      return clause.values.length > 0;
    },
    { message: 'Values cannot be empty for this operator', path: ['values'] }
  );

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
  })
  .superRefine((data, ctx) => {
    if (data.kind === 'boolean') {
      const keys = data.variants.map((v) => v.key);
      if (keys.length !== 2 || !keys.includes('true') || !keys.includes('false')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Boolean flags must have exactly true and false variants',
          path: ['variants'],
        });
      }
    } else {
      if (data.variants.length < 2 || data.variants.length > 20) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Non-boolean flags must have between 2 and 20 variants',
          path: ['variants'],
        });
      }
      const keys = new Set();
      for (const v of data.variants) {
        if (keys.has(v.key)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Duplicate variant key: ${v.key}`,
            path: ['variants'],
          });
        }
        keys.add(v.key);
      }
    }
  });

export type FlagEnvironmentConfigInput = z.infer<typeof FlagEnvironmentConfigSchema>;
export type CreateFlagInput = z.infer<typeof CreateFlagSchema>;
export type SegmentInput = z.infer<typeof SegmentInputSchema>;
