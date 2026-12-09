import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, Plus, RefreshCw, Trash2, Activity, Info } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';
import { Input } from '../components/ui/Input.js';

export const GuardrailsPage: React.FC = () => {
  const { projectKey = 'my-first-project' } = useParams();
  const queryClient = useQueryClient();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [name, setName] = useState('Production Error Rate Guard');
  const [flagKey, setFlagKey] = useState('');
  const [envKey, setEnvKey] = useState('production');
  const [metricName, setMetricName] = useState<'error_rate' | 'latency_p95_ms' | 'evaluation_error_rate'>('error_rate');
  const [threshold, setThreshold] = useState('0.05');
  const [minSampleSize, setMinSampleSize] = useState('50');
  const [windowMinutes, setWindowMinutes] = useState('15');
  const [action, setAction] = useState<'pause' | 'rollback'>('pause');
  const [errorMsg, setErrorMsg] = useState('');
  const [evalBanner, setEvalBanner] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['guardrails', projectKey],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/guardrails`),
  });

  const { data: flagsData } = useQuery({
    queryKey: ['flags', projectKey, 'all'],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/flags?limit=100`),
  });

  const { data: envsData } = useQuery({
    queryKey: ['environments', projectKey],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/environments`),
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      return await apiRequest(`/api/projects/${projectKey}/guardrails`, {
        method: 'POST',
        body: JSON.stringify({
          name,
          flagKey: flagKey || flagsData?.items?.[0]?.key,
          envKey,
          metricName,
          operator: 'gt',
          threshold: Number(threshold),
          minSampleSize: Number(minSampleSize),
          windowMinutes: Number(windowMinutes),
          action,
        }),
      });
    },
    onSuccess: () => {
      setIsCreateOpen(false);
      setErrorMsg('');
      queryClient.invalidateQueries({ queryKey: ['guardrails', projectKey] });
    },
    onError: (err: any) => {
      setErrorMsg(err.message || 'Failed to create guardrail');
    },
  });

  const evaluateMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest<any>(`/api/projects/${projectKey}/guardrails/${id}/evaluate`, {
        method: 'POST',
      });
    },
    onSuccess: (res) => {
      setEvalBanner(
        `Guardrail check complete: ${res.outcome} (${res.sampleSize} samples${res.observedValue !== null ? `, observed=${res.observedValue}` : ''})`
      );
      queryClient.invalidateQueries({ queryKey: ['guardrails', projectKey] });
      queryClient.invalidateQueries({ queryKey: ['flags', projectKey] });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      return await apiRequest(`/api/projects/${projectKey}/guardrails/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['guardrails', projectKey] });
    },
    onError: (err: any) => {
      setEvalBanner(err.message || 'Failed to update guardrail state');
    },
  });

  const rearmMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest(`/api/projects/${projectKey}/guardrails/${id}/rearm`, {
        method: 'POST',
      });
    },
    onSuccess: () => {
      setEvalBanner('Guardrail explicitly re-armed and monitoring telemetry.');
      queryClient.invalidateQueries({ queryKey: ['guardrails', projectKey] });
    },
    onError: (err: any) => {
      setEvalBanner(err.message || 'Failed to re-arm guardrail');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest(`/api/projects/${projectKey}/guardrails/${id}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['guardrails', projectKey] });
    },
  });

  const guardrails = data?.items || [];
  const flags = flagsData?.items || [];
  const envs = envsData?.items || [];

  const statusBadge = (g: any) => {
    if (g.status === 'triggered') return <Badge variant="danger" dot>Triggered (Halted)</Badge>;
    if (g.status === 'paused' || !g.enabled) return <Badge variant="neutral">Paused</Badge>;
    if ((g.telemetry?.sampleSize ?? 0) < g.minSampleSize) {
      return <Badge variant="warning" dot>Armed (Insufficient Data)</Badge>;
    }
    return <Badge variant="success" dot>Armed & Monitoring</Badge>;
  };

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-1">Rollout Guardrails</h1>
          <p className="text-xs text-text-2 mt-0.5">
            Automated pause or rollback triggered exclusively by verified SDK telemetry exceeding sample minimums.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          disabled={flags.length === 0}
          onClick={() => {
            setFlagKey(flags[0]?.key || '');
            setErrorMsg('');
            setIsCreateOpen(true);
          }}
          className="gap-1.5 self-start"
        >
          <Plus size={14} /> Add Guardrail
        </Button>
      </div>

      {/* Telemetry honesty callout */}
      <div className="p-3.5 rounded-lg bg-bg-1 border border-border text-xs text-text-2 flex items-start gap-2.5">
        <Info size={15} className="text-accent flex-shrink-0 mt-0.5" />
        <div>
          Guardrails ingest real metrics from <code className="font-mono text-accent">POST /sdk/v1/telemetry</code> (via{' '}
          <code className="font-mono">client.reportTelemetry()</code>) or genuine <code className="font-mono">evaluation_counts</code>{' '}
          errors. Guardrails never act on missing, stale, or below-minimum-sample telemetry.
        </div>
      </div>

      {evalBanner && (
        <div className="p-3 rounded-lg bg-sky-500/10 border border-sky-500/25 text-sky-400 text-xs flex items-center justify-between font-mono">
          <span>{evalBanner}</span>
          <button onClick={() => setEvalBanner(null)} className="underline ml-3">Dismiss</button>
        </div>
      )}

      <div className="bg-bg-1 border border-border rounded-xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="p-10 text-center text-xs text-text-3">Loading rollout guardrails...</div>
        ) : guardrails.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <ShieldAlert size={24} className="mx-auto text-text-3" />
            <p className="text-sm text-text-2">No rollout guardrails defined yet.</p>
            <p className="text-xs text-text-3 max-w-md mx-auto">
              Create threshold rules on error rates or p95 latency to automatically pause rollouts when real health degrades.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {guardrails.map((g) => (
              <div key={g.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-bg-2/30 transition">
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-sm font-semibold text-text-1">{g.name}</span>
                    {statusBadge(g)}
                    <Link to={`/p/${projectKey}/flags/${g.flagKey}`}>
                      <Badge variant="accent">{g.flagKey}</Badge>
                    </Link>
                    <Badge variant="neutral">{g.envKey}</Badge>
                  </div>

                  <div className="text-xs font-mono text-text-2">
                    Condition: <span className="text-text-1">{g.metricName}</span> {g.operator}{' '}
                    <span className="text-warning">{g.threshold}</span> • Window:{' '}
                    <span className="text-text-1">{g.windowMinutes}m</span> • Min samples:{' '}
                    <span className="text-text-1">{g.minSampleSize}</span> • Action:{' '}
                    <span className="text-danger uppercase font-semibold">{g.action}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-text-3">
                    <span className="inline-flex items-center gap-1">
                      <Activity size={12} className="text-accent" />
                      Source: {g.telemetry?.source || 'none'}
                    </span>
                    <span>•</span>
                    <span>Samples in window: {g.telemetry?.sampleSize ?? 0}</span>
                    <span>•</span>
                    <span>
                      Observed:{' '}
                      {g.telemetry?.observedValue !== null && g.telemetry?.observedValue !== undefined
                        ? g.telemetry.observedValue
                        : 'Unavailable'}
                    </span>
                  </div>

                  {g.lastTriggerDetails && (
                    <div className="p-2 rounded bg-danger/10 border border-danger/25 text-danger text-[11px] font-mono">
                      Automated System Action ({new Date(g.lastTriggeredAt).toLocaleString()}):{' '}
                      {g.lastTriggerDetails.executedAction} (observed {g.lastTriggerDetails.observedValue} across{' '}
                      {g.lastTriggerDetails.sampleSize} samples via {g.lastTriggerDetails.aggregationMethod || 'metric'} → flag v{g.lastTriggerDetails.appliedVersion})
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 self-start lg:self-center">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => evaluateMutation.mutate(g.id)}
                    className="gap-1"
                  >
                    <RefreshCw size={12} /> Evaluate
                  </Button>
                  {g.status === 'triggered' ? (
                    <Button
                      variant="primary"
                      size="sm"
                      loading={rearmMutation.isPending}
                      onClick={() => rearmMutation.mutate(g.id)}
                    >
                      Re-arm
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => toggleMutation.mutate({ id: g.id, enabled: !g.enabled })}
                    >
                      {g.enabled ? 'Pause' : 'Arm'}
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate(g.id)}
                    className="p-1.5 text-text-3 hover:text-danger rounded hover:bg-bg-2 transition"
                    aria-label="Delete guardrail"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create Guardrail Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Configure Rollout Guardrail"
        description="Define telemetry thresholds and automatic safety actions."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4 text-xs"
        >
          <Input label="Guardrail Name" value={name} onChange={(e) => setName(e.target.value)} required />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-text-2 mb-1">Flag</label>
              <select
                value={flagKey}
                onChange={(e) => setFlagKey(e.target.value)}
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1"
              >
                {flags.map((f) => (
                  <option key={f.key} value={f.key}>{f.key}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-text-2 mb-1">Environment</label>
              <select
                value={envKey}
                onChange={(e) => setEnvKey(e.target.value)}
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1"
              >
                {envs.map((env) => (
                  <option key={env.key} value={env.key}>{env.key}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-text-2 mb-1">Health Metric</label>
              <select
                value={metricName}
                onChange={(e) => setMetricName(e.target.value as any)}
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1"
              >
                <option value="error_rate">error_rate (0..1)</option>
                <option value="latency_p95_ms">latency_p95_ms</option>
                <option value="evaluation_error_rate">evaluation_error_rate</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-text-2 mb-1">Threshold (&gt;)</label>
              <input
                type="number"
                step="0.001"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-text-2 mb-1">Min Samples</label>
              <input
                type="number"
                min="5"
                value={minSampleSize}
                onChange={(e) => setMinSampleSize(e.target.value)}
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1"
                required
              />
            </div>
            <div>
              <label className="block font-medium text-text-2 mb-1">Window (min)</label>
              <input
                type="number"
                min="1"
                value={windowMinutes}
                onChange={(e) => setWindowMinutes(e.target.value)}
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1"
                required
              />
            </div>
            <div>
              <label className="block font-medium text-text-2 mb-1">Action</label>
              <select
                value={action}
                onChange={(e) => setAction(e.target.value as any)}
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1"
              >
                <option value="pause">Pause (Disable)</option>
                <option value="rollback">Rollback Revision</option>
              </select>
            </div>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-md bg-danger/10 border border-danger/25 text-danger">{errorMsg}</div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setIsCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={createMutation.isPending}>Create Guardrail</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
