import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Info } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { Badge } from '../components/ui/Badge.js';

export const AnalyticsPage: React.FC = () => {
  const { projectKey = 'my-first-project' } = useParams();

  const [envKey, setEnvKey] = useState('');
  const [flagKey, setFlagKey] = useState('');
  const [hours, setHours] = useState(24);

  const { data: envsData } = useQuery({
    queryKey: ['environments', projectKey],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/environments`),
  });

  const { data: flagsData } = useQuery({
    queryKey: ['flags', projectKey, 'all'],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/flags?limit=100`),
  });

  const { data, isLoading } = useQuery({
    queryKey: ['analytics', projectKey, envKey, flagKey, hours],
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

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-1">Evaluation Analytics</h1>
          <p className="text-xs text-text-2 mt-0.5">
            Aggregated flag evaluation counts grouped by hour, environment, variant, and evaluation reason.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by environment"
            value={envKey}
            onChange={(e) => setEnvKey(e.target.value)}
            className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs text-text-1"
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
            className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs text-text-1 font-mono"
          >
            <option value="">All Flags</option>
            {flags.map((f) => (
              <option key={f.key} value={f.key}>{f.key}</option>
            ))}
          </select>

          <select
            aria-label="Time window"
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
            className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs text-text-1"
          >
            <option value={24}>Last 24 hours</option>
            <option value={72}>Last 3 days</option>
            <option value={168}>Last 7 days</option>
            <option value={720}>Last 30 days</option>
          </select>
        </div>
      </div>

      {/* Collection Transparency Notice */}
      <div className="p-3.5 rounded-lg bg-bg-1 border border-border text-xs text-text-2 flex items-start gap-2.5">
        <Info size={15} className="text-accent flex-shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <div>
            <strong>Measurement Model:</strong> Remote evaluations (<code className="font-mono">/sdk/v1/evaluate</code>) are
            counted directly by the API. Local Node SDK evaluations emit privacy-safe aggregated counters to{' '}
            <code className="font-mono">POST /sdk/v1/events</code> when initialized with{' '}
            <code className="font-mono">analytics: {'{ enabled: true }'}</code>.
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="p-12 text-center text-xs text-text-3 bg-bg-1 border border-border rounded-xl">
          Loading evaluation telemetry...
        </div>
      ) : !data?.hasData ? (
        <div className="p-12 text-center bg-bg-1 border border-border rounded-xl space-y-2">
          <BarChart3 size={28} className="mx-auto text-text-3" />
          <h2 className="text-sm font-semibold text-text-1">
            {data?.telemetryConfigured
              ? 'Zero Evaluation Activity in Selected Window'
              : 'No Telemetry Collected Yet'}
          </h2>
          <p className="text-xs text-text-3 max-w-md mx-auto">
            {data?.telemetryConfigured
              ? 'API keys exist for this project, but zero evaluations were received in the chosen time window.'
              : 'Generate an SDK key and evaluate flags via Node SDK (with analytics enabled) or React SDK to record real metrics.'}
          </p>
        </div>
      ) : (
        <>
          {/* Summary Stats */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-bg-1 border border-border rounded-xl p-4">
              <span className="text-xs text-text-3 block">Total Evaluations</span>
              <span className="text-2xl font-semibold font-mono tabular-nums text-text-1 mt-1 block">
                {data.totalEvaluations.toLocaleString()}
              </span>
            </div>
            <div className="bg-bg-1 border border-border rounded-xl p-4">
              <span className="text-xs text-text-3 block">Reason Breakdown</span>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {Object.entries(data.byReason || {}).map(([reason, count]: [string, any]) => (
                  <Badge key={reason} variant={reason === 'ERROR' ? 'danger' : 'accent'}>
                    {reason}: {count}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="bg-bg-1 border border-border rounded-xl p-4">
              <span className="text-xs text-text-3 block">By Environment</span>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {Object.entries(data.byEnvironment || {}).map(([env, count]: [string, any]) => (
                  <Badge key={env} variant="neutral">
                    {env}: {count}
                  </Badge>
                ))}
              </div>
            </div>
          </div>

          {/* Hourly SVG Bar Chart */}
          <div className="bg-bg-1 border border-border rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-text-2">
                Hourly Evaluation Volume
              </h2>
              <span className="text-[11px] font-mono text-text-3">{timeSeries.length} active hour bucket(s)</span>
            </div>
            <div className="h-40 flex items-end gap-1.5 pt-4 border-b border-border pb-2 overflow-x-auto">
              {timeSeries.map((pt) => {
                const heightPct = Math.max(4, Math.round((pt.count / maxHourlyCount) * 100));
                return (
                  <div
                    key={pt.hourBucket}
                    className="flex-1 min-w-[18px] max-w-[44px] flex flex-col items-center gap-1 group"
                    title={`${new Date(pt.hourBucket).toLocaleString()}: ${pt.count} evaluations`}
                  >
                    <span className="text-[10px] font-mono text-text-3 opacity-0 group-hover:opacity-100 transition">
                      {pt.count}
                    </span>
                    <div
                      className="w-full rounded-t bg-accent/80 hover:bg-[#C5FF45] transition-colors"
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Per-Flag Breakdown Table */}
          <div className="bg-bg-1 border border-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-border">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-text-2">
                Breakdown by Flag & Variant
              </h2>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-bg-2/60 border-b border-border text-text-2">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Flag</th>
                  <th className="py-2.5 px-3 text-right font-medium">Total</th>
                  <th className="py-2.5 px-4 font-medium">Variants Served</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(data.byFlag || []).map((row: any) => (
                  <tr key={row.flagKey} className="hover:bg-bg-2/30 transition">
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
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1.5">
                        {Object.entries(row.variants || {}).map(([variant, cnt]: [string, any]) => (
                          <Badge key={variant} variant="neutral">
                            {variant}: {cnt}
                          </Badge>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
