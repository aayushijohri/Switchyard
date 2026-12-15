import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckSquare, Check, X, Ban, ShieldCheck } from 'lucide-react';
import { useAuth } from '../lib/authContext.js';
import { apiRequest } from '../lib/api.js';
import { useResolvedProjectKey } from '../lib/useProjectContext.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { DiffViewer } from '../components/ui/DiffViewer.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { QueryErrorState } from '../components/ui/QueryState.js';

export const ApprovalsPage: React.FC = () => {
  const { projectKey } = useResolvedProjectKey();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<'pending' | 'all'>('pending');
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);

  const { data, isLoading, isError, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['approvals', 'paged', projectKey, statusFilter],
    enabled: Boolean(projectKey),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: '20' });
      if (statusFilter === 'pending') params.set('status', 'pending');
      if (pageParam) params.set('cursor', pageParam);
      return apiRequest<{ items: any[]; nextCursor: string | null }>(
        `/api/projects/${projectKey}/approvals?${params.toString()}`
      );
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const actionMutation = useMutation({
    mutationFn: async ({
      id,
      action,
      comment,
    }: {
      id: string;
      action: 'approve' | 'reject' | 'cancel';
      comment?: string;
    }) => {
      return await apiRequest(`/api/projects/${projectKey}/approvals/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ comment }),
      });
    },
    onSuccess: (_res, vars) => {
      setFeedback({
        type: 'success',
        msg:
          vars.action === 'approve'
            ? 'Change approved and atomically applied.'
            : vars.action === 'reject'
            ? 'Change request rejected.'
            : 'Change request cancelled.',
      });
      queryClient.invalidateQueries({ queryKey: ['approvals'] });
      queryClient.invalidateQueries({ queryKey: ['flags', projectKey] });
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', msg: err.message || 'Approval action failed' });
    },
  });

  const requests = data?.pages.flatMap((p) => p.items) || [];

  const statusVariant = (status: string) => {
    if (status === 'applied') return 'success';
    if (status === 'pending') return 'warning';
    if (status === 'rejected' || status === 'failed') return 'danger';
    return 'neutral';
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Release Safety // Peer Change Review"
        title="Production Approvals"
        description="Inspect configuration diffs, enforce separation of duties, and apply version-locked flag updates atomically."
        actions={
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-md border border-border bg-bg-1 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setStatusFilter('pending')}
                className={`px-3 py-1 rounded transition ${
                  statusFilter === 'pending' ? 'bg-bg-2 text-text-1 font-medium' : 'text-text-3 hover:text-text-1'
                }`}
              >
                Pending Queue
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1 rounded transition ${
                  statusFilter === 'all' ? 'bg-bg-2 text-text-1 font-medium' : 'text-text-3 hover:text-text-1'
                }`}
              >
                All History
              </button>
            </div>
            <Link to={`/p/${projectKey}/environments`}>
              <Button variant="secondary" size="sm">
                Policies
              </Button>
            </Link>
          </div>
        }
      />

      {feedback && (
        <NoticeBanner variant={feedback.type === 'error' ? 'danger' : 'success'} onDismiss={() => setFeedback(null)}>
          {feedback.msg}
        </NoticeBanner>
      )}

      {isLoading ? (
        <div className="p-10 text-center text-xs font-mono text-text-3 bg-bg-1 border border-border rounded-lg">
          Loading approval queue...
        </div>
      ) : isError ? (
        <QueryErrorState title="Failed to load approval requests" error={error} onRetry={() => refetch()} />
      ) : requests.length === 0 ? (
        <div className="bg-bg-1 border border-border rounded-lg">
          <EmptyState
            icon={<CheckSquare size={16} />}
            title={`No ${statusFilter === 'pending' ? 'pending ' : ''}approval requests`}
            description="Enable Require Approval on an environment to route flag mutations through peer change control."
          />
        </div>
      ) : (
        <div className="space-y-4">
          {requests.map((req) => {
            const isSelf = req.requester?.id === user?.id;
            const selfBlocked = req.requireSelfApprovalBlock && isSelf;
            const isPending = req.status === 'pending';

            return (
              <div key={req.id} className="bg-bg-1 border border-border rounded-lg overflow-hidden">
                {/* Ticket Header Bar */}
                <div className="px-5 py-3.5 bg-bg-2/50 border-b border-border flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link
                        to={`/p/${projectKey}/flags/${req.flagKey}`}
                        className="text-sm font-semibold text-text-1 hover:text-accent font-mono"
                      >
                        {req.flagKey}
                      </Link>
                      <Badge variant="steel">{req.envKey}</Badge>
                      <Badge variant={statusVariant(req.status)} dot className="uppercase">
                        {req.status}
                      </Badge>
                      <span className="text-[11px] font-mono text-text-3">
                        base v{req.baseVersion}
                        {req.appliedVersion ? ` → applied v${req.appliedVersion}` : ''}
                      </span>
                    </div>
                    <p className="text-xs text-text-2">{req.comment}</p>
                  </div>

                  <div className="text-right text-[11px] text-text-3 font-mono space-y-0.5">
                    <div>
                      Requested by <span className="text-text-1">{req.requester?.name}</span> ({req.requester?.email})
                    </div>
                    <div>
                      {new Date(req.createdAt).toLocaleString()}
                      {req.reviewer && ` • Reviewed by ${req.reviewer.name}`}
                    </div>
                  </div>
                </div>

                {/* Configuration Diff */}
                <div className="p-5 space-y-4">
                  <DiffViewer
                    leftLabel={`// Current Live State (v${req.currentVersion}) — ${req.currentEnabled ? 'ENABLED' : 'DISABLED'}`}
                    leftState={{ enabled: req.currentEnabled, config: req.currentConfig }}
                    rightLabel={`// Proposed Change — ${req.proposedEnabled ? 'ENABLED' : 'DISABLED'}`}
                    rightState={{ enabled: req.proposedEnabled, config: req.proposedConfig }}
                  />

                  {isPending && (
                    <div className="pt-3 border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <input
                        type="text"
                        value={reviewComments[req.id] || ''}
                        onChange={(e) => setReviewComments({ ...reviewComments, [req.id]: e.target.value })}
                        placeholder="Optional review note..."
                        className="flex-1 h-8 px-3 bg-bg-2 border border-border rounded-md text-xs text-text-1 focus:outline-none focus:border-accent"
                      />
                      <div className="flex items-center gap-2 flex-wrap">
                        {selfBlocked && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-warning mr-1">
                            <ShieldCheck size={13} /> Separation of duties enforced
                          </span>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => actionMutation.mutate({ id: req.id, action: 'cancel' })}
                          className="gap-1"
                        >
                          <Ban size={12} /> Cancel
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() =>
                            actionMutation.mutate({
                              id: req.id,
                              action: 'reject',
                              comment: reviewComments[req.id],
                            })
                          }
                          className="gap-1"
                        >
                          <X size={12} /> Reject
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={selfBlocked}
                          onClick={() =>
                            actionMutation.mutate({
                              id: req.id,
                              action: 'approve',
                              comment: reviewComments[req.id],
                            })
                          }
                          className="gap-1"
                        >
                          <Check size={12} /> Approve & Apply
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {hasNextPage && (
            <div className="flex justify-center pt-1">
              <Button variant="secondary" size="sm" onClick={() => fetchNextPage()} loading={isFetchingNextPage}>
                Load More Requests
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
