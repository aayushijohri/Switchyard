import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, History } from 'lucide-react';
import { apiRequest } from '../lib/api.js';

export const AuditLogPage: React.FC = () => {
  const [actionFilter, setActionFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['audit-logs', actionFilter],
    queryFn: () =>
      apiRequest<{ items: any[]; nextCursor: string | null }>(
        `/api/audit?action=${encodeURIComponent(actionFilter)}`
      ),
  });

  const toggleExpand = (id: string) => {
    setExpandedId(expandedId === id ? null : id);
  };

  const logs = data?.items || [];

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-1">Audit Trail</h1>
          <p className="text-xs text-text-2 mt-0.5">
            Immutable, append-only record of every configuration mutation committed in the organization.
          </p>
        </div>

        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="h-8 px-2.5 bg-bg-2 border border-border rounded text-xs text-text-1 focus:outline-none focus:border-accent"
        >
          <option value="">All Actions</option>
          <option value="flag.config.updated">Flag Config Updated</option>
          <option value="flag.created">Flag Created</option>
          <option value="apikey.created">API Key Created</option>
          <option value="apikey.revoked">API Key Revoked</option>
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
                  <div
                    onClick={() => toggleExpand(log.id)}
                    className="p-4 flex items-center justify-between cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-3">
                      <button className="text-text-3 hover:text-text-1">
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </button>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-accent font-semibold">{log.action}</span>
                          <span className="text-text-3 font-mono">{log.entityType} ({log.entityId.slice(0, 8)})</span>
                        </div>
                        {log.comment && <p className="text-text-2 text-xs mt-0.5">{log.comment}</p>}
                      </div>
                    </div>

                    <div className="text-right text-text-3 font-mono text-[11px]">
                      {new Date(log.createdAt).toLocaleString()}
                    </div>
                  </div>

                  {/* Expandable Before / After JSON Diff */}
                  {isExpanded && (
                    <div className="px-6 pb-4 pt-1 grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] font-mono">
                      <div className="p-3 bg-bg-2 border border-border rounded">
                        <div className="text-text-3 mb-1 font-semibold">// State Before</div>
                        <pre className="overflow-x-auto text-text-2 max-h-40">
                          {log.before ? JSON.stringify(log.before, null, 2) : 'null'}
                        </pre>
                      </div>

                      <div className="p-3 bg-bg-2 border border-accent/20 rounded">
                        <div className="text-accent mb-1 font-semibold">// State After</div>
                        <pre className="overflow-x-auto text-text-1 max-h-40">
                          {log.after ? JSON.stringify(log.after, null, 2) : 'null'}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
