import type {
  Clause,
  FlagKind,
  FlagVariant,
  Operator,
  RolloutVariation,
  Rule,
} from '@switchyard/eval-core';

export type OrganizationRole = 'owner' | 'admin' | 'editor' | 'viewer';

export interface ProjectSummary {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  createdAt?: string;
}

export interface EnvironmentSummary {
  id: string;
  key: string;
  name: string;
  color: string;
  snapshotVersion?: number;
  requireApproval?: boolean;
  requireSelfApprovalBlock?: boolean;
  apiKeyCount?: number;
}

export type DraftClause = Clause;
export type DraftTargetingRule = Rule;
export type DraftRolloutVariation = RolloutVariation;

export interface FlagEnvironmentConfigState {
  id?: string;
  enabled: boolean;
  offVariation: string;
  fallthrough:
    | { type: 'variant'; variant: string }
    | { type: 'rollout'; bucketBy?: string; variations: RolloutVariation[] };
  rules: Rule[];
  targets?: Record<string, string[]>;
  version: number;
  updatedAt?: string;
}

export interface FlagEnvironmentEntry {
  environment: EnvironmentSummary;
  config: FlagEnvironmentConfigState;
}

export interface FlagSummaryRecord {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  kind: FlagKind;
  clientVisible: boolean;
  tags: string[];
  variants: FlagVariant[];
  archivedAt?: string | null;
  updatedAt: string;
  environments: Record<
    string,
    {
      enabled: boolean;
      version: number;
      fallthroughSummary?: string;
      ruleCount?: number;
    }
  >;
}

export interface FlagDetailRecord {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  kind: FlagKind;
  clientVisible: boolean;
  tags: string[];
  salt: string;
  variants: FlagVariant[];
  archivedAt?: string | null;
  updatedAt: string;
  environments: Record<string, FlagEnvironmentEntry>;
}

export interface FlagRevisionRecord {
  id: string;
  version: number;
  summary: string;
  diffJson?: Record<string, unknown> | null;
  configSnapshotJson?: Record<string, unknown> | null;
  createdAt: string;
  createdBy?: { id: string; name: string; email: string } | null;
}

export interface SegmentRecord {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  includedKeys: string[];
  excludedKeys: string[];
  rules: Array<{
    id: string;
    clauses: Clause[];
  }>;
  updatedAt: string;
  archivedAt?: string | null;
  dependencyCount?: number;
}

export interface ApprovalRequestRecord {
  id: string;
  flagKey: string;
  envKey: string;
  status: 'pending' | 'approved' | 'applied' | 'rejected' | 'cancelled' | 'expired' | 'failed';
  baseVersion: number;
  comment?: string | null;
  reviewComment?: string | null;
  proposedConfigJson: Record<string, unknown>;
  createdAt: string;
  expiresAt?: string | null;
  reviewedAt?: string | null;
  requestedBy?: { id: string; name: string; email: string } | null;
  reviewedBy?: { id: string; name: string; email: string } | null;
}

export interface ScheduledChangeRecord {
  id: string;
  flagKey: string;
  envKey: string;
  actionType: 'toggle' | 'config_update';
  status: 'pending' | 'completed' | 'cancelled' | 'failed';
  expectedVersion?: number | null;
  proposedEnabled?: boolean | null;
  proposedConfigJson?: Record<string, unknown> | null;
  scheduledFor: string;
  timezone: string;
  comment?: string | null;
  errorMessage?: string | null;
  attemptCount: number;
  nextAttemptAt?: string | null;
  executedAt?: string | null;
  createdAt: string;
}

export interface GuardrailRecord {
  id: string;
  name: string;
  flagKey: string;
  envKey: string;
  metricName: 'error_rate' | 'latency_p95_ms' | 'evaluation_error_rate';
  operator: 'gt' | 'gte';
  threshold: number;
  minSampleSize: number;
  windowMinutes: number;
  action: 'pause' | 'rollback';
  status: 'armed' | 'triggered' | 'paused';
  enabled: boolean;
  rollbackEnabled?: boolean | null;
  rollbackConfigJson?: Record<string, unknown> | null;
  lastCheckedAt?: string | null;
  lastTriggeredAt?: string | null;
  rearmedAt?: string | null;
  telemetrySummary?: {
    sampleSize: number;
    observedValue: number | null;
    coverageStatus: string;
  };
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  type: 'server' | 'client';
  revokedAt?: string | null;
  lastUsedAt?: string | null;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  actorType: string;
  actorId?: string | null;
  beforeJson?: unknown;
  afterJson?: unknown;
  metadataJson?: unknown;
  createdAt: string;
}

export interface OrganizationMemberRecord {
  id: string;
  userId: string;
  role: OrganizationRole;
  createdAt: string;
  user: {
    id: string;
    name: string;
    email: string;
  };
}

export interface OrganizationInvitationRecord {
  id: string;
  email: string;
  role: 'admin' | 'editor' | 'viewer';
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  createdAt: string;
}

export interface LifecycleFlagItem {
  id: string;
  key: string;
  name: string;
  kind: FlagKind;
  lifecycleStatus: 'active' | 'stale_candidate' | 'no_telemetry' | 'archived';
  recentEvaluations: number;
  dependencyCount: number;
  updatedAt: string;
  lastEvaluatedAt?: string | null;
  archivedAt?: string | null;
}

export interface AnalyticsSummaryResponse {
  totalEvaluations: number;
  byReason?: Record<string, number>;
  byVariant?: Array<{ variantKey: string; count: number }>;
  topFlags?: Array<{ flagKey: string; envKey: string; count: number }>;
  timeSeries?: Array<{ hourBucket: string; count: number }>;
}

export type ClauseOperator = Operator;
