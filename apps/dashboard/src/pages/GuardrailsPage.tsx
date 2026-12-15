import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ShieldAlert,
  ShieldCheck,
  PauseCircle,
  AlertTriangle,
  Plus,
  RefreshCw,
  Trash2,
  Activity,
} from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { useResolvedProjectKey } from '../lib/useProjectContext.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';
import { Input } from '../components/ui/Input.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { StatStrip } from '../components/ui/StatStrip.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { QueryErrorState } from '../components/ui/QueryState.js';

export const GuardrailsPage: React.FC = () => {
  const { projectKey } = useResolvedProjectKey();
  const queryClient = useQueryClient();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [name, setName] = useState('Production Error Rate Guard');
  const [flagKey, setFlagKey] = useState('');
  const [envKey, setEnvKey] = useState('production');
  const [metricName, setMetricName] = useState<'error_rate' | 'latency_p95_ms' | 'evaluation_error_rate'>('error_rate');
  const [operator, setOperator] = useState<'gt' | 'gte'>('gt');
  const [threshold, setThreshold] = useState('0.05');
  const [minSampleSize, setMinSampleSize] = useState('50');
  const [windowMinutes, setWindowMinutes] = useState('15');
  const [action, setAction] = useState<'pause' | 'rollback'>('pause');
  const [errorMsg, setErrorMsg] = useState('');
  const [evalBanner, setEvalBanner] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['guardrails', projectKey],
    enabled: Boolean(projectKey),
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
          operator,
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
        `Guardrail check: ${res.outcome} (${res.sampleSize} verified samples${res.observedValue !== null ? `, observed=${res.observedValue}` : ''})`
      );
      queryClient.invalidateQueries({ queryKey: ['guardrails', projectKey] });
      queryClient.invalidateQueries({ queryKey: ['flags', projectKey] });
    },
    onError: (err: any) => {
      setEvalBanner(err.message || 'Failed to evaluate guardrail');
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
    onError: (err: any) => {
      setEvalBanner(err.message || 'Failed to delete guardrail');
    },
  });

  const guardrails = data?.items || [];
  const flags = flagsData?.items || [];
  const envs = envsData?.items || [];

  const triggeredCount = guardrails.filter((g) => g.status === 'triggered').length;
  const pausedCount = guardrails.filter((g) => g.status === 'paused' || (!g.enabled && g.status !== 'triggered')).length;
  const armedReadyCount = guardrails.filter(
    (g) => g.status === 'armed' && g.enabled && (g.telemetry?.sampleSize ?? 0) >= g.minSampleSize
  ).length;
  const waitingDataCount = guardrails.filter(
    (g) => g.status === 'armed' && g.enabled && (g.telemetry?.sampleSize ?? 0) < g.minSampleSize
  ).length;

  const statusPill = (g: any) => {
    if (g.status === 'triggered') {
      return (
        <Badge variant="danger">
          <ShieldAlert size={11} /> TRIGGERED (HALTED)
        </Badge>
      );
    }
    if (g.status === 'paused' || !g.enabled) {
      return (
        <Badge variant="neutral">
          <PauseCircle size={11} /> PAUSED
        </Badge>
      );
    }
    if ((g.telemetry?.sampleSize ?? 0) < g.minSampleSize) {
      return (
        <Badge variant="warning">
          <AlertTriangle size={11} /> INSUFFICIENT DATA
        </Badge>
      );
    }
    return (
      <Badge variant="success">
        <ShieldCheck size={11} /> ARMED & HEALTHY
      </Badge>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Release Safety // Automated Circuit Breakers"
        title="Rollout Guardrails"
        description="Automated pause or revision rollback gated strictly on verified granular SDK telemetry windows exceeding sample minimums."
        actions={
          <Button
            variant="primary"
            size="sm"
            disabled={flags.length === 0}
            onClick={() => {
              setFlagKey(flags[0]?.key || '');
              setErrorMsg('');
              setIsCreateOpen(true);
            }}
            className="gap-1.5"
          >
            <Plus size={14} /> Add Guardrail
          </Button>
        }
      />

      <StatStrip
        items={[
          { label: 'Total Monitors', value: guardrails.length, hint: 'Configured shields', tone: 'default' },
          { label: 'Armed (Ready)', value: armedReadyCount, hint: 'Sufficient samples met', tone: 'success' },
          { label: 'Insufficient Data', value: waitingDataCount, hint: 'Below min sample threshold', tone: waitingDataCount > 0 ? 'warning' : 'default' },
          { label: 'Paused', value: pausedCount, hint: 'Manually disarmed', tone: 'default' },
          { label: 'Triggered', value: triggeredCount, hint: triggeredCount > 0 ? 'Requires manual re-arm' : 'No recent halts', tone: triggeredCount > 0 ? 'danger' : 'default' },
        ]}
      />

      <NoticeBanner variant="info">
        <strong>Strict Telemetry Coverage Policy:</strong> Guardrails evaluate exclusively against non-overlapping{' '}
        <code className="font-mono text-accent">POST /sdk/v1/telemetry</code> windows strictly contained inside the rule&apos;s rolling window (merged via DDSketch for <code className="font-mono">latency_p95_ms</code>). Coarse hourly analytics never trigger automated rollbacks.
      </NoticeBanner>

      {evalBanner && (
        <NoticeBanner variant="info" onDismiss={() => setEvalBanner(null)}>
          <span className="font-mono">{evalBanner}</span>
        </NoticeBanner>
      )}

      <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-xs font-mono text-text-3">Loading rollout guardrails...</div>
        ) : isError ? (
          <div className="p-4">
            <QueryErrorState title="Failed to load rollout guardrails" error={error} onRetry={() => refetch()} />
          </div>
        ) : guardrails.length === 0 ? (
          <EmptyState
            icon={<ShieldAlert size={16} />}
            title="No rollout guardrails defined"
            description="Attach error-rate or p95 latency thresholds to any flag environment so Switchyard pauses or rolls back automatically when real health degrades."
          />
        ) : (
          <div className="divide-y divide-border">
            {guardrails.map((g) => {
              const sampleCount = g.telemetry?.sampleSize ?? 0;
              const samplePct = Math.min(100, Math.round((sampleCount / Math.max(1, g.minSampleSize)) * 100));
              const isTriggered = g.status === 'triggered';
              return (
                <div
                  key={g.id}
                  className={`p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5 transition-colors ${
                    isTriggered ? 'bg-danger/[0.04]' : 'hover:bg-bg-2/30'
                  }`}
                >
                  <div className="space-y-3 min-w-0 flex-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-sm font-semibold text-text-1">{g.name}</span>
                      {statusPill(g)}
                      <Link to={`/p/${projectKey}/flags/${g.flagKey}`}>
                        <Badge variant="accent">{g.flagKey}</Badge>
                      </Link>
                      <Badge variant="steel">{g.envKey}</Badge>
                    </div>

                    {/* Rule Expression + Sample Readiness Meter */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-bg-2/60 border border-border rounded-md p-3 text-xs font-mono">
                      <div className="space-y-1">
                        <span className="text-[10px] uppercase tracking-wider text-text-3 block">Trigger Condition</span>
                        <div className="text-text-1">
                          {g.metricName} <span className="text-accent font-bold">{g.operator}</span>{' '}
                          <span className="text-warning font-bold">{g.threshold}</span>{' '}
                          <span className="text-text-3">({g.windowMinutes}m window)</span> →{' '}
                          <span className="text-danger uppercase font-semibold">{g.action}</span>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-text-3">
                          <span className="inline-flex items-center gap-1">
                            <Activity size={11} className="text-accent" />
                            Telemetry ({g.telemetry?.source || 'none'})
                          </span>
                          <span>
                            {sampleCount} / {g.minSampleSize} min samples •{' '}
                            <strong className="text-text-1">
                              {g.telemetry?.observedValue !== null && g.telemetry?.observedValue !== undefined
                                ? g.telemetry.observedValue
                                : 'No Data'}
                            </strong>
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded bg-bg-3 overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              sampleCount >= g.minSampleSize ? 'bg-success' : 'bg-warning'
                            }`}
                            style={{ width: `${samplePct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {g.lastTriggerDetails && (
                      <div className="p-3 rounded-md bg-danger/10 border border-danger/30 text-danger text-[11px] font-mono">
                        <strong>System Action ({new Date(g.lastTriggeredAt).toLocaleString()}):</strong>{' '}
                        {g.lastTriggerDetails.executedAction} executed — observed{' '}
                        <strong>{g.lastTriggerDetails.observedValue}</strong> across{' '}
                        {g.lastTriggerDetails.sampleSize} samples ({g.lastTriggerDetails.aggregationMethod || 'metric'}) → flag v
                        {g.lastTriggerDetails.appliedVersion}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 self-start lg:self-center shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => evaluateMutation.mutate(g.id)}
                      className="gap-1.5"
                    >
                      <RefreshCw size={12} /> Evaluate
                    </Button>
                    {isTriggered ? (
                      <Button
                        variant="primary"
                        size="sm"
                        loading={rearmMutation.isPending}
                        onClick={() => rearmMutation.mutate(g.id)}
                      >
                        Re-arm Guardrail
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
              );
            })}
          </div>
        )}
      </div>

      {/* Create Guardrail Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Configure Rollout Guardrail"
        description="Define telemetry thresholds and automatic circuit-breaking actions."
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

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-text-2 mb-1">Health Metric</label>
              <select
                value={metricName}
                onChange={(e) => setMetricName(e.target.value as any)}
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1"
              >
                <option value="error_rate">error_rate</option>
                <option value="latency_p95_ms">latency_p95_ms</option>
                <option value="evaluation_error_rate">evaluation_error_rate</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-text-2 mb-1">Operator</label>
              <select
                value={operator}
                onChange={(e) => setOperator(e.target.value as any)}
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1"
              >
                <option value="gt">&gt; (greater than)</option>
                <option value="gte">&gt;= (at least)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-text-2 mb-1">Threshold</label>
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

          {errorMsg && <NoticeBanner variant="danger">{errorMsg}</NoticeBanner>}

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setIsCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={createMutation.isPending}>Create Guardrail</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
