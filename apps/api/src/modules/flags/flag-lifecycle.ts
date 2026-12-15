export interface LifecycleFlagQueryRow {
  id: string;
  key: string;
  name: string;
  kind: string;
  archivedAt: Date | null;
  createdAt: Date;
  creator: { name: string; email: string };
  configs: Array<{
    flagId: string;
    environmentId: string;
    enabled: boolean;
    config: unknown;
    updatedAt: Date;
    lastEvaluatedAt: Date | null;
  }>;
  evalActivity: Array<{
    environmentId: string;
    lastEvaluatedAt: Date;
  }>;
}

interface StoredFlagRuleShape {
  clauses?: Array<{ operator?: string; values?: unknown[] }>;
}

/**
 * Computes factual flag lifecycle signals from real DB configuration updates,
 * evaluation_counts, flag_evaluation_activity, and rule/segment dependencies.
 */
export function buildFlagLifecycleReport(params: {
  flags: LifecycleFlagQueryRow[];
  evalCountByFlag: Map<string, number>;
  guardrailCountByFlag: Map<string, number>;
  scheduleCountByFlag: Map<string, number>;
  staleDays: number;
  nowMs?: number;
}) {
  const {
    flags,
    evalCountByFlag,
    guardrailCountByFlag,
    scheduleCountByFlag,
    staleDays,
    nowMs = Date.now(),
  } = params;
  const cutoffDate = new Date(nowMs - staleDays * 24 * 60 * 60 * 1000);

  const items = flags.map((flag) => {
    const evaluationsInWindow = evalCountByFlag.get(flag.id) || 0;
    const referencedSegments = new Set<string>();
    let lastConfigUpdatedAt = flag.createdAt;
    let lastObservedEvalAt: Date | null = null;
    let anyEnabled = false;
    let hasRules = false;

    const activityByEnv = new Map(flag.evalActivity.map((a) => [a.environmentId, a.lastEvaluatedAt]));
    for (const cfg of flag.configs) {
      if (cfg.updatedAt > lastConfigUpdatedAt) lastConfigUpdatedAt = cfg.updatedAt;
      const evalAt = activityByEnv.get(cfg.environmentId) ?? cfg.lastEvaluatedAt;
      if (evalAt && (!lastObservedEvalAt || evalAt > lastObservedEvalAt)) {
        lastObservedEvalAt = evalAt;
      }
      if (cfg.enabled) anyEnabled = true;
      const rules = ((cfg.config as { rules?: StoredFlagRuleShape[] } | null)?.rules) || [];
      if (rules.length > 0) hasRules = true;
      for (const r of rules) {
        for (const c of r.clauses || []) {
          if (
            (c.operator === 'segmentMatch' || c.operator === 'segmentNotMatch') &&
            Array.isArray(c.values)
          ) {
            for (const segKey of c.values) referencedSegments.add(String(segKey));
          }
        }
      }
    }

    const staleByTime = lastConfigUpdatedAt < cutoffDate;
    const staleByEval = lastObservedEvalAt ? lastObservedEvalAt < cutoffDate : evaluationsInWindow === 0;

    let status: 'archived' | 'stale_candidate' | 'no_telemetry' | 'active';
    let reason: string;

    if (flag.archivedAt) {
      status = 'archived';
      reason = `Archived on ${flag.archivedAt.toISOString().slice(0, 10)}`;
    } else if (lastObservedEvalAt && lastObservedEvalAt < cutoffDate && staleByTime) {
      status = 'stale_candidate';
      reason = `No evaluations observed since ${lastObservedEvalAt.toISOString().slice(0, 10)} and unmodified for > ${staleDays}d`;
    } else if (!anyEnabled && staleByTime && evaluationsInWindow === 0) {
      status = 'stale_candidate';
      reason = `Disabled across all environments and unmodified for > ${staleDays}d`;
    } else if (evaluationsInWindow === 0 && !lastObservedEvalAt) {
      status = 'no_telemetry';
      reason = staleByTime
        ? `Zero telemetry observed and unmodified for > ${staleDays}d`
        : 'Zero evaluation telemetry recorded yet';
    } else if (evaluationsInWindow > 0 || staleByEval === false) {
      status = 'active';
      reason = `${evaluationsInWindow} evaluations in last ${staleDays}d`;
    } else {
      status = 'stale_candidate';
      reason = `No recent activity in last ${staleDays}d`;
    }

    return {
      id: flag.id,
      key: flag.key,
      name: flag.name,
      kind: flag.kind,
      owner: flag.creator.name,
      archivedAt: flag.archivedAt?.toISOString() || null,
      createdAt: flag.createdAt.toISOString(),
      lastUpdatedAt: lastConfigUpdatedAt.toISOString(),
      lastObservedAt: lastObservedEvalAt?.toISOString() || null,
      evaluationsInWindow,
      anyEnabled,
      hasRules,
      referencedSegments: Array.from(referencedSegments),
      activeGuardrails: guardrailCountByFlag.get(flag.id) || 0,
      pendingSchedules: scheduleCountByFlag.get(flag.id) || 0,
      lifecycleStatus: status,
      reason,
    };
  });

  return { staleDays, items };
}
