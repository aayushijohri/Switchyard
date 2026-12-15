import React from 'react';
import { Link } from 'react-router-dom';
import { Clock, Plus, RotateCcw, ShieldAlert, Trash2 } from 'lucide-react';
import type { FlagKind, FlagVariant } from '@switchyard/eval-core';
import type { GuardrailRecord, ScheduledChangeRecord } from '../../lib/types.js';
import { Badge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { QueryErrorState } from '../ui/QueryState.js';

export interface RevisionItem {
  id: string;
  version: number;
  enabled: boolean | null;
  comment?: string | null;
  snapshot: unknown;
  createdAt: string;
}

export interface FlagVariantsTabProps {
  kind: FlagKind;
  variants: FlagVariant[];
  editingVariants: Array<{ key: string; valueText: string }>;
  variantsDirty: boolean;
  isSaving: boolean;
  onChangeVariants: (next: Array<{ key: string; valueText: string }>) => void;
  onSave: () => void;
  onReset: () => void;
}

export const FlagVariantsTab: React.FC<FlagVariantsTabProps> = ({
  kind,
  editingVariants,
  variantsDirty,
  isSaving,
  onChangeVariants,
  onSave,
  onReset,
}) => (
  <div className="bg-bg-1 border border-border rounded-lg p-5 space-y-4 max-w-3xl">
    <div className="flex items-center justify-between">
      <div>
        <h2 className="text-sm font-semibold text-text-1">Flag Variants</h2>
        <p className="text-xs text-text-3 mt-0.5">
          {kind === 'boolean'
            ? 'Boolean flags define fixed true/false variants.'
            : 'Variants actively referenced by rules or rollouts cannot be removed.'}
        </p>
      </div>
      {kind !== 'boolean' && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="gap-1"
          onClick={() =>
            onChangeVariants([
              ...editingVariants,
              { key: `variant-${editingVariants.length + 1}`, valueText: kind === 'number' ? '0' : '""' },
            ])
          }
        >
          <Plus size={13} aria-hidden="true" /> Add Variant
        </Button>
      )}
    </div>

    <div className="space-y-2.5">
      {editingVariants.map((v, idx) => (
        <div key={idx} className="flex items-center gap-3 text-xs">
          <input
            type="text"
            aria-label={`Variant ${idx + 1} key`}
            disabled={kind === 'boolean'}
            value={v.key}
            onChange={(e) => {
              const keyVal = e.target.value;
              onChangeVariants(editingVariants.map((item, i) => (i === idx ? { ...item, key: keyVal } : item)));
            }}
            className="w-44 h-8 px-2.5 bg-bg-2 border border-border rounded-md font-mono text-accent disabled:opacity-60"
          />
          <input
            type="text"
            aria-label={`Variant ${idx + 1} value`}
            disabled={kind === 'boolean'}
            value={v.valueText}
            onChange={(e) => {
              const valueText = e.target.value;
              onChangeVariants(editingVariants.map((item, i) => (i === idx ? { ...item, valueText } : item)));
            }}
            className="flex-1 h-8 px-2.5 bg-bg-2 border border-border rounded-md font-mono text-text-1 disabled:opacity-60"
          />
          {kind !== 'boolean' && (
            <button
              type="button"
              disabled={editingVariants.length <= 2}
              onClick={() => onChangeVariants(editingVariants.filter((_, i) => i !== idx))}
              className="p-1.5 text-text-3 hover:text-danger disabled:opacity-30"
              aria-label={`Remove variant ${v.key}`}
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
    </div>

    {variantsDirty && (
      <div className="pt-3 border-t border-border flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onReset}>
          Reset
        </Button>
        <Button type="button" variant="primary" size="sm" loading={isSaving} onClick={onSave}>
          Save Variants
        </Button>
      </div>
    )}
  </div>
);

export const FlagHistoryTab: React.FC<{
  activeEnv: string;
  currentVersion?: number;
  requiresApproval: boolean;
  revisions: RevisionItem[];
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  onRequestRestore: (version: number) => void;
}> = ({ activeEnv, currentVersion, requiresApproval, revisions, isLoading, error, onRetry, onRequestRestore }) => {
  if (error) {
    return <QueryErrorState title="Failed to load configuration revisions" error={error} onRetry={onRetry} />;
  }

  return (
    <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
        <h2 className="text-xs font-mono uppercase tracking-wider font-semibold text-text-2">
          Configuration Revisions
        </h2>
        <span className="text-xs text-text-3 font-mono">Environment: {activeEnv}</span>
      </div>

      {isLoading ? (
        <div className="p-8 text-center text-xs font-mono text-text-3">Loading revision history...</div>
      ) : (
        <div className="divide-y divide-border text-xs">
          {revisions.map((rev) => (
            <div key={rev.id} className="p-4 space-y-2.5 hover:bg-bg-2/30 transition">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-accent font-semibold">v{rev.version}</span>
                    {rev.enabled !== null && (
                      <Badge variant={rev.enabled ? 'success' : 'neutral'} dot>
                        {rev.enabled ? 'ENABLED' : 'DISABLED'}
                      </Badge>
                    )}
                    <span className="text-text-3 font-mono">{new Date(rev.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-text-2">{rev.comment || 'Configuration update'}</p>
                </div>

                {rev.version !== currentVersion && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => onRequestRestore(rev.version)}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>{requiresApproval ? 'Request Restore' : 'Restore'}</span>
                  </Button>
                )}
              </div>
              <pre className="p-3 rounded-md bg-bg-2 border border-border font-mono text-[11px] text-text-2 overflow-x-auto max-h-36">
                {JSON.stringify(rev.snapshot, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const FlagSchedulesTab: React.FC<{
  projectKey: string;
  activeEnv: string;
  schedules: Array<ScheduledChangeRecord & { scheduledAt?: string; appliedVersion?: number | null }>;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}> = ({ projectKey, activeEnv, schedules, isLoading, error, onRetry }) => {
  if (error) {
    return <QueryErrorState title="Failed to load scheduled changes" error={error} onRetry={onRetry} />;
  }

  return (
    <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Clock size={14} className="text-accent" aria-hidden="true" />
          <h2 className="text-xs font-mono uppercase tracking-wider font-semibold text-text-2">
            Scheduled Changes ({activeEnv})
          </h2>
        </div>
        <Link to={`/p/${projectKey}/schedules`}>
          <Button variant="secondary" size="sm">Manage Schedules →</Button>
        </Link>
      </div>
      {isLoading ? (
        <div className="p-8 text-center text-xs font-mono text-text-3">Loading scheduled changes...</div>
      ) : schedules.length === 0 ? (
        <div className="p-8 text-center text-xs text-text-3">
          No scheduled changes for this flag in {activeEnv}.
        </div>
      ) : (
        <div className="divide-y divide-border text-xs">
          {schedules.map((s) => (
            <div key={s.id} className="p-4 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <Badge variant={s.status === 'completed' ? 'success' : s.status === 'pending' ? 'warning' : 'danger'}>
                    {s.status}
                  </Badge>
                  <span className="font-mono text-text-1">
                    {s.actionType === 'config_update'
                      ? 'Apply configuration update'
                      : `Set ${s.proposedEnabled ? 'ENABLED' : 'DISABLED'}`}
                  </span>
                </div>
                <p className="text-text-3 font-mono text-[11px] mt-1">
                  Scheduled: {new Date(s.scheduledAt || s.scheduledFor).toLocaleString()} ({s.timezone})
                </p>
              </div>
              {s.appliedVersion && <Badge variant="accent">v{s.appliedVersion}</Badge>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const FlagGuardrailsTab: React.FC<{
  projectKey: string;
  activeEnv: string;
  guardrails: Array<GuardrailRecord & { telemetry?: { sampleSize?: number } }>;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}> = ({ projectKey, activeEnv, guardrails, isLoading, error, onRetry }) => {
  if (error) {
    return <QueryErrorState title="Failed to load guardrails" error={error} onRetry={onRetry} />;
  }

  return (
    <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShieldAlert size={14} className="text-accent" aria-hidden="true" />
          <h2 className="text-xs font-mono uppercase tracking-wider font-semibold text-text-2">
            Rollout Guardrails ({activeEnv})
          </h2>
        </div>
        <Link to={`/p/${projectKey}/guardrails`}>
          <Button variant="secondary" size="sm">Configure Guardrails →</Button>
        </Link>
      </div>
      {isLoading ? (
        <div className="p-8 text-center text-xs font-mono text-text-3">Loading guardrails...</div>
      ) : guardrails.length === 0 ? (
        <div className="p-8 text-center text-xs text-text-3">
          No guardrails configured for this flag in {activeEnv}.
        </div>
      ) : (
        <div className="divide-y divide-border text-xs">
          {guardrails.map((g) => (
            <div key={g.id} className="p-4 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-text-1">{g.name}</span>
                  <Badge variant={g.status === 'triggered' ? 'danger' : g.status === 'armed' ? 'success' : 'neutral'} dot>
                    {g.status}
                  </Badge>
                </div>
                <p className="text-text-2 font-mono text-[11px] mt-1">
                  If {g.metricName} {g.operator} {g.threshold} (min {g.minSampleSize} samples / {g.windowMinutes}m) → {g.action}
                </p>
              </div>
              <div className="text-right font-mono text-[11px] text-text-3">
                Samples: {g.telemetrySummary?.sampleSize ?? g.telemetry?.sampleSize ?? 0}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
