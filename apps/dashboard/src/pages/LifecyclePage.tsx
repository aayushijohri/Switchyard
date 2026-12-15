import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArchiveRestore, Archive, RotateCcw } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { useResolvedProjectKey } from '../lib/useProjectContext.js';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { StatStrip } from '../components/ui/StatStrip.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { QueryErrorState } from '../components/ui/QueryState.js';

export const LifecyclePage: React.FC = () => {
  const { projectKey } = useResolvedProjectKey();
  const queryClient = useQueryClient();

  const [staleDays, setStaleDays] = useState(30);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [feedback, setFeedback] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['lifecycle', projectKey, staleDays],
    enabled: Boolean(projectKey),
    queryFn: () =>
      apiRequest<{ staleDays: number; items: any[] }>(
        `/api/projects/${projectKey}/flags/lifecycle?staleDays=${staleDays}`
      ),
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

  const allItems = data?.items || [];
  const items = allItems.filter(
    (item) => statusFilter === 'all' || item.lifecycleStatus === statusFilter
  );

  const countByStatus = (s: string) => allItems.filter((i) => i.lifecycleStatus === s).length;

  const statusBadge = (s: string) => {
    if (s === 'active') return <Badge variant="success" dot>Active</Badge>;
    if (s === 'stale_candidate') return <Badge variant="warning" dot>Stale Candidate</Badge>;
    if (s === 'no_telemetry') return <Badge variant="steel" dot>No Telemetry</Badge>;
    return <Badge variant="neutral">Archived</Badge>;
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Control Plane // Flag Hygiene"
        title="Flag Lifecycle & Cleanup"
        description="Identify cleanup candidates using factual update timestamps, observed evaluation counts, and segment or guardrail dependencies."
        actions={
          <div className="flex items-center gap-2">
            <select
              aria-label="Stale window days"
              value={staleDays}
              onChange={(e) => setStaleDays(Number(e.target.value))}
              className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs font-mono text-text-1"
            >
              <option value={7}>7d window</option>
              <option value={14}>14d window</option>
              <option value={30}>30d window</option>
              <option value={90}>90d window</option>
            </select>

            <select
              aria-label="Filter by lifecycle status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs font-mono text-text-1"
            >
              <option value="all">All Statuses</option>
              <option value="stale_candidate">Stale Candidates</option>
              <option value="no_telemetry">No Telemetry</option>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </div>
        }
      />

      <StatStrip
        items={[
          { label: 'Total Tracked', value: allItems.length, tone: 'default', hint: `${staleDays}d window` },
          { label: 'Active', value: countByStatus('active'), tone: 'success', hint: 'Observed recent evals' },
          { label: 'Stale Candidates', value: countByStatus('stale_candidate'), tone: countByStatus('stale_candidate') > 0 ? 'warning' : 'default', hint: 'Unchanged & inactive' },
          { label: 'No Telemetry', value: countByStatus('no_telemetry'), tone: 'default', hint: 'Telemetry absent' },
          { label: 'Archived', value: countByStatus('archived'), tone: 'default', hint: 'Preserved & restorable' },
        ]}
      />

      {feedback && (
        <NoticeBanner variant="success" onDismiss={() => setFeedback(null)}>
          {feedback}
        </NoticeBanner>
      )}

      <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-xs font-mono text-text-3">Analyzing flag lifecycle telemetry...</div>
        ) : isError ? (
          <div className="p-4">
            <QueryErrorState title="Failed to load lifecycle telemetry" error={error} onRetry={() => refetch()} />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<ArchiveRestore size={16} />}
            title="No flags match this lifecycle filter"
            description="Adjust the observation window or lifecycle category above."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-bg-2/70 border-b border-border text-[11px] font-mono text-text-3 uppercase tracking-wider">
                  <th className="py-2.5 px-4 font-medium">Flag & Owner</th>
                  <th className="py-2.5 px-3 font-medium">Lifecycle</th>
                  <th className="py-2.5 px-3 font-medium">Last Evaluated</th>
                  <th className="py-2.5 px-3 text-right font-medium">{staleDays}d Evals</th>
                  <th className="py-2.5 px-3 font-medium">Dependencies</th>
                  <th className="py-2.5 px-4 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-bg-2/35 transition-colors">
                    <td className="py-3 px-4">
                      <Link
                        to={`/p/${projectKey}/flags/${item.key}`}
                        className="font-mono font-semibold text-text-1 hover:text-accent block"
                      >
                        {item.key}
                      </Link>
                      <span className="text-[11px] font-mono text-text-3">
                        Owner: {item.owner} • Updated {new Date(item.lastUpdatedAt).toLocaleDateString()}
                      </span>
                      <div className="text-[11px] text-text-2 mt-0.5">{item.reason}</div>
                    </td>
                    <td className="py-3 px-3">{statusBadge(item.lifecycleStatus)}</td>
                    <td className="py-3 px-3 font-mono text-text-3 text-[11px]">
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
                          <span className="text-text-3 font-mono text-[11px]">None</span>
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
