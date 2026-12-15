import React, { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, History } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { DiffViewer } from '../components/ui/DiffViewer.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { QueryErrorState } from '../components/ui/QueryState.js';

export const AuditLogPage: React.FC = () => {
  const [actionFilter, setActionFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [extraItems, setExtraItems] = useState<any[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['audit-logs', actionFilter],
    queryFn: () =>
      apiRequest<{ items: any[]; nextCursor: string | null }>(
        `/api/audit?limit=25${actionFilter ? `&action=${encodeURIComponent(actionFilter)}` : ''}`
      ),
  });

  useEffect(() => {
    setExtraItems([]);
    setNextCursor(data?.nextCursor ?? null);
  }, [data]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const qs = new URLSearchParams({ limit: '25', cursor: nextCursor });
      if (actionFilter) qs.set('action', actionFilter);
      const res = await apiRequest<{ items: any[]; nextCursor: string | null }>(`/api/audit?${qs}`);
      setExtraItems((prev) => [...prev, ...res.items]);
      setNextCursor(res.nextCursor);
    } finally {
      setLoadingMore(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedId(expandedId === id ? null : id);
  };

  const logs = [...(data?.items || []), ...extraItems];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Runtime & Audit // Immutable Mutation Trail"
        title="Audit Trail"
        description="Chronological record of configuration changes, segment edits, approvals, schedules, guardrail triggers, and key events."
        actions={
          <select
            aria-label="Filter audit logs by action"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs font-mono text-text-1 focus:outline-none focus:border-accent"
          >
            <option value="">All Actions</option>
            <option value="flag.config.updated">flag.config.updated</option>
            <option value="flag.created">flag.created</option>
            <option value="flag.archived">flag.archived</option>
            <option value="segment.created">segment.created</option>
            <option value="segment.updated">segment.updated</option>
            <option value="approval.requested">approval.requested</option>
            <option value="approval.approved">approval.approved</option>
            <option value="flag.schedule.executed">flag.schedule.executed</option>
            <option value="flag.schedule.failed">flag.schedule.failed</option>
            <option value="guardrail.triggered">guardrail.triggered</option>
            <option value="guardrail.rearmed">guardrail.rearmed</option>
            <option value="apikey.created">apikey.created</option>
            <option value="apikey.revoked">apikey.revoked</option>
          </select>
        }
      />

      <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-xs font-mono text-text-3">Loading audit records...</div>
        ) : isError ? (
          <div className="p-4">
            <QueryErrorState title="Failed to load audit log" error={error} onRetry={() => refetch()} />
          </div>
        ) : logs.length === 0 ? (
          <EmptyState
            icon={<History size={16} />}
            title="No audit records match filter"
            description="Select another action category or perform configuration updates to generate audit history."
          />
        ) : (
          <div className="divide-y divide-border text-xs">
            {logs.map((log) => {
              const isExpanded = expandedId === log.id;
              return (
                <div key={log.id} className="hover:bg-bg-2/30 transition-colors">
                  <button
                    type="button"
                    onClick={() => toggleExpand(log.id)}
                    className="w-full text-left px-4 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-text-3 flex-shrink-0">
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-accent font-semibold">{log.action}</span>
                          <Badge variant="steel">{log.entityType}</Badge>
                          <span className="text-text-3 font-mono text-[11px]">{log.entityId.slice(0, 8)}</span>
                          {log.requestId && (
                            <span className="text-text-3 font-mono text-[10px]">req:{log.requestId.slice(0, 12)}</span>
                          )}
                        </div>
                        {log.comment && <p className="text-text-2 text-xs mt-0.5 truncate">{log.comment}</p>}
                      </div>
                    </div>

                    <div className="text-right text-text-3 font-mono text-[11px] flex-shrink-0">
                      {new Date(log.createdAt).toLocaleString()}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="px-6 pb-4 pt-1">
                      <DiffViewer
                        leftLabel="// State Before"
                        leftState={log.before}
                        rightLabel="// State After"
                        rightState={log.after}
                      />
                    </div>
                  )}
                </div>
              );
            })}

            {nextCursor && (
              <div className="p-3 bg-bg-2/40 text-center">
                <Button variant="secondary" size="sm" loading={loadingMore} onClick={loadMore}>
                  Load Older Audit Logs
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
