import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArchiveRestore, Archive, RotateCcw } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';

export const LifecyclePage: React.FC = () => {
  const { projectKey = 'my-first-project' } = useParams();
  const queryClient = useQueryClient();

  const [staleDays, setStaleDays] = useState(30);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [feedback, setFeedback] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['lifecycle', projectKey, staleDays],
    queryFn: () => apiRequest<{ staleDays: number; items: any[] }>(`/api/projects/${projectKey}/flags/lifecycle?staleDays=${staleDays}`),
  });

  const archiveMutation = useMutation({
    mutationFn: async ({ flagKey, archived }: { flagKey: string; archived: boolean }) => {
      return await apiRequest(`/api/projects/${projectKey}/flags/${flagKey}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived }),
      });
    },
    onSuccess: (_res, vars) => {
      setFeedback(vars.archived ? `Archived '${vars.flagKey}'.` : `Restored '${vars.flagKey}'.`);
      queryClient.invalidateQueries({ queryKey: ['lifecycle', projectKey] });
      queryClient.invalidateQueries({ queryKey: ['flags', projectKey] });
    },
  });

  const items = (data?.items || []).filter(
    (item) => statusFilter === 'all' || item.lifecycleStatus === statusFilter
  );

  const statusBadge = (s: string) => {
    if (s === 'active') return <Badge variant="success" dot>Active</Badge>;
    if (s === 'stale_candidate') return <Badge variant="warning" dot>Stale Candidate</Badge>;
    if (s === 'no_telemetry') return <Badge variant="neutral" dot>No Telemetry</Badge>;
    return <Badge variant="neutral">Archived</Badge>;
  };

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-1">Flag Lifecycle & Cleanup</h1>
          <p className="text-xs text-text-2 mt-0.5">
            Identify cleanup candidates using factual update timestamps, observed evaluation telemetry, and segment dependencies.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Stale window days"
            value={staleDays}
            onChange={(e) => setStaleDays(Number(e.target.value))}
            className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs text-text-1"
          >
            <option value={7}>7-day window</option>
            <option value={14}>14-day window</option>
            <option value={30}>30-day window</option>
            <option value={90}>90-day window</option>
          </select>

          <select
            aria-label="Filter by lifecycle status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs text-text-1"
          >
            <option value="all">All Flags</option>
            <option value="stale_candidate">Stale Candidates</option>
            <option value="no_telemetry">No Telemetry</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 text-xs flex items-center justify-between">
          <span>{feedback}</span>
          <button onClick={() => setFeedback(null)} className="underline">Dismiss</button>
        </div>
      )}

      <div className="bg-bg-1 border border-border rounded-xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="p-10 text-center text-xs text-text-3">Analyzing flag lifecycle telemetry...</div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <ArchiveRestore size={24} className="mx-auto text-text-3" />
            <p className="text-sm text-text-2">No flags match this lifecycle category.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-bg-2/60 border-b border-border text-text-2 font-medium">
                <tr>
                  <th className="py-2.5 px-4">Flag & Owner</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Last Evaluated</th>
                  <th className="py-2.5 px-3 text-right">{staleDays}d Evals</th>
                  <th className="py-2.5 px-3">Dependencies</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-bg-2/30 transition">
                    <td className="py-3 px-4">
                      <Link
                        to={`/p/${projectKey}/flags/${item.key}`}
                        className="font-mono font-semibold text-text-1 hover:text-accent block"
                      >
                        {item.key}
                      </Link>
                      <span className="text-[11px] text-text-3">
                        Owner: {item.owner} • Updated {new Date(item.lastUpdatedAt).toLocaleDateString()}
                      </span>
                      <div className="text-[11px] text-text-2 mt-0.5">{item.reason}</div>
                    </td>
                    <td className="py-3 px-3">{statusBadge(item.lifecycleStatus)}</td>
                    <td className="py-3 px-3 font-mono text-text-3">
                      {item.lastObservedAt ? new Date(item.lastObservedAt).toLocaleString() : 'Never'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-text-1">
                      {item.evaluationsInWindow.toLocaleString()}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap gap-1">
                        {(item.referencedSegments || []).map((s: string) => (
                          <Badge key={s} variant="accent">seg:{s}</Badge>
                        ))}
                        {item.activeGuardrails > 0 && <Badge variant="neutral">{item.activeGuardrails} guardrails</Badge>}
                        {item.pendingSchedules > 0 && <Badge variant="warning">{item.pendingSchedules} schedules</Badge>}
                        {item.referencedSegments?.length === 0 && item.activeGuardrails === 0 && item.pendingSchedules === 0 && (
                          <span className="text-text-3">None</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {item.archivedAt ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => archiveMutation.mutate({ flagKey: item.key, archived: false })}
                          className="gap-1"
                        >
                          <RotateCcw size={12} /> Restore
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => archiveMutation.mutate({ flagKey: item.key, archived: true })}
                          className="gap-1 text-text-2 hover:text-warning"
                        >
                          <Archive size={12} /> Archive
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
