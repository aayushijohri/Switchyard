import React, { useState, useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Lock, Play, ShieldAlert } from 'lucide-react';
import type { EvaluationResult } from '@switchyard/eval-core';
import { apiRequest } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { useResolvedProjectKey } from '../lib/useProjectContext.js';
import type {
  DraftTargetingRule,
  FlagDetailRecord,
  FlagEnvironmentConfigState,
  GuardrailRecord,
  ScheduledChangeRecord,
  SegmentRecord,
} from '../lib/types.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';
import { SwitchToggle } from '../components/ui/SwitchToggle.js';
import { DiffViewer } from '../components/ui/DiffViewer.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { QueryErrorState } from '../components/ui/QueryState.js';
import { TargetingRulesEditor } from '../components/flags/TargetingRulesEditor.js';
import { RolloutEditor } from '../components/flags/RolloutEditor.js';
import {
  FlagGuardrailsTab,
  FlagHistoryTab,
  FlagSchedulesTab,
  FlagVariantsTab,
  type RevisionItem,
} from '../components/flags/FlagDetailTabs.js';

interface FlagDetailApiResponse {
  flag: Omit<FlagDetailRecord, 'environments'>;
  environments: Record<
    string,
    {
      enabled: boolean;
      version: number;
      requireApproval?: boolean;
      config: FlagEnvironmentConfigState;
    }
  >;
}

interface ConflictDetails {
  currentVersion?: number;
}

