import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Copy,
  Check,
  AlertTriangle,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
  Play,
  RotateCcw,
  History as HistoryIcon,
} from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';

export const FlagDetailPage: React.FC = () => {
  const { projectKey = 'my-first-project', flagKey } = useParams();
  const queryClient = useQueryClient();

  const [activeEnv, setActiveEnv] = useState<'development' | 'staging' | 'production'>('production');
  const [activeTab, setActiveTab] = useState<'targeting' | 'variations' | 'history'>('targeting');

  // Draft config state
  const [draftEnabled, setDraftEnabled] = useState(false);
  const [draftConfig, setDraftConfig] = useState<any>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [saveComment, setSaveComment] = useState('');
  const [conflictData, setConflictData] = useState<any>(null);

  // Test Context Panel State
  const [testContextInput, setTestContextInput] = useState('{\n  "key": "user-123",\n  "plan": "pro",\n  "country": "IN"\n}');
  const [testResult, setTestResult] = useState<any>(null);
  const [testLoading, setTestLoading] = useState(false);

  // Fetch flag and all environment configs
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['flag', projectKey, flagKey],
    queryFn: () => apiRequest<any>(`/api/projects/${projectKey}/flags/${flagKey}`),
  });

  const flag = data?.flag;
  const currentEnvState = data?.environments?.[activeEnv];

  // Initialize draft when environment or loaded data changes
  useEffect(() => {
    if (currentEnvState) {
      setDraftEnabled(currentEnvState.enabled);
      setDraftConfig(JSON.parse(JSON.stringify(currentEnvState.config)));
      setIsDirty(false);
      setConflictData(null);
    }
  }, [currentEnvState, activeEnv]);

  const saveMutation = useMutation({
    mutationFn: async (payload: { expectedVersion: number; enabled: boolean; config: any; comment?: string }) => {
      return await apiRequest(
        `/api/projects/${projectKey}/flags/${flagKey}/environments/${activeEnv}`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      );
    },
    onSuccess: () => {
      setIsDirty(false);
      setIsReviewModalOpen(false);
      setSaveComment('');
      setConflictData(null);
      queryClient.invalidateQueries({ queryKey: ['flag', projectKey, flagKey] });
    },
    onError: (err: any) => {
      if (err.status === 409 || err.code === 'VERSION_CONFLICT') {
        setConflictData(err.details || { currentVersion: err.currentVersion });
        setIsReviewModalOpen(false);
      } else {
        alert(err.message || 'Failed to save configuration');
      }
    },
  });

  // Revisions query
  const { data: revisionsData, refetch: refetchRevisions } = useQuery({
    queryKey: ['revisions', projectKey, flagKey, activeEnv],
    queryFn: () =>
      apiRequest<{ items: any[] }>(
        `/api/projects/${projectKey}/flags/${flagKey}/environments/${activeEnv}/revisions`
      ),
    enabled: activeTab === 'history',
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

  const handleRestore = async (versionToRestore: number) => {
    if (!confirm(`Restore configuration from revision v${versionToRestore}? This will commit a new version.`)) return;
    try {
      await apiRequest(
        `/api/projects/${projectKey}/flags/${flagKey}/environments/${activeEnv}/restore`,
        {
          method: 'POST',
          body: JSON.stringify({
            expectedVersion: currentEnvState.version,
            fromVersion: versionToRestore,
            comment: `Restored from revision v${versionToRestore}`,
          }),
        }
      );
      await refetch();
      await refetchRevisions();
      setActiveTab('targeting');
    } catch (err: any) {
      alert(`Restore failed: ${err.message}`);
    }
  };

  // Rule management helpers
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
    return <div className="p-12 text-center text-xs text-text-3">Loading flag details...</div>;
  }

  const variants = (flag.variants as any[]) || [];

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Top Breadcrumb & Flag Header */}
      <div className="space-y-3">
        <Link
          to={`/p/${projectKey}/flags`}
          className="inline-flex items-center gap-1.5 text-xs text-text-3 hover:text-text-1 transition"
        >
          <ArrowLeft size={13} /> Back to flags
        </Link>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight text-text-1">{flag.name}</h1>
              <Badge variant="neutral" className="capitalize">
                {flag.kind}
              </Badge>
            </div>
            <div className="flex items-center gap-2 mt-1 text-xs text-text-3 font-mono">
              <span>{flag.key}</span>
              {flag.description && <span className="text-text-2 font-sans">• {flag.description}</span>}
            </div>
          </div>
        </div>
      </div>

      {/* Environment Selector Tabs */}
      <div className="flex items-center border-b border-border">
        {(['development', 'staging', 'production'] as const).map((env) => {
          const envData = data.environments?.[env];
          const isSelected = activeEnv === env;
          return (
            <button
              key={env}
              onClick={() => {
                if (isDirty && !confirm('You have unsaved changes. Discard and switch environment?')) return;
                setActiveEnv(env);
              }}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs font-medium border-b-2 transition-colors capitalize ${
                isSelected
                  ? 'border-accent text-accent'
                  : 'border-transparent text-text-2 hover:text-text-1 hover:border-border-strong'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  envData?.enabled
                    ? env === 'production'
                      ? 'bg-danger'
                      : 'bg-success'
                    : 'bg-text-3'
                }`}
              />
              <span>{env}</span>
              <span className="mono text-[10px] text-text-3">v{envData?.version || 1}</span>
            </button>
          );
        })}
      </div>

      {/* Secondary Navigation Tabs */}
      <div className="flex items-center gap-4 text-xs font-medium text-text-2 border-b border-border/50 pb-2">
        <button
          onClick={() => setActiveTab('targeting')}
          className={`hover:text-text-1 transition ${activeTab === 'targeting' ? 'text-accent' : ''}`}
        >
          Targeting Rules
        </button>
        <button
          onClick={() => setActiveTab('variations')}
          className={`hover:text-text-1 transition ${activeTab === 'variations' ? 'text-accent' : ''}`}
        >
          Variations
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={`hover:text-text-1 transition ${activeTab === 'history' ? 'text-accent' : ''}`}
        >
          History & Audit
        </button>
      </div>

      {/* 409 Conflict Banner */}
      {conflictData && (
        <div className="p-4 rounded-lg bg-warning/10 border border-warning/30 text-warning text-xs space-y-2">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle size={16} />
            <span>Conflict Detected: This flag was modified concurrently by another user (now v{conflictData.currentVersion}).</span>
          </div>
          <p className="text-text-2">Your draft changes are preserved below. Review the latest state or reload.</p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              refetch();
              setConflictData(null);
            }}
          >
            Reload Latest Server State
          </Button>
        </div>
      )}

      {/* TAB 1: TARGETING RULES */}
      {activeTab === 'targeting' && draftConfig && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            {/* Status Card (Kill Switch) */}
            <div className="bg-bg-1 border border-border rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-text-1">Master Environment Toggle</h3>
                  <p className="text-xs text-text-3 mt-0.5">
                    {draftEnabled ? `Flag is active in ${activeEnv}` : `Flag is killed in ${activeEnv}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDraftEnabled(!draftEnabled);
                    setIsDirty(true);
                  }}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                    draftEnabled ? (activeEnv === 'production' ? 'bg-danger' : 'bg-success') : 'bg-neutral-800'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white transition duration-200 ease-in-out ${
                      draftEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Off variation selector */}
              <div className="flex items-center justify-between pt-3 border-t border-border/60 text-xs">
                <span className="text-text-2">When flag is OFF, serve:</span>
                <select
                  value={draftConfig.offVariant}
                  onChange={(e) => {
                    setDraftConfig({ ...draftConfig, offVariant: e.target.value });
                    setIsDirty(true);
                  }}
                  className="h-7 px-2.5 bg-bg-2 border border-border rounded text-xs font-mono text-text-1"
                >
                  {variants.map((v) => (
                    <option key={v.key} value={v.key}>
                      {v.key} ({String(v.value)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Targeting Rules List */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-text-1">Targeting Rules</h3>
                <Button variant="secondary" size="sm" onClick={handleAddRule} className="gap-1">
                  <Plus size={13} /> Add Rule
                </Button>
              </div>

              {draftConfig.rules.length === 0 ? (
                <div className="p-6 bg-bg-1 border border-border rounded-lg text-center text-xs text-text-3">
                  No targeting rules defined. All requests receive the default rule.
                </div>
              ) : (
                <div className="space-y-3">
                  {draftConfig.rules.map((rule: any, ruleIdx: number) => (
                    <div key={rule.id} className="bg-bg-1 border border-border rounded-lg p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded bg-bg-2 text-text-3 font-mono text-xs flex items-center justify-center">
                            {ruleIdx + 1}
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
                            className="bg-transparent text-xs font-medium text-text-1 hover:border-b border-border focus:outline-none"
                            placeholder="Rule name"
                          />
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleMoveRule(ruleIdx, 'up')}
                            disabled={ruleIdx === 0}
                            className="p-1 text-text-3 hover:text-text-1 disabled:opacity-30"
                          >
                            <ChevronUp size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveRule(ruleIdx, 'down')}
                            disabled={ruleIdx === draftConfig.rules.length - 1}
                            className="p-1 text-text-3 hover:text-text-1 disabled:opacity-30"
                          >
                            <ChevronDown size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveRule(ruleIdx)}
                            className="p-1 text-text-3 hover:text-danger ml-2"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      {/* Clauses */}
                      <div className="space-y-2 pt-2 border-t border-border/50">
                        {rule.clauses.map((clause: any, clauseIdx: number) => (
                          <div key={clauseIdx} className="flex items-center gap-2 text-xs">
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
                              className="w-1/3 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1"
                            />
                            <select
                              value={clause.operator}
                              onChange={(e) => {
                                const next = [...draftConfig.rules];
                                next[ruleIdx].clauses[clauseIdx].operator = e.target.value;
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
                            </select>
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
                              placeholder="values"
                              className="flex-1 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1"
                            />
                          </div>
                        ))}
                      </div>

                      {/* Serve action */}
                      <div className="flex items-center justify-between pt-2 border-t border-border/50 text-xs">
                        <span className="text-text-3 font-mono">SERVE</span>
                        <div className="flex items-center gap-2">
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

            {/* Default Rule Card (Fallthrough) */}
            <div className="bg-bg-1 border border-border rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-text-1">Default Rule (Fallthrough)</h3>
                  <p className="text-xs text-text-3 mt-0.5">Applied when no targeting rules match.</p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={draftConfig.fallthrough?.type || 'variant'}
                    onChange={(e) => {
                      const type = e.target.value as 'variant' | 'rollout';
                      if (type === 'variant') {
                        setDraftConfig({
                          ...draftConfig,
                          fallthrough: { type: 'variant', variant: variants[0]?.key || 'false' },
                        });
                      } else {
                        setDraftConfig({
                          ...draftConfig,
                          fallthrough: {
                            type: 'rollout',
                            bucketBy: 'key',
                            variations: [
                              { variant: variants[0]?.key || 'true', weight: 5000 },
                              { variant: variants[1]?.key || 'false', weight: 5000 },
                            ],
                          },
                        });
                      }
                      setIsDirty(true);
                    }}
                    className="h-7 px-2 bg-bg-2 border border-border rounded text-xs font-mono text-text-2"
                  >
                    <option value="variant">Single Variant</option>
                    <option value="rollout">Percentage Rollout</option>
                  </select>
                </div>
              </div>

              {draftConfig.fallthrough?.type === 'variant' ? (
                <div className="flex items-center justify-between text-xs pt-2">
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
                    className="h-7 px-2.5 bg-bg-2 border border-border rounded text-xs font-mono text-text-1"
                  >
                    {variants.map((v) => (
                      <option key={v.key} value={v.key}>
                        {v.key}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-3 pt-2">
                  {draftConfig.fallthrough.variations.map((v: any, vIdx: number) => (
                    <div key={v.variant} className="flex items-center justify-between text-xs">
                      <span className="font-mono text-text-2">{v.variant}</span>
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
                  <p className="text-[11px] text-text-3">
                    Basis points total:{' '}
                    {draftConfig.fallthrough.variations.reduce((sum: number, v: any) => sum + v.weight, 0)} / 10000
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Right Rail: Live Test Context Panel */}
          <div className="bg-bg-1 border border-border rounded-xl p-5 space-y-4 h-fit">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-text-1">Test Evaluation Context</h3>
              <Badge variant="accent">eval-core</Badge>
            </div>
            <p className="text-xs text-text-3 leading-normal">
              Simulate how targeting rules evaluate against arbitrary user contexts in real time.
            </p>

            <textarea
              value={testContextInput}
              onChange={(e) => setTestContextInput(e.target.value)}
              rows={5}
              className="w-full p-2.5 bg-bg-2 border border-border rounded font-mono text-xs text-text-1 focus:outline-none focus:border-accent"
            />

            <Button
              variant="secondary"
              size="sm"
              className="w-full gap-1.5"
              onClick={handleTestContext}
              loading={testLoading}
            >
              <Play size={13} />
              <span>Evaluate Context</span>
            </Button>

            {testResult && (
              <div className="p-3 rounded bg-bg-2 border border-border space-y-1 text-xs font-mono">
                {testResult.error ? (
                  <p className="text-danger">{testResult.error}</p>
                ) : (
                  <>
                    <div className="text-text-2">
                      Variant: <span className="text-accent font-semibold">{testResult.variant}</span>
                    </div>
                    <div className="text-text-2">
                      Value: <span className="text-emerald-400">{JSON.stringify(testResult.value)}</span>
                    </div>
                    <div className="text-text-3 text-[11px]">
                      Reason: {testResult.reason?.kind}{' '}
                      {testResult.reason?.ruleId ? `(${testResult.reason.ruleId})` : ''}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: VARIATIONS */}
      {activeTab === 'variations' && (
        <div className="bg-bg-1 border border-border rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-bg-2 border-b border-border text-text-2">
              <tr>
                <th className="py-2.5 px-4 font-medium">Variant Key</th>
                <th className="py-2.5 px-4 font-medium">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {variants.map((v) => (
                <tr key={v.key}>
                  <td className="py-3 px-4 font-mono text-accent">{v.key}</td>
                  <td className="py-3 px-4 font-mono text-text-1">{JSON.stringify(v.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: HISTORY & REVISIONS */}
      {activeTab === 'history' && (
        <div className="bg-bg-1 border border-border rounded-xl overflow-hidden">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <h3 className="text-sm font-semibold text-text-1">Configuration Revisions</h3>
            <span className="text-xs text-text-3 font-mono">Environment: {activeEnv}</span>
          </div>

          <div className="divide-y divide-border text-xs">
            {(revisionsData?.items || []).map((rev) => (
              <div key={rev.id} className="p-4 flex items-center justify-between hover:bg-bg-2/30 transition">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-accent font-semibold">v{rev.version}</span>
                    <span className="text-text-3 font-mono">{new Date(rev.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-text-2">{rev.comment || 'Configuration update'}</p>
                </div>

                {rev.version !== currentEnvState?.version && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => handleRestore(rev.version)}
                  >
                    <RotateCcw size={13} />
                    <span>Restore</span>
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pinned Save Bar */}
      {isDirty && (
        <div className="fixed bottom-6 right-6 left-6 max-w-4xl mx-auto bg-bg-1 border border-accent/40 rounded-xl p-4 shadow-2xl flex items-center justify-between z-40 animate-in fade-in slide-in-from-bottom-4">
          <div className="flex items-center gap-2 text-xs text-text-1">
            <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
            <span>You have unsaved changes in <strong>{activeEnv}</strong>.</span>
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
              Discard Changes
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsReviewModalOpen(true)}
            >
              Review & Save
            </Button>
          </div>
        </div>
      )}

      {/* Review and Save Modal with JSON Diff */}
      <Modal
        isOpen={isReviewModalOpen}
        onClose={() => setIsReviewModalOpen(false)}
        title={`Save Changes to ${activeEnv.toUpperCase()}`}
        description="Verify your configuration diff and provide an audit log comment."
      >
        <div className="space-y-4">
          <div>
            <label className="text-xs text-text-2 block mb-1">Configuration Diff</label>
            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
              <div className="p-3 bg-bg-2 border border-border rounded max-h-48 overflow-y-auto">
                <div className="text-text-3 mb-1">// Current v{currentEnvState?.version}</div>
                <pre>{JSON.stringify({ enabled: currentEnvState?.enabled, config: currentEnvState?.config }, null, 2)}</pre>
              </div>
              <div className="p-3 bg-bg-2 border border-accent/30 rounded max-h-48 overflow-y-auto">
                <div className="text-accent mb-1">// Proposed Next Version</div>
                <pre>{JSON.stringify({ enabled: draftEnabled, config: draftConfig }, null, 2)}</pre>
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs text-text-2 block mb-1">
              Change Comment {activeEnv === 'production' && <span className="text-danger">*</span>}
            </label>
            <input
              type="text"
              value={saveComment}
              onChange={(e) => setSaveComment(e.target.value)}
              placeholder="e.g. Ramp to 25% rollout after canary check"
              className="w-full h-8 px-2.5 bg-bg-2 border border-border rounded text-xs text-text-1 focus:outline-none focus:border-accent"
              required={activeEnv === 'production'}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button variant="ghost" onClick={() => setIsReviewModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={saveMutation.isPending}
              onClick={() => {
                if (activeEnv === 'production' && !saveComment.trim()) {
                  alert('Change comment is required for production updates');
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
              Commit Changes
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
