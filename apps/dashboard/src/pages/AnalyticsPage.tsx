import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BarChart3 } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { useResolvedProjectKey } from '../lib/useProjectContext.js';
import { Badge } from '../components/ui/Badge.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { StatStrip } from '../components/ui/StatStrip.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { QueryErrorState } from '../components/ui/QueryState.js';

export const AnalyticsPage: React.FC = () => {
  const { projectKey } = useResolvedProjectKey();

  const [envKey, setEnvKey] = useState('');
  const [flagKey, setFlagKey] = useState('');
  const [hours, setHours] = useState(24);

  const { data: envsData } = useQuery({
    queryKey: ['environments', projectKey],
    enabled: Boolean(projectKey),
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/environments`),
  });

  const { data: flagsData } = useQuery({
    queryKey: ['flags', projectKey, 'all'],
    enabled: Boolean(projectKey),
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/flags?limit=100`),
  });

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['analytics', projectKey, envKey, flagKey, hours],
    enabled: Boolean(projectKey),
    queryFn: () => {
      const qs = new URLSearchParams({ hours: String(hours) });
      if (envKey) qs.set('envKey', envKey);
      if (flagKey) qs.set('flagKey', flagKey);
      return apiRequest<any>(`/api/projects/${projectKey}/analytics?${qs.toString()}`);
    },
  });

  const envs = envsData?.items || [];
  const flags = flagsData?.items || [];
  const timeSeries: Array<{ hourBucket: string; count: number }> = data?.timeSeries || [];
  const maxHourlyCount = Math.max(...timeSeries.map((t) => t.count), 1);
  const peakHour = timeSeries.reduce(
    (best, cur) => (cur.count > best.count ? cur : best),
    { hourBucket: '', count: 0 }
  );
  const errorCount = Number(data?.byReason?.ERROR || 0);
  const totalEvals = Number(data?.totalEvaluations || 0);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Runtime & Audit // Observability"
        title="Evaluation Analytics"
        description="Hourly evaluation counters aggregated from Node SDK idempotent batches and React remote evaluation calls."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by environment"
              value={envKey}
              onChange={(e) => setEnvKey(e.target.value)}
              className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs font-mono text-text-1"
            >
              <option value="">All Environments</option>
              {envs.map((env) => (
                <option key={env.key} value={env.key}>{env.name}</option>
              ))}
            </select>

            <select
              aria-label="Filter by flag"
              value={flagKey}
              onChange={(e) => setFlagKey(e.target.value)}
              className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs font-mono text-text-1"
            >
              <option value="">All Flags</option>
              {flags.map((f) => (
                <option key={f.key} value={f.key}>{f.key}</option>
              ))}
            </select>

            <div className="flex items-center rounded-md border border-border bg-bg-1 p-0.5 text-xs font-mono">
              {[
                { label: '24h', val: 24 },
                { label: '3d', val: 72 },
                { label: '7d', val: 168 },
                { label: '30d', val: 720 },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setHours(opt.val)}
                  className={`px-2.5 py-1 rounded transition ${
                    hours === opt.val ? 'bg-accent text-accent-ink font-semibold' : 'text-text-3 hover:text-text-1'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        }
      />

      <NoticeBanner variant="info">
        <strong>Measurement & Freshness Model:</strong> Remote evaluations (<code className="font-mono">/sdk/v1/evaluate</code>) increment server-side immediately; Node SDK local evaluations flush idempotent <code className="font-mono">batchId</code> summaries to <code className="font-mono">POST /sdk/v1/events</code> when <code className="font-mono">analytics: &#123; enabled: true &#125;</code>. Hourly aggregates power analytics views only and never drive guardrail rollbacks.
      </NoticeBanner>

      {isLoading ? (
        <div className="p-12 text-center text-xs font-mono text-text-3 bg-bg-1 border border-border rounded-lg">
          Loading evaluation telemetry...
        </div>
      ) : isError ? (
        <QueryErrorState title="Failed to load analytics data" error={error} onRetry={() => refetch()} />
      ) : !data?.hasData ? (
        <div className="bg-bg-1 border border-border rounded-lg">
          <EmptyState
            icon={<BarChart3 size={16} />}
            title={
              data?.telemetryConfigured
                ? 'Zero evaluation events in selected window'
                : 'No evaluation telemetry collected yet'
            }
            description={
              data?.telemetryConfigured
                ? 'API keys exist for this project, but zero events matched your selected window or filters.'
                : 'Generate an SDK key and evaluate flags via @switchyard/sdk-node (with analytics enabled) or @switchyard/sdk-react to inspect real trends.'
            }
          />
        </div>
      ) : (
        <>
          <StatStrip
            items={[
              { label: `Total Evals (${hours}h)`, value: totalEvals.toLocaleString(), tone: 'accent', hint: `${(data.byFlag || []).length} active flag(s)` },
              { label: 'Active Hour Buckets', value: timeSeries.length, tone: 'default', hint: 'UTC hour granularity' },
              { label: 'Peak Hour Volume', value: peakHour.count.toLocaleString(), tone: 'default', hint: peakHour.hourBucket ? new Date(peakHour.hourBucket).toLocaleTimeString() : '—' },
              { label: 'Evaluation Errors', value: errorCount.toLocaleString(), tone: errorCount > 0 ? 'danger' : 'success', hint: totalEvals > 0 ? `${((errorCount / totalEvals) * 100).toFixed(2)}% error share` : '0%' },
              { label: 'Environments Reporting', value: Object.keys(data.byEnvironment || {}).length, tone: 'default', hint: 'Scoped counters' },
            ]}
          />

          {/* Chart + Distribution Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Hourly Trend Chart (8 cols) */}
            <div className="lg:col-span-8 bg-bg-1 border border-border rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div>
                  <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-text-2">
                    Hourly Evaluation Volume
                  </h2>
                  <p className="text-[11px] text-text-3 mt-0.5">Discrete UTC hourly bucket distribution</p>
                </div>
                <span className="text-[11px] font-mono text-text-3">Peak: {maxHourlyCount.toLocaleString()} / hr</span>
              </div>

              <div className="relative h-44 pt-4 border-b border-border flex items-end gap-1.5 overflow-x-auto">
                {/* Horizontal gridlines */}
                <div className="absolute inset-x-0 top-4 bottom-0 flex flex-col justify-between pointer-events-none">
                  <div className="border-t border-dashed border-border/60 w-full" />
                  <div className="border-t border-dashed border-border/60 w-full" />
                  <div className="border-t border-dashed border-border/60 w-full" />
                </div>

                {timeSeries.map((pt) => {
                  const heightPct = Math.max(4, Math.round((pt.count / maxHourlyCount) * 100));
                  return (
                    <div
                      key={pt.hourBucket}
                      className="flex-1 min-w-[20px] max-w-[44px] h-full flex flex-col justify-end items-center gap-1 group relative z-10"
                      title={`${new Date(pt.hourBucket).toLocaleString()}: ${pt.count.toLocaleString()} evaluations`}
                    >
                      <span className="text-[10px] font-mono text-text-1 bg-bg-2 border border-border px-1 rounded opacity-0 group-hover:opacity-100 transition-opacity">
                        {pt.count}
                      </span>
                      <div
                        className="w-full rounded-t-sm bg-accent/80 group-hover:bg-accent transition-colors"
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono text-text-3">
                <span>{timeSeries[0]?.hourBucket ? new Date(timeSeries[0].hourBucket).toLocaleString() : ''}</span>
                <span>{timeSeries[timeSeries.length - 1]?.hourBucket ? new Date(timeSeries[timeSeries.length - 1]!.hourBucket).toLocaleString() : ''}</span>
              </div>
            </div>

            {/* Reason & Environment Breakdown (4 cols) */}
            <div className="lg:col-span-4 bg-bg-1 border border-border rounded-lg p-5 space-y-5">
              <div className="space-y-2.5">
                <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-text-2">
                  By Evaluation Reason
                </h2>
                <div className="space-y-2">
                  {Object.entries(data.byReason || {}).map(([reason, count]: [string, any]) => {
                    const pct = totalEvals > 0 ? Math.round((Number(count) / totalEvals) * 100) : 0;
                    return (
                      <div key={reason} className="space-y-1 text-xs font-mono">
                        <div className="flex items-center justify-between">
                          <Badge variant={reason === 'ERROR' ? 'danger' : 'accent'}>{reason}</Badge>
                          <span className="text-text-1 tabular-nums">{Number(count).toLocaleString()} ({pct}%)</span>
                        </div>
                        <div className="h-1.5 rounded bg-bg-2 overflow-hidden">
                          <div className={reason === 'ERROR' ? 'h-full bg-danger' : 'h-full bg-accent'} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 border-t border-border space-y-2.5">
                <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-text-2">
                  By Environment
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(data.byEnvironment || {}).map(([env, count]: [string, any]) => (
                    <Badge key={env} variant="steel">
                      {env}: {Number(count).toLocaleString()}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Per-Flag Breakdown Table */}
          <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
              <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-text-2">
                Breakdown by Flag & Variant
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-bg-2/70 border-b border-border text-[11px] font-mono text-text-3 uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Flag</th>
                    <th className="py-2.5 px-3 text-right font-medium">Total</th>
                    <th className="py-2.5 px-3 font-medium w-36">Share</th>
                    <th className="py-2.5 px-4 font-medium">Variants Served</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(data.byFlag || []).map((row: any) => {
                    const sharePct = totalEvals > 0 ? Math.round((row.total / totalEvals) * 100) : 0;
                    return (
                      <tr key={row.flagKey} className="hover:bg-bg-2/35 transition-colors">
                        <td className="py-3 px-4">
                          <Link
                            to={`/p/${projectKey}/flags/${row.flagKey}`}
                            className="font-mono font-semibold text-text-1 hover:text-accent"
                          >
                            {row.flagKey}
                          </Link>
                          <span className="text-text-3 block text-[11px]">{row.name}</span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-text-1">
                          {row.total.toLocaleString()}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2 font-mono text-[11px] text-text-3">
                            <div className="flex-1 h-1.5 rounded bg-bg-2 overflow-hidden">
                              <div className="h-full bg-accent" style={{ width: `${sharePct}%` }} />
                            </div>
                            <span className="w-8 text-right tabular-nums">{sharePct}%</span>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(row.variants || {}).map(([variant, cnt]: [string, any]) => (
                              <Badge key={variant} variant="neutral">
                                {variant}: {Number(cnt).toLocaleString()}
                              </Badge>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
