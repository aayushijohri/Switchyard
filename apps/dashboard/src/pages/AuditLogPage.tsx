import React, { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';

export const AuditLogPage: React.FC = () => {
  const [actionFilter, setActionFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [extraItems, setExtraItems] = useState<any[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const { data, isLoading } = useQuery({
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
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-1">Audit Trail</h1>
          <p className="text-xs text-text-2 mt-0.5">
            Append-only history of configuration, segment, approval, schedule, and guardrail mutations.
          </p>
        </div>

        <select
          aria-label="Filter audit logs by action"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs text-text-1 focus:outline-none focus:border-accent"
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
          <option value="guardrail.triggered">guardrail.triggered</option>
          <option value="apikey.created">apikey.created</option>
          <option value="apikey.revoked">apikey.revoked</option>
        </select>
      </div>

      <div className="bg-bg-1 border border-border rounded-xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="p-8 text-center text-xs text-text-3">Loading audit records...</div>
        ) : logs.length === 0 ? (
          <div className="p-8 text-center text-xs text-text-3">No audit records match the current filter.</div>
        ) : (
          <div className="divide-y divide-border text-xs">
            {logs.map((log) => {
              const isExpanded = expandedId === log.id;
              return (
                <div key={log.id} className="hover:bg-bg-2/30 transition">
                  <button
                    type="button"
                    onClick={() => toggleExpand(log.id)}
                    className="w-full text-left p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-text-3">
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-accent font-semibold">{log.action}</span>
                          <Badge variant="neutral">{log.entityType}</Badge>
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
                    <div className="px-6 pb-4 pt-1 grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] font-mono">
                      <div className="p-3 bg-bg-2 border border-border rounded-lg">
                        <div className="text-text-3 mb-1 font-semibold">// State Before</div>
                        <pre className="overflow-x-auto text-text-2 max-h-48">
                          {log.before !== null && log.before !== undefined ? JSON.stringify(log.before, null, 2) : 'null'}
                        </pre>
                      </div>

                      <div className="p-3 bg-bg-2 border border-accent/25 rounded-lg">
                        <div className="text-accent mb-1 font-semibold">// State After</div>
                        <pre className="overflow-x-auto text-text-1 max-h-48">
                          {log.after !== null && log.after !== undefined ? JSON.stringify(log.after, null, 2) : 'null'}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {nextCursor && (
              <div className="p-3 bg-bg-2/30 text-center">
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