export const FlagDetailPage: React.FC = () => {
  const { flagKey } = useParams();
  const { role } = useAuth();
  const { projectKey } = useResolvedProjectKey();
  const queryClient = useQueryClient();

  const [activeEnv, setActiveEnv] = useState<'development' | 'staging' | 'production'>('production');
  const [activeTab, setActiveTab] = useState<'targeting' | 'variants' | 'history' | 'schedules' | 'guardrails'>('targeting');

  const [draftEnabled, setDraftEnabled] = useState(false);
  const [draftConfig, setDraftConfig] = useState<FlagEnvironmentConfigState | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [isEmergencyModalOpen, setIsEmergencyModalOpen] = useState(false);
  const [emergencyReason, setEmergencyReason] = useState('');
  const [saveComment, setSaveComment] = useState('');
  const [conflictData, setConflictData] = useState<ConflictDetails | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);

  const [restoreTargetVersion, setRestoreTargetVersion] = useState<number | null>(null);
  const [editingVariants, setEditingVariants] = useState<Array<{ key: string; valueText: string }>>([]);
  const [variantsDirty, setVariantsDirty] = useState(false);

  const [testContextInput, setTestContextInput] = useState(
    '{\n  "key": "user-123",\n  "plan": "pro",\n  "country": "IN"\n}'
  );
  const [testResult, setTestResult] = useState<
    { ok: true; result: EvaluationResult } | { ok: false; error: string } | null
  >(null);
  const [testLoading, setTestLoading] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['flag', projectKey, flagKey],
    enabled: Boolean(projectKey && flagKey),
    queryFn: () => apiRequest<FlagDetailApiResponse>(`/api/projects/${projectKey}/flags/${flagKey}`),
  });

  const { data: segmentsData } = useQuery({
    queryKey: ['segments', projectKey],
    enabled: Boolean(projectKey),
    queryFn: () => apiRequest<{ items: SegmentRecord[] }>(`/api/projects/${projectKey}/segments`),
  });

  const revisionsQuery = useQuery({
    queryKey: ['revisions', projectKey, flagKey, activeEnv],
    queryFn: () =>
      apiRequest<{ items: RevisionItem[]; nextCursor: string | null }>(
        `/api/projects/${projectKey}/flags/${flagKey}/environments/${activeEnv}/revisions`
      ),
    enabled: Boolean(projectKey && flagKey) && activeTab === 'history',
  });

  const schedulesQuery = useQuery({
    queryKey: ['schedules', projectKey, flagKey, activeEnv],
    queryFn: () =>
      apiRequest<{ items: ScheduledChangeRecord[] }>(
        `/api/projects/${projectKey}/schedules?flagKey=${flagKey}&envKey=${activeEnv}`
      ),
    enabled: Boolean(projectKey && flagKey) && activeTab === 'schedules',
  });

  const guardrailsQuery = useQuery({
    queryKey: ['guardrails', projectKey, activeEnv],
    queryFn: () => apiRequest<{ items: GuardrailRecord[] }>(`/api/projects/${projectKey}/guardrails?envKey=${activeEnv}`),
    enabled: Boolean(projectKey && flagKey) && activeTab === 'guardrails',
  });

  const flag = data?.flag;
  const currentEnvState = data?.environments?.[activeEnv];
  const segments = segmentsData?.items || [];

  useEffect(() => {
    if (currentEnvState) {
      setDraftEnabled(currentEnvState.enabled);
      setDraftConfig(structuredClone(currentEnvState.config));
      setIsDirty(false);
      setConflictData(null);
    }
  }, [currentEnvState, activeEnv]);

  useEffect(() => {
    if (flag?.variants) {
      setEditingVariants(
        flag.variants.map((v) => ({
          key: v.key,
          valueText: flag.kind === 'json' ? JSON.stringify(v.value) : String(v.value),
        }))
      );
      setVariantsDirty(false);
    }
  }, [flag]);

  const requiresApproval = Boolean(currentEnvState?.requireApproval);

  const saveMutation = useMutation({
    mutationFn: async (payload: { expectedVersion: number; enabled: boolean; config: FlagEnvironmentConfigState; comment?: string }) => {
      if (requiresApproval) {
        return await apiRequest(`/api/projects/${projectKey}/approvals`, {
          method: 'POST',
          body: JSON.stringify({
            flagKey,
            envKey: activeEnv,
            baseVersion: payload.expectedVersion,
            proposedEnabled: payload.enabled,
            proposedConfig: payload.config,
            comment: payload.comment || `Config change in ${activeEnv}`,
          }),
        });
      }
      return await apiRequest(`/api/projects/${projectKey}/flags/${flagKey}/environments/${activeEnv}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      setIsDirty(false);
      setIsReviewModalOpen(false);
      setSaveComment('');
      setConflictData(null);
      setFeedback({
        type: 'success',
        msg: requiresApproval
          ? `Approval request submitted for ${activeEnv}.`
          : `Saved configuration in ${activeEnv}.`,
      });
      queryClient.invalidateQueries({ queryKey: ['flag', projectKey, flagKey] });
      queryClient.invalidateQueries({ queryKey: ['revisions', projectKey, flagKey, activeEnv] });
      queryClient.invalidateQueries({ queryKey: ['approvals', projectKey] });
    },
    onError: (err: Error & { status?: number; code?: string; details?: ConflictDetails; currentVersion?: number }) => {
      if (err.status === 409 || err.code === 'VERSION_CONFLICT') {
        setConflictData(err.details || { currentVersion: err.currentVersion });
        setIsReviewModalOpen(false);
      } else {
        setFeedback({ type: 'error', msg: err.message || 'Failed to save configuration' });
      }
    },
  });

  const emergencyDisableMutation = useMutation({
    mutationFn: async (reason: string) => {
      if (!currentEnvState) throw new Error('Environment state missing');
      return await apiRequest(`/api/projects/${projectKey}/flags/${flagKey}/environments/${activeEnv}/toggle`, {
        method: 'POST',
        body: JSON.stringify({
          expectedVersion: currentEnvState.version,
          enabled: false,
          emergencyDisable: true,
          reason,
        }),
      });
    },
    onSuccess: () => {
      setIsEmergencyModalOpen(false);
      setEmergencyReason('');
      setIsDirty(false);
      setFeedback({
        type: 'success',
        msg: `Emergency kill switch disabled '${flagKey}' in ${activeEnv}. Break-glass action recorded in immutable audit log.`,
      });
      queryClient.invalidateQueries({ queryKey: ['flag', projectKey, flagKey] });
      queryClient.invalidateQueries({ queryKey: ['flags', projectKey] });
      queryClient.invalidateQueries({ queryKey: ['revisions', projectKey, flagKey, activeEnv] });
    },
    onError: (err: Error) => {
      setFeedback({ type: 'error', msg: err.message || 'Emergency kill switch failed' });
    },
  });

  const saveVariantsMutation = useMutation({
    mutationFn: async () => {
      if (!flag) throw new Error('Flag metadata not loaded');
      const parsed = editingVariants.map((v) => {
        let val: unknown = v.valueText;
        if (flag.kind === 'number') {
          val = Number(v.valueText);
          if (Number.isNaN(val)) throw new Error(`Invalid number for variant '${v.key}'`);
        } else if (flag.kind === 'json') {
          val = JSON.parse(v.valueText);
        } else if (flag.kind === 'boolean') {
          val = v.key === 'true';
        }
        return { key: v.key.trim(), value: val };
      });
      return await apiRequest(`/api/projects/${projectKey}/flags/${flagKey}`, {
        method: 'PATCH',
        body: JSON.stringify({ variants: parsed }),
      });
    },
    onSuccess: () => {
      setVariantsDirty(false);
      setFeedback({ type: 'success', msg: 'Variants updated cleanly.' });
      queryClient.invalidateQueries({ queryKey: ['flag', projectKey, flagKey] });
    },
    onError: (err: Error) => {
      setFeedback({ type: 'error', msg: err.message || 'Failed to update variants' });
    },
  });

  const visibilityMutation = useMutation({
    mutationFn: async (nextVisible: boolean) => {
      return await apiRequest(`/api/projects/${projectKey}/flags/${flagKey}`, {
        method: 'PATCH',
        body: JSON.stringify({ clientVisible: nextVisible }),
      });
    },
    onSuccess: (_res, nextVisible) => {
      setFeedback({
        type: 'success',
        msg: nextVisible
          ? 'Flag marked visible to browser client SDK keys.'
          : 'Flag restricted to server SDK keys only.',
      });
      queryClient.invalidateQueries({ queryKey: ['flag', projectKey, flagKey] });
    },
    onError: (err: Error) => {
      setFeedback({ type: 'error', msg: err.message || 'Failed to update client visibility' });
    },
  });

  const handleTestContext = async () => {
    setTestLoading(true);
    try {
      const parsedContext = JSON.parse(testContextInput) as Record<string, unknown>;
      const res = await apiRequest<EvaluationResult>(
        `/api/projects/${projectKey}/flags/${flagKey}/environments/${activeEnv}/test`,
        {
          method: 'POST',
          body: JSON.stringify({ context: parsedContext }),
        }
      );
      setTestResult({ ok: true, result: res });
    } catch (err) {
      setTestResult({ ok: false, error: err instanceof Error ? err.message : 'Invalid JSON context' });
    } finally {
      setTestLoading(false);
    }
  };

  const confirmRestore = async () => {
    if (!restoreTargetVersion || !currentEnvState) return;
    try {
      if (requiresApproval) {
        const rev = await apiRequest<{ snapshot?: { enabled?: boolean; offVariant?: string; fallthrough?: FlagEnvironmentConfigState['fallthrough']; rules?: DraftTargetingRule[] } }>(
          `/api/projects/${projectKey}/flags/${flagKey}/environments/${activeEnv}/revisions/${restoreTargetVersion}`
        );
        const snap = rev.snapshot || {};
        await apiRequest(`/api/projects/${projectKey}/approvals`, {
          method: 'POST',
          body: JSON.stringify({
            flagKey,
            envKey: activeEnv,
            baseVersion: currentEnvState.version,
            proposedEnabled: typeof snap.enabled === 'boolean' ? snap.enabled : currentEnvState.enabled,
            proposedConfig: {
              offVariant: snap.offVariant,
              fallthrough: snap.fallthrough,
              rules: snap.rules || [],
            },
            comment: `Restore revision v${restoreTargetVersion}`,
          }),
        });
        setFeedback({ type: 'success', msg: `Approval request created to restore v${restoreTargetVersion}.` });
        queryClient.invalidateQueries({ queryKey: ['approvals', projectKey] });
      } else {
        await apiRequest(`/api/projects/${projectKey}/flags/${flagKey}/environments/${activeEnv}/restore`, {
          method: 'POST',
          body: JSON.stringify({
            expectedVersion: currentEnvState.version,
            fromVersion: restoreTargetVersion,
            comment: `Restored from revision v${restoreTargetVersion}`,
          }),
        });
        setFeedback({ type: 'success', msg: `Restored configuration from v${restoreTargetVersion}.` });
        await refetch();
        await revisionsQuery.refetch();
        setActiveTab('targeting');
      }
    } catch (err) {
      setFeedback({ type: 'error', msg: err instanceof Error ? err.message : 'Restore failed' });
    } finally {
      setRestoreTargetVersion(null);
    }
  };

  if (isError) {
    return (
      <div className="space-y-4">
        <Link
          to={projectKey ? `/p/${projectKey}/flags` : '/app'}
          className="inline-flex items-center gap-1.5 text-xs font-mono text-text-3 hover:text-text-1 transition"
        >
          <ArrowLeft size={13} aria-hidden="true" /> Feature Flags
        </Link>
        <QueryErrorState title="Failed to load feature flag" error={error} onRetry={() => refetch()} />
      </div>
    );
  }

  if (isLoading || !flag || !currentEnvState) {
    return <div className="p-12 text-center text-xs font-mono text-text-3">Loading flag configuration...</div>;
  }

  const variants = flag.variants || [];
  const offVariantKey =
    (draftConfig as (FlagEnvironmentConfigState & { offVariant?: string }) | null)?.offVariant ??
    draftConfig?.offVariation ??
    variants[0]?.key ??
    '';

  const flagGuardrails = (guardrailsQuery.data?.items || []).filter((g) => g.flagKey === flagKey);
  const flagSchedules = schedulesQuery.data?.items || [];

  return (
    <div className="space-y-5 pb-24">
      <div className="space-y-3 border-b border-border pb-4">
        <Link
          to={`/p/${projectKey}/flags`}
          className="inline-flex items-center gap-1.5 text-xs font-mono text-text-3 hover:text-text-1 transition"
        >
          <ArrowLeft size={13} aria-hidden="true" /> Feature Flags
        </Link>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-semibold tracking-tight text-text-1">{flag.name}</h1>
              <Badge variant="steel" className="capitalize">{flag.kind}</Badge>
              <Badge variant={flag.clientVisible ? 'accent' : 'neutral'}>
                {flag.clientVisible ? 'Client + Server SDK' : 'Server-Only'}
              </Badge>
              {flag.archivedAt && <Badge variant="warning">Archived</Badge>}
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-text-3 font-mono">
              <span className="text-text-2">{flag.key}</span>
              <span>•</span>
              <span>salt:{flag.salt}</span>
              {flag.description && <span className="text-text-2 font-sans">• {flag.description}</span>}
              <label className="inline-flex items-center gap-1.5 font-sans text-text-2 cursor-pointer ml-1">
                <input
                  type="checkbox"
                  checked={Boolean(flag.clientVisible)}
                  disabled={visibilityMutation.isPending}
                  onChange={(e) => visibilityMutation.mutate(e.target.checked)}
                  className="accent-accent"
                />
                <span>Client SDK visible</span>
              </label>
            </div>
          </div>

          <div className="inline-flex items-center bg-bg-1 border border-border rounded-md p-1 overflow-x-auto" role="tablist" aria-label="Environment selector">
            {(['development', 'staging', 'production'] as const).map((env) => {
              const envData = data.environments?.[env];
              const isSelected = activeEnv === env;
              return (
                <button
                  key={env}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveEnv(env)}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded text-xs font-mono transition-colors capitalize whitespace-nowrap ${
                    isSelected
                      ? 'bg-accent text-accent-ink font-semibold'
                      : 'text-text-2 hover:text-text-1 hover:bg-bg-2/50'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSelected
                        ? 'bg-accent-ink'
                        : envData?.enabled
                        ? env === 'production'
                          ? 'bg-accent'
                          : 'bg-success'
                        : 'bg-text-3'
                    }`}
                  />
                  <span>{env}</span>
                  <span className="opacity-75 text-[10px]">v{envData?.version || 1}</span>
                  {envData?.requireApproval && <Lock size={10} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {feedback && (
        <NoticeBanner variant={feedback.type === 'error' ? 'danger' : 'success'} onDismiss={() => setFeedback(null)}>
          {feedback.msg}
        </NoticeBanner>
      )}

      {requiresApproval && (
        <NoticeBanner
          variant="warning"
          action={
            <Link to={`/p/${projectKey}/approvals`} className="font-mono text-xs underline">
              Approval Queue →
            </Link>
          }
        >
          <strong>Approval Policy Active:</strong> Updates to <strong>{activeEnv}</strong> are queued for peer review before taking effect.
        </NoticeBanner>
      )}

      {conflictData && (
        <NoticeBanner
          variant="warning"
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                refetch();
                setConflictData(null);
              }}
            >
              Reload Latest State
            </Button>
          }
        >
          <strong>Version Conflict (409):</strong> Configuration was updated concurrently to v{conflictData.currentVersion}. Reload before retrying.
        </NoticeBanner>
      )}

      <div className="flex items-center gap-6 text-xs font-medium text-text-2 border-b border-border overflow-x-auto">
        {(
          [
            { id: 'targeting', label: 'Targeting & Rollout' },
            { id: 'variants', label: `Variants (${variants.length})` },
            { id: 'history', label: 'Revisions & Diffs' },
            { id: 'schedules', label: 'Schedules' },
            { id: 'guardrails', label: 'Guardrails' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`whitespace-nowrap pb-2.5 border-b-2 transition-colors ${
              activeTab === tab.id ? 'text-accent border-accent font-semibold' : 'border-transparent hover:text-text-1'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'targeting' && draftConfig && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-5">
            <div className="bg-bg-1 border border-border rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-text-1">Environment Kill Switch ({activeEnv})</h2>
                  <p className="text-xs text-text-2 mt-0.5">
                    {draftEnabled
                      ? `Evaluating ordered targeting rules and fallthrough cohort for ${activeEnv}.`
                      : `Circuit broken: 100% of ${activeEnv} evaluations serve offVariant immediately.`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {currentEnvState.enabled && role === 'owner' && (
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        setEmergencyReason('');
                        setIsEmergencyModalOpen(true);
                      }}
                      className="gap-1.5"
                    >
                      <ShieldAlert size={13} />
                      <span>Emergency Kill Switch</span>
                    </Button>
                  )}
                  <SwitchToggle
                    checked={draftEnabled}
                    tone={activeEnv === 'production' ? 'production' : 'standard'}
                    ariaLabel="Master environment toggle"
                    showLabel
                    onChange={() => {
                      setDraftEnabled(!draftEnabled);
                      setIsDirty(true);
                    }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border text-xs">
                <label htmlFor="off-variant-select" className="text-text-2">When disabled (OFF), serve:</label>
                <select
                  id="off-variant-select"
                  aria-label="Off variant"
                  value={offVariantKey}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftConfig({ ...draftConfig, offVariation: val, offVariant: val } as FlagEnvironmentConfigState);
                    setIsDirty(true);
                  }}
                  className="h-8 px-2.5 bg-bg-2 border border-border rounded-md text-xs font-mono text-text-1"
                >
                  {variants.map((v) => (
                    <option key={v.key} value={v.key}>
                      {v.key} ({JSON.stringify(v.value)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <TargetingRulesEditor
              rules={draftConfig.rules || []}
              variants={variants}
              segments={segments}
              onChange={(nextRules) => {
                setDraftConfig({ ...draftConfig, rules: nextRules });
                setIsDirty(true);
              }}
            />

            <RolloutEditor
              fallthrough={draftConfig.fallthrough}
              variants={variants}
              onChange={(nextFallthrough) => {
                setDraftConfig({ ...draftConfig, fallthrough: nextFallthrough });
                setIsDirty(true);
              }}
            />
          </div>

          <div className="lg:col-span-5 lg:sticky lg:top-6 bg-bg-1 border border-border rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
              <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-text-2">
                Test Context ({activeEnv})
              </h2>
              <Badge variant="accent">eval-core</Badge>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-xs text-text-2 leading-normal">
                Simulate evaluation against the saved <strong>{activeEnv}</strong> configuration using real SHA-256 bucketing.
              </p>

              <textarea
                aria-label="Evaluation context JSON"
                value={testContextInput}
                onChange={(e) => setTestContextInput(e.target.value)}
                rows={6}
                className="w-full p-3 bg-bg-2 border border-border rounded-md font-mono text-xs text-text-1 focus:outline-none focus:border-accent"
              />

              <Button
                variant="primary"
                size="sm"
                className="w-full gap-1.5"
                onClick={handleTestContext}
                loading={testLoading}
              >
                <Play size={12} aria-hidden="true" />
                <span>Evaluate Context</span>
              </Button>

              {testResult && (
                <div className="p-3 rounded-md bg-bg-2 border border-border space-y-1.5 text-xs font-mono">
                  {!testResult.ok ? (
                    <p className="text-danger">{testResult.error}</p>
                  ) : (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-text-3">Variant:</span>
                        <span className="text-accent font-semibold">
                          {testResult.result.variant || 'default'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-text-3">Value:</span>
                        <span className="text-success font-semibold">
                          {JSON.stringify(testResult.result.value)}
                        </span>
                      </div>
                      <div className="pt-1.5 border-t border-border text-text-3 text-[11px]">
                        Reason: {testResult.result.reason?.kind}{' '}
                        {testResult.result.reason?.ruleId ? `(${testResult.result.reason.ruleId})` : ''}
                        {testResult.result.reason?.error ? ` [${testResult.result.reason.error}]` : ''}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'variants' && (
        <FlagVariantsTab
          kind={flag.kind}
          variants={variants}
          editingVariants={editingVariants}
          variantsDirty={variantsDirty}
          isSaving={saveVariantsMutation.isPending}
          onChangeVariants={(next) => {
            setEditingVariants(next);
            setVariantsDirty(true);
          }}
          onReset={() => {
            setEditingVariants(
              variants.map((v) => ({
                key: v.key,
                valueText: flag.kind === 'json' ? JSON.stringify(v.value) : String(v.value),
              }))
            );
            setVariantsDirty(false);
          }}
          onSave={() => saveVariantsMutation.mutate()}
        />
      )}

      {activeTab === 'history' && (
        <FlagHistoryTab
          activeEnv={activeEnv}
          currentVersion={currentEnvState.version}
          requiresApproval={requiresApproval}
          revisions={revisionsQuery.data?.items || []}
          isLoading={revisionsQuery.isLoading}
          error={revisionsQuery.isError ? revisionsQuery.error : null}
          onRetry={() => revisionsQuery.refetch()}
          onRequestRestore={(version) => setRestoreTargetVersion(version)}
        />
      )}

      {activeTab === 'schedules' && (
        <FlagSchedulesTab
          projectKey={projectKey}
          activeEnv={activeEnv}
          schedules={flagSchedules}
          isLoading={schedulesQuery.isLoading}
          error={schedulesQuery.isError ? schedulesQuery.error : null}
          onRetry={() => schedulesQuery.refetch()}
        />
      )}

      {activeTab === 'guardrails' && (
        <FlagGuardrailsTab
          projectKey={projectKey}
          activeEnv={activeEnv}
          guardrails={flagGuardrails}
          isLoading={guardrailsQuery.isLoading}
          error={guardrailsQuery.isError ? guardrailsQuery.error : null}
          onRetry={() => guardrailsQuery.refetch()}
        />
      )}

      {isDirty && draftConfig && (
        <div className="fixed bottom-5 right-5 left-5 lg:left-[260px] max-w-4xl mx-auto bg-bg-1 border border-accent/50 rounded-lg px-4 py-3 shadow-2xl flex items-center justify-between z-40">
          <div className="flex items-center gap-2.5 text-xs text-text-1">
            <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
            <span>
              Uncommitted draft changes in <strong className="capitalize font-mono text-accent">{activeEnv}</strong>.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraftEnabled(currentEnvState.enabled);
                setDraftConfig(structuredClone(currentEnvState.config));
                setIsDirty(false);
              }}
            >
              Discard
            </Button>
            <Button variant="primary" size="sm" onClick={() => setIsReviewModalOpen(true)}>
              {requiresApproval ? 'Review & Request Approval' : 'Review & Commit'}
            </Button>
          </div>
        </div>
      )}

      <Modal
        isOpen={isReviewModalOpen}
        onClose={() => setIsReviewModalOpen(false)}
        title={requiresApproval ? `Request Approval for ${activeEnv}` : `Commit Changes to ${activeEnv}`}
        description="Inspect configuration diff before submitting."
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <DiffViewer
            leftLabel={`// Current Live v${currentEnvState.version}`}
            leftState={{ enabled: currentEnvState.enabled, config: currentEnvState.config }}
            rightLabel="// Proposed Next State"
            rightState={{ enabled: draftEnabled, config: draftConfig }}
          />

          <div>
            <label htmlFor="flag-save-comment" className="text-xs text-text-2 block mb-1">
              Change Comment {(activeEnv === 'production' || requiresApproval) && <span className="text-danger">*</span>}
            </label>
            <input
              id="flag-save-comment"
              type="text"
              value={saveComment}
              onChange={(e) => setSaveComment(e.target.value)}
              placeholder="e.g. Ramp to 25% rollout after canary verification"
              className="w-full h-8 px-2.5 bg-bg-2 border border-border rounded-md text-xs text-text-1 focus:outline-none focus:border-accent"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button variant="ghost" onClick={() => setIsReviewModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={saveMutation.isPending}
              onClick={() => {
                if ((activeEnv === 'production' || requiresApproval) && !saveComment.trim()) {
                  setFeedback({ type: 'error', msg: 'A change comment is required for production updates.' });
                  return;
                }
                if (!draftConfig) return;
                saveMutation.mutate({
                  expectedVersion: currentEnvState.version,
                  enabled: draftEnabled,
                  config: draftConfig,
                  comment: saveComment.trim() || undefined,
                });
              }}
            >
              {requiresApproval ? 'Submit Approval Request' : 'Commit Changes'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={isEmergencyModalOpen}
        onClose={() => setIsEmergencyModalOpen(false)}
        title={`Emergency Kill Switch (${activeEnv})`}
        description="Immediately disables this flag in this environment, bypassing peer approval if enabled. Restricted to organization owners and permanently audited."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (emergencyReason.trim().length < 5) {
              setFeedback({ type: 'error', msg: 'Please provide an incident reason (at least 5 characters).' });
              return;
            }
            emergencyDisableMutation.mutate(emergencyReason.trim());
          }}
          className="space-y-4"
        >
          <NoticeBanner variant="danger">
            Disabling <strong className="font-mono">{flag.key}</strong> in{' '}
            <strong className="font-mono">{activeEnv}</strong> immediately reverts connected SDKs to{' '}
            <span className="font-mono">{offVariantKey}</span>. Existing targeting rules and rollouts are preserved untouched.
          </NoticeBanner>

          <div>
            <label htmlFor="emergency-disable-reason" className="block text-xs font-medium text-text-2 mb-1">
              Incident / Break-Glass Reason (min 5 characters) <span className="text-danger">*</span>
            </label>
            <input
              id="emergency-disable-reason"
              type="text"
              required
              minLength={5}
              maxLength={200}
              value={emergencyReason}
              onChange={(e) => setEmergencyReason(e.target.value)}
              placeholder="e.g. Incident INC-842: checkout conversion drop detected"
              className="w-full h-8 px-2.5 bg-bg-2 border border-border rounded-md text-xs text-text-1 focus:outline-none focus:border-accent"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setIsEmergencyModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={emergencyDisableMutation.isPending}>
              Confirm Emergency Disable
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={restoreTargetVersion !== null}
        onClose={() => setRestoreTargetVersion(null)}
        title={`Restore Revision v${restoreTargetVersion}`}
        description="Restores both the enabled/disabled state and targeting configuration from this revision."
      >
        <div className="space-y-4 text-xs text-text-2">
          <p>
            {requiresApproval
              ? `Environment '${activeEnv}' requires approval. This will submit a new approval request restoring v${restoreTargetVersion}.`
              : `This will commit a new configuration version restoring v${restoreTargetVersion} in ${activeEnv}.`}
          </p>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button variant="ghost" onClick={() => setRestoreTargetVersion(null)}>Cancel</Button>
            <Button variant="primary" onClick={confirmRestore}>
              {requiresApproval ? 'Submit Restore Approval' : 'Restore Revision'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
