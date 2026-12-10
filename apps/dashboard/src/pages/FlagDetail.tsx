import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
  Play,
  RotateCcw,
  Lock,
  Clock,
  ShieldAlert,
} from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';
import { SwitchToggle } from '../components/ui/SwitchToggle.js';
import { DiffViewer } from '../components/ui/DiffViewer.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';

export const FlagDetailPage: React.FC = () => {
  const { projectKey = 'my-first-project', flagKey } = useParams();
  const queryClient = useQueryClient();

  const [activeEnv, setActiveEnv] = useState<'development' | 'staging' | 'production'>('production');
  const [activeTab, setActiveTab] = useState<'targeting' | 'variants' | 'history' | 'schedules' | 'guardrails'>('targeting');

  const [draftEnabled, setDraftEnabled] = useState(false);
  const [draftConfig, setDraftConfig] = useState<any>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [saveComment, setSaveComment] = useState('');
  const [conflictData, setConflictData] = useState<any>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);

  const [restoreTargetVersion, setRestoreTargetVersion] = useState<number | null>(null);
  const [editingVariants, setEditingVariants] = useState<Array<{ key: string; valueText: string }>>([]);
  const [variantsDirty, setVariantsDirty] = useState(false);

  const [testContextInput, setTestContextInput] = useState(
    '{\n  "key": "user-123",\n  "plan": "pro",\n  "country": "IN"\n}'
  );
  const [testResult, setTestResult] = useState<any>(null);
  const [testLoading, setTestLoading] = useState(false);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['flag', projectKey, flagKey],
    queryFn: () => apiRequest<any>(`/api/projects/${projectKey}/flags/${flagKey}`),
  });

  const { data: segmentsData } = useQuery({
    queryKey: ['segments', projectKey],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/segments`),
  });

  const { data: revisionsData, refetch: refetchRevisions } = useQuery({
    queryKey: ['revisions', projectKey, flagKey, activeEnv],
    queryFn: () =>
      apiRequest<{ items: any[]; nextCursor: string | null }>(
        `/api/projects/${projectKey}/flags/${flagKey}/environments/${activeEnv}/revisions`
      ),
    enabled: activeTab === 'history',
  });

  const { data: flagSchedulesData } = useQuery({
    queryKey: ['schedules', projectKey, flagKey, activeEnv],
    queryFn: () =>
      apiRequest<{ items: any[] }>(
        `/api/projects/${projectKey}/schedules?flagKey=${flagKey}&envKey=${activeEnv}`
      ),
    enabled: activeTab === 'schedules',
  });

  const { data: flagGuardrailsData } = useQuery({
    queryKey: ['guardrails', projectKey, activeEnv],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/guardrails?envKey=${activeEnv}`),
    enabled: activeTab === 'guardrails',
  });

  const flag = data?.flag;
  const currentEnvState = data?.environments?.[activeEnv];
  const segments = segmentsData?.items || [];

  useEffect(() => {
    if (currentEnvState) {
      setDraftEnabled(currentEnvState.enabled);
      setDraftConfig(JSON.parse(JSON.stringify(currentEnvState.config)));
      setIsDirty(false);
      setConflictData(null);
    }
  }, [currentEnvState, activeEnv]);

  useEffect(() => {
    if (flag?.variants) {
      setEditingVariants(
        (flag.variants as any[]).map((v) => ({
          key: v.key,
          valueText: flag.kind === 'json' ? JSON.stringify(v.value) : String(v.value),
        }))
      );
      setVariantsDirty(false);
    }
  }, [flag]);

  const requiresApproval = Boolean(currentEnvState?.requireApproval);

  const saveMutation = useMutation({
    mutationFn: async (payload: { expectedVersion: number; enabled: boolean; config: any; comment?: string }) => {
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
    onError: (err: any) => {
      if (err.status === 409 || err.code === 'VERSION_CONFLICT') {
        setConflictData(err.details || { currentVersion: err.currentVersion });
        setIsReviewModalOpen(false);
      } else {
        setFeedback({ type: 'error', msg: err.message || 'Failed to save configuration' });
      }
    },
  });

  const saveVariantsMutation = useMutation({
    mutationFn: async () => {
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
    onError: (err: any) => {
      setFeedback({ type: 'error', msg: err.message || 'Failed to update variants' });
    },
  });

  const handleTestContext = async () => {
    setTestLoading(true);
    try {
      const parsedContext = JSON.parse(testContextInput);
      const res = await apiRequest(
        `/api/projects/${projectKey}/flags/${flagKey}/environments/${activeEnv}/test`,
        {
          method: 'POST',
          body: JSON.stringify({ context: parsedContext }),
        }
      );
      setTestResult(res);
    } catch (err: any) {
      setTestResult({ error: err.message || 'Invalid JSON context' });
    } finally {
      setTestLoading(false);
    }
  };

  const confirmRestore = async () => {
    if (!restoreTargetVersion) return;
    try {
      if (requiresApproval) {
        const rev = await apiRequest<any>(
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
        await refetchRevisions();
        setActiveTab('targeting');
      }
    } catch (err: any) {
      setFeedback({ type: 'error', msg: err.message || 'Restore failed' });
    } finally {
      setRestoreTargetVersion(null);
    }
  };

  const handleAddRule = () => {
    const newRule = {
      id: `rule_${Date.now()}`,
      name: `Rule ${(draftConfig?.rules?.length || 0) + 1}`,
      enabled: true,
      clauses: [{ attribute: 'email', operator: 'endsWith', values: ['@company.com'] }],
      serve: { type: 'variant', variant: flag.variants[0]?.key || 'true' },
    };
    setDraftConfig({
      ...draftConfig,
      rules: [...(draftConfig.rules || []), newRule],
    });
    setIsDirty(true);
  };

  const handleRemoveRule = (ruleIndex: number) => {
    const nextRules = draftConfig.rules.filter((_: any, i: number) => i !== ruleIndex);
    setDraftConfig({ ...draftConfig, rules: nextRules });
    setIsDirty(true);
  };

  const handleMoveRule = (ruleIndex: number, direction: 'up' | 'down') => {
    const nextRules = [...draftConfig.rules];
    const targetIndex = direction === 'up' ? ruleIndex - 1 : ruleIndex + 1;
    if (targetIndex < 0 || targetIndex >= nextRules.length) return;
    const temp = nextRules[ruleIndex];
    nextRules[ruleIndex] = nextRules[targetIndex];
    nextRules[targetIndex] = temp;
    setDraftConfig({ ...draftConfig, rules: nextRules });
    setIsDirty(true);
  };

  if (isLoading || !flag) {
    return <div className="p-12 text-center text-xs font-mono text-text-3">Loading flag configuration...</div>;
  }

  const variants = (flag.variants as any[]) || [];
  const flagGuardrails = (flagGuardrailsData?.items || []).filter((g: any) => g.flagKey === flagKey);
  const flagSchedules = flagSchedulesData?.items || [];

  return (
    <div className="space-y-5 pb-24">
      {/* Header + Environment Track Selector */}
      <div className="space-y-3 border-b border-border pb-4">
        <Link
          to={`/p/${projectKey}/flags`}
          className="inline-flex items-center gap-1.5 text-xs font-mono text-text-3 hover:text-text-1 transition"
        >
          <ArrowLeft size={13} /> Feature Flags
        </Link>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-semibold tracking-tight text-text-1">{flag.name}</h1>
              <Badge variant="steel" className="capitalize">{flag.kind}</Badge>
              {flag.archivedAt && <Badge variant="warning">Archived</Badge>}
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-text-3 font-mono">
              <span className="text-text-2">{flag.key}</span>
              <span>•</span>
              <span>salt:{flag.salt}</span>
              {flag.description && <span className="text-text-2 font-sans">• {flag.description}</span>}
            </div>
          </div>

          {/* Environment Pill Switcher */}
          <div className="inline-flex items-center bg-bg-1 border border-border rounded-md p-1 overflow-x-auto">
            {(['development', 'staging', 'production'] as const).map((env) => {
              const envData = data.environments?.[env];
              const isSelected = activeEnv === env;
              return (
                <button
                  key={env}
                  type="button"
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
                  {envData?.requireApproval && <Lock size={10} />}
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

      {/* Workbench Tabs */}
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

      {/* TAB 1: TARGETING & ROLLOUTS WORKBENCH */}
      {activeTab === 'targeting' && draftConfig && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-5">
            {/* Master Kill Switch */}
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

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border text-xs">
                <span className="text-text-2">When disabled (OFF), serve:</span>
                <select
                  aria-label="Off variant"
                  value={draftConfig.offVariant}
                  onChange={(e) => {
                    setDraftConfig({ ...draftConfig, offVariant: e.target.value });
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

            {/* Ordered Targeting Rules Pipeline */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-text-1">Ordered Targeting Rules</h2>
                  <p className="text-[11px] text-text-3">Evaluated top-to-bottom; first matching rule wins.</p>
                </div>
                <Button variant="secondary" size="sm" onClick={handleAddRule} className="gap-1">
                  <Plus size={13} /> Add Rule
                </Button>
              </div>

              {draftConfig.rules.length === 0 ? (
                <div className="p-6 bg-bg-1 border border-border rounded-lg text-center text-xs text-text-3">
                  No targeting rules defined. All requests evaluate the default fallthrough policy below.
                </div>
              ) : (
                <div className="space-y-3">
                  {draftConfig.rules.map((rule: any, ruleIdx: number) => (
                    <div key={rule.id} className="bg-bg-1 border border-border rounded-lg overflow-hidden">
                      <div className="px-4 py-2.5 bg-bg-2/50 border-b border-border flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="px-1.5 py-0.5 rounded bg-bg-1 text-accent font-mono text-[10px] border border-border">
                            #{ruleIdx + 1}
                          </span>
                          <input
                            type="text"
                            value={rule.name || ''}
                            onChange={(e) => {
                              const next = [...draftConfig.rules];
                              next[ruleIdx].name = e.target.value;
                              setDraftConfig({ ...draftConfig, rules: next });
                              setIsDirty(true);
                            }}
                            className="bg-transparent text-xs font-semibold text-text-1 focus:outline-none border-b border-transparent focus:border-accent flex-1 min-w-0"
                            placeholder="Rule description"
                          />
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleMoveRule(ruleIdx, 'up')}
                            disabled={ruleIdx === 0}
                            className="p-1 text-text-3 hover:text-text-1 disabled:opacity-30"
                            aria-label="Move rule up"
                          >
                            <ChevronUp size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveRule(ruleIdx, 'down')}
                            disabled={ruleIdx === draftConfig.rules.length - 1}
                            className="p-1 text-text-3 hover:text-text-1 disabled:opacity-30"
                            aria-label="Move rule down"
                          >
                            <ChevronDown size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveRule(ruleIdx)}
                            className="p-1 text-text-3 hover:text-danger ml-1"
                            aria-label="Remove rule"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      <div className="p-4 space-y-2.5">
                        {rule.clauses.map((clause: any, clauseIdx: number) => {
                          const isSegmentOp = clause.operator === 'segmentMatch' || clause.operator === 'segmentNotMatch';
                          return (
                            <div key={clauseIdx} className="flex flex-wrap sm:flex-nowrap items-center gap-2 text-xs">
                              {isSegmentOp ? (
                                <span className="w-full sm:w-1/3 h-7 px-2 bg-bg-2/70 border border-border rounded font-mono text-text-3 flex items-center">
                                  segment
                                </span>
                              ) : (
                                <input
                                  type="text"
                                  value={clause.attribute}
                                  onChange={(e) => {
                                    const next = [...draftConfig.rules];
                                    next[ruleIdx].clauses[clauseIdx].attribute = e.target.value;
                                    setDraftConfig({ ...draftConfig, rules: next });
                                    setIsDirty(true);
                                  }}
                                  placeholder="attribute (e.g. plan, email)"
                                  className="w-full sm:w-1/3 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1"
                                />
                              )}

                              <select
                                value={clause.operator}
                                onChange={(e) => {
                                  const next = [...draftConfig.rules];
                                  const op = e.target.value;
                                  next[ruleIdx].clauses[clauseIdx].operator = op;
                                  if (op === 'segmentMatch' || op === 'segmentNotMatch') {
                                    next[ruleIdx].clauses[clauseIdx].attribute = 'segment';
                                    next[ruleIdx].clauses[clauseIdx].values = segments[0] ? [segments[0].key] : [];
                                  }
                                  setDraftConfig({ ...draftConfig, rules: next });
                                  setIsDirty(true);
                                }}
                                className="h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-2 text-[11px]"
                              >
                                <option value="eq">is (eq)</option>
                                <option value="neq">is not (neq)</option>
                                <option value="in">is one of (in)</option>
                                <option value="notIn">is not one of (notIn)</option>
                                <option value="contains">contains</option>
                                <option value="startsWith">starts with</option>
                                <option value="endsWith">ends with</option>
                                <option value="gt">&gt;</option>
                                <option value="gte">&gt;=</option>
                                <option value="lt">&lt;</option>
                                <option value="lte">&lt;=</option>
                                <option value="exists">exists</option>
                                <option value="segmentMatch">in segment</option>
                                <option value="segmentNotMatch">not in segment</option>
                              </select>

                              {isSegmentOp ? (
                                <select
                                  value={clause.values?.[0] || ''}
                                  onChange={(e) => {
                                    const next = [...draftConfig.rules];
                                    next[ruleIdx].clauses[clauseIdx].values = e.target.value ? [e.target.value] : [];
                                    setDraftConfig({ ...draftConfig, rules: next });
                                    setIsDirty(true);
                                  }}
                                  className="flex-1 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1"
                                >
                                  <option value="">Select a segment...</option>
                                  {segments.map((s: any) => (
                                    <option key={s.key} value={s.key}>
                                      {s.name} ({s.key})
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type="text"
                                  value={Array.isArray(clause.values) ? clause.values.join(', ') : clause.values}
                                  onChange={(e) => {
                                    const next = [...draftConfig.rules];
                                    const raw = e.target.value;
                                    next[ruleIdx].clauses[clauseIdx].values = raw.includes(',')
                                      ? raw.split(',').map((s) => s.trim())
                                      : [raw];
                                    setDraftConfig({ ...draftConfig, rules: next });
                                    setIsDirty(true);
                                  }}
                                  placeholder="values (comma-separated for in)"
                                  className="flex-1 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1"
                                />
                              )}
                            </div>
                          );
                        })}

                        <div className="flex items-center justify-between pt-2.5 border-t border-border text-xs">
                          <span className="text-text-3 font-mono text-[11px]">SERVE VARIANT</span>
                          <select
                            value={rule.serve.variant || ''}
                            onChange={(e) => {
                              const next = [...draftConfig.rules];
                              next[ruleIdx].serve = { type: 'variant', variant: e.target.value };
                              setDraftConfig({ ...draftConfig, rules: next });
                              setIsDirty(true);
                            }}
                            className="h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1"
                          >
                            {variants.map((v) => (
                              <option key={v.key} value={v.key}>
                                {v.key}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Default Fallthrough Rule */}
            <div className="bg-bg-1 border border-border rounded-lg p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-text-1">Default Rule (Fallthrough)</h2>
                  <p className="text-xs text-text-3 mt-0.5">Applied deterministically when no targeting rule matches.</p>
                </div>
                <select
                  aria-label="Fallthrough strategy"
                  value={draftConfig.fallthrough?.type || 'variant'}
                  onChange={(e) => {
                    const type = e.target.value as 'variant' | 'rollout';
                    if (type === 'variant') {
                      setDraftConfig({
                        ...draftConfig,
                        fallthrough: { type: 'variant', variant: variants[0]?.key || 'false' },
                      });
                    } else {
                      const first = variants[0]?.key || 'true';
                      const rest = variants.slice(1);
                      const split =
                        rest.length > 0
                          ? [
                              { variant: first, weight: 5000 },
                              ...rest.map((v, idx) => ({
                                variant: v.key,
                                weight:
                                  idx === rest.length - 1
                                    ? 5000 - (rest.length - 1) * Math.floor(5000 / rest.length)
                                    : Math.floor(5000 / rest.length),
                              })),
                            ]
                          : [{ variant: first, weight: 10000 }];
                      setDraftConfig({
                        ...draftConfig,
                        fallthrough: {
                          type: 'rollout',
                          bucketBy: 'key',
                          variations: split,
                        },
                      });
                    }
                    setIsDirty(true);
                  }}
                  className="h-8 px-2.5 bg-bg-2 border border-border rounded-md text-xs font-mono text-text-1"
                >
                  <option value="variant">Single Variant</option>
                  <option value="rollout">Percentage Rollout</option>
                </select>
              </div>

              {draftConfig.fallthrough?.type === 'variant' ? (
                <div className="flex items-center justify-between text-xs pt-2 border-t border-border">
                  <span className="text-text-2">Serve variant:</span>
                  <select
                    value={draftConfig.fallthrough.variant}
                    onChange={(e) => {
                      setDraftConfig({
                        ...draftConfig,
                        fallthrough: { type: 'variant', variant: e.target.value },
                      });
                      setIsDirty(true);
                    }}
                    className="h-8 px-2.5 bg-bg-2 border border-border rounded-md text-xs font-mono text-text-1"
                  >
                    {variants.map((v) => (
                      <option key={v.key} value={v.key}>
                        {v.key}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-3 pt-2 border-t border-border">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-text-2">Bucket by attribute:</span>
                    <input
                      type="text"
                      value={draftConfig.fallthrough.bucketBy || 'key'}
                      onChange={(e) => {
                        setDraftConfig({
                          ...draftConfig,
                          fallthrough: { ...draftConfig.fallthrough, bucketBy: e.target.value || 'key' },
                        });
                        setIsDirty(true);
                      }}
                      className="w-36 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-xs text-text-1"
                    />
                  </div>

                  {/* Stacked Allocation Bar */}
                  <div className="h-3 w-full rounded overflow-hidden flex bg-bg-2 border border-border">
                    {draftConfig.fallthrough.variations.map((v: any, idx: number) => {
                      const colors = ['bg-accent', 'bg-steel', 'bg-success', 'bg-copper'];
                      return (
                        <div
                          key={v.variant}
                          className={colors[idx % colors.length]}
                          style={{ width: `${Math.max(0, v.weight / 100)}%` }}
                          title={`${v.variant}: ${(v.weight / 100).toFixed(0)}%`}
                        />
                      );
                    })}
                  </div>

                  {draftConfig.fallthrough.variations.map((v: any, vIdx: number) => (
                    <div key={v.variant} className="flex items-center justify-between text-xs">
                      <span className="font-mono text-text-1">{v.variant}</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          value={(v.weight / 100).toFixed(0)}
                          onChange={(e) => {
                            const newWeight = Math.round(Number(e.target.value) * 100);
                            const next = { ...draftConfig };
                            next.fallthrough.variations[vIdx].weight = newWeight;
                            setDraftConfig(next);
                            setIsDirty(true);
                          }}
                          className="w-16 h-7 px-2 bg-bg-2 border border-border rounded text-right font-mono text-xs text-text-1"
                          min="0"
                          max="100"
                        />
                        <span className="text-text-3 font-mono">%</span>
                      </div>
                    </div>
                  ))}
                  {(() => {
                    const totalBp = draftConfig.fallthrough.variations.reduce(
                      (sum: number, v: any) => sum + v.weight,
                      0
                    );
                    return (
                      <p className={`text-[11px] font-mono ${totalBp === 10000 ? 'text-text-3' : 'text-danger'}`}>
                        Allocation total: {totalBp} / 10000 basis points ({(totalBp / 100).toFixed(0)}%)
                      </p>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>

          {/* Right 5 Cols: Live Sticky Context Evaluator Rail */}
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
                <Play size={12} />
                <span>Evaluate Context</span>
              </Button>

              {testResult && (
                <div className="p-3 rounded-md bg-bg-2 border border-border space-y-1.5 text-xs font-mono">
                  {testResult.error ? (
                    <p className="text-danger">{testResult.error}</p>
                  ) : (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-text-3">Variant:</span>
                        <span className="text-accent font-semibold">{testResult.variant || 'default'}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-text-3">Value:</span>
                        <span className="text-success font-semibold">{JSON.stringify(testResult.value)}</span>
                      </div>
                      <div className="pt-1.5 border-t border-border text-text-3 text-[11px]">
                        Reason: {testResult.reason?.kind}{' '}
                        {testResult.reason?.ruleId ? `(${testResult.reason.ruleId})` : ''}
                        {testResult.reason?.error ? ` [${testResult.reason.error}]` : ''}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: VARIATIONS EDITOR */}
      {activeTab === 'variants' && (
        <div className="bg-bg-1 border border-border rounded-lg p-5 space-y-4 max-w-3xl">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-text-1">Flag Variants</h2>
              <p className="text-xs text-text-3 mt-0.5">
                {flag.kind === 'boolean'
                  ? 'Boolean flags define fixed true/false variants.'
                  : 'Variants actively referenced by rules or rollouts cannot be removed.'}
              </p>
            </div>
            {flag.kind !== 'boolean' && (
              <Button
                variant="secondary"
                size="sm"
                className="gap-1"
                onClick={() => {
                  setEditingVariants([
                    ...editingVariants,
                    { key: `variant-${editingVariants.length + 1}`, valueText: flag.kind === 'number' ? '0' : '""' },
                  ]);
                  setVariantsDirty(true);
                }}
              >
                <Plus size={13} /> Add Variant
              </Button>
            )}
          </div>

          <div className="space-y-2.5">
            {editingVariants.map((v, idx) => (
              <div key={idx} className="flex items-center gap-3 text-xs">
                <input
                  type="text"
                  disabled={flag.kind === 'boolean'}
                  value={v.key}
                  onChange={(e) => {
                    const next = [...editingVariants];
                    next[idx]!.key = e.target.value;
                    setEditingVariants(next);
                    setVariantsDirty(true);
                  }}
                  className="w-44 h-8 px-2.5 bg-bg-2 border border-border rounded-md font-mono text-accent disabled:opacity-60"
                />
                <input
                  type="text"
                  disabled={flag.kind === 'boolean'}
                  value={v.valueText}
                  onChange={(e) => {
                    const next = [...editingVariants];
                    next[idx]!.valueText = e.target.value;
                    setEditingVariants(next);
                    setVariantsDirty(true);
                  }}
                  className="flex-1 h-8 px-2.5 bg-bg-2 border border-border rounded-md font-mono text-text-1 disabled:opacity-60"
                />
                {flag.kind !== 'boolean' && (
                  <button
                    type="button"
                    disabled={editingVariants.length <= 2}
                    onClick={() => {
                      setEditingVariants(editingVariants.filter((_, i) => i !== idx));
                      setVariantsDirty(true);
                    }}
                    className="p-1.5 text-text-3 hover:text-danger disabled:opacity-30"
                    title="Remove variant"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>

          {variantsDirty && (
            <div className="pt-3 border-t border-border flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingVariants(
                    variants.map((v) => ({
                      key: v.key,
                      valueText: flag.kind === 'json' ? JSON.stringify(v.value) : String(v.value),
                    }))
                  );
                  setVariantsDirty(false);
                }}
              >
                Reset
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={saveVariantsMutation.isPending}
                onClick={() => saveVariantsMutation.mutate()}
              >
                Save Variants
              </Button>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: REVISIONS & DIFFS */}
      {activeTab === 'history' && (
        <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
            <h2 className="text-xs font-mono uppercase tracking-wider font-semibold text-text-2">
              Configuration Revisions
            </h2>
            <span className="text-xs text-text-3 font-mono">Environment: {activeEnv}</span>
          </div>

          <div className="divide-y divide-border text-xs">
            {(revisionsData?.items || []).map((rev: any) => (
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

                  {rev.version !== currentEnvState?.version && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => setRestoreTargetVersion(rev.version)}
                    >
                      <RotateCcw size={13} />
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
        </div>
      )}

      {/* TAB 4: FLAG SCHEDULES */}
      {activeTab === 'schedules' && (
        <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock size={14} className="text-accent" />
              <h2 className="text-xs font-mono uppercase tracking-wider font-semibold text-text-2">
                Scheduled Changes ({activeEnv})
              </h2>
            </div>
            <Link to={`/p/${projectKey}/schedules`}>
              <Button variant="secondary" size="sm">Manage Schedules →</Button>
            </Link>
          </div>
          {flagSchedules.length === 0 ? (
            <div className="p-8 text-center text-xs text-text-3">
              No scheduled changes for this flag in {activeEnv}.
            </div>
          ) : (
            <div className="divide-y divide-border text-xs">
              {flagSchedules.map((s: any) => (
                <div key={s.id} className="p-4 flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant={s.status === 'completed' ? 'success' : s.status === 'pending' ? 'warning' : 'danger'}>
                        {s.status}
                      </Badge>
                      <span className="font-mono text-text-1">
                        Set {s.proposedEnabled ? 'ENABLED' : 'DISABLED'}
                      </span>
                    </div>
                    <p className="text-text-3 font-mono text-[11px] mt-1">
                      Scheduled: {new Date(s.scheduledAt).toLocaleString()} ({s.timezone})
                    </p>
                  </div>
                  {s.appliedVersion && <Badge variant="accent">v{s.appliedVersion}</Badge>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: GUARDRAILS */}
      {activeTab === 'guardrails' && (
        <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert size={14} className="text-accent" />
              <h2 className="text-xs font-mono uppercase tracking-wider font-semibold text-text-2">
                Rollout Guardrails ({activeEnv})
              </h2>
            </div>
            <Link to={`/p/${projectKey}/guardrails`}>
              <Button variant="secondary" size="sm">Configure Guardrails →</Button>
            </Link>
          </div>
          {flagGuardrails.length === 0 ? (
            <div className="p-8 text-center text-xs text-text-3">
              No guardrails configured for this flag in {activeEnv}.
            </div>
          ) : (
            <div className="divide-y divide-border text-xs">
              {flagGuardrails.map((g: any) => (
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
                    Samples: {g.telemetry?.sampleSize ?? 0}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Pinned Save Bar */}
      {isDirty && (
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
                setDraftConfig(JSON.parse(JSON.stringify(currentEnvState.config)));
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

      {/* Review and Save Modal */}
      <Modal
        isOpen={isReviewModalOpen}
        onClose={() => setIsReviewModalOpen(false)}
        title={requiresApproval ? `Request Approval for ${activeEnv}` : `Commit Changes to ${activeEnv}`}
        description="Inspect configuration diff before submitting."
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <DiffViewer
            leftLabel={`// Current Live v${currentEnvState?.version}`}
            leftState={{ enabled: currentEnvState?.enabled, config: currentEnvState?.config }}
            rightLabel="// Proposed Next State"
            rightState={{ enabled: draftEnabled, config: draftConfig }}
          />

          <div>
            <label className="text-xs text-text-2 block mb-1">
              Change Comment {(activeEnv === 'production' || requiresApproval) && <span className="text-danger">*</span>}
            </label>
            <input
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

      {/* Restore Revision Confirmation Modal */}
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
