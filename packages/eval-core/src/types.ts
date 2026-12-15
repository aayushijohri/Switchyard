export type FlagKind = 'boolean' | 'string' | 'number' | 'json';

export type Operator =
  | 'eq'
  | 'neq'
  | 'in'
  | 'notIn'
  | 'contains'
  | 'startsWith'
  | 'endsWith'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'exists'
  | 'segmentMatch'
  | 'segmentNotMatch';

export interface Clause {
  attribute: string;
  operator: Operator;
  values: unknown[];
}

export interface RolloutVariation {
  variant: string;
  weight: number; // basis points: 0 - 10000
}

export type ServeAction =
  | { type: 'variant'; variant: string }
  | { type: 'rollout'; bucketBy?: string; variations: RolloutVariation[] };

export interface Rule {
  id: string;
  name?: string;
  enabled: boolean;
  clauses: Clause[];
  serve: ServeAction;
}

export interface SegmentRule {
  id: string;
  clauses: Clause[];
}

export interface SegmentDefinition {
  key: string;
  includedKeys?: string[];
  excludedKeys?: string[];
  rules: SegmentRule[];
}

export interface FlagEnvironmentConfigData {
  offVariant: string;
  fallthrough: ServeAction;
  rules: Rule[];
}

export interface FlagVariant {
  key: string;
  value: unknown;
}

export interface FlagDefinition {
  key: string;
  kind: FlagKind;
  salt: string;
  variants: FlagVariant[] | Record<string, unknown>;
  enabled: boolean;
  clientVisible?: boolean;
  offVariant: string;
  fallthrough: ServeAction;
  rules: Rule[];
  version?: number;
}

export interface EvaluationContext {
  key?: string;
  [key: string]: unknown;
}

export type EvaluationReasonKind = 'OFF' | 'RULE_MATCH' | 'FALLTHROUGH' | 'ERROR';

export interface EvaluationReason {
  kind: EvaluationReasonKind;
  ruleId?: string;
  error?: 'FLAG_NOT_FOUND' | 'NO_BUCKET_KEY' | 'TYPE_MISMATCH' | 'MALFORMED_FLAG' | 'NOT_READY';
}

export interface EvaluationResult {
  variant: string;
  value: unknown;
  reason: EvaluationReason;
}
