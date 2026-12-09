import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckSquare, Check, X, Ban, ShieldCheck } from 'lucide-react';
import { useAuth } from '../lib/authContext.js';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';

export const ApprovalsPage: React.FC = () => {
  const { projectKey = 'my-first-project' } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<'pending' | 'all'>('pending');
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);

  const { data, isLoading, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['approvals', 'paged', projectKey, statusFilter],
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
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-1">Production Approvals</h1>
          <p className="text-xs text-text-2 mt-0.5">
            Peer-reviewed change control with separation of duties and atomic revision application.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-md border border-border bg-bg-1 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setStatusFilter('pending')}
              className={`px-3 py-1 rounded transition ${
                statusFilter === 'pending' ? 'bg-bg-2 text-text-1 font-medium' : 'text-text-3 hover:text-text-1'
              }`}
            >
              Pending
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
              Environment Policies
            </Button>
          </Link>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg border text-xs flex items-center justify-between ${
            feedback.type === 'error'
              ? 'bg-danger/10 border-danger/25 text-danger'
              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
          }`}
        >
          <span>{feedback.msg}</span>
          <button onClick={() => setFeedback(null)} className="underline ml-3">Dismiss</button>
        </div>
      )}

      {isLoading ? (
        <div className="p-10 text-center text-xs text-text-3 bg-bg-1 border border-border rounded-xl">
          Loading approval queue...
        </div>
      ) : requests.length === 0 ? (
        <div className="p-12 text-center bg-bg-1 border border-border rounded-xl space-y-2">
          <CheckSquare size={24} className="mx-auto text-text-3" />
          <p className="text-sm text-text-2">No {statusFilter === 'pending' ? 'pending' : ''} approval requests.</p>
          <p className="text-xs text-text-3">
            Enable <strong>Require Approval</strong> on an environment to route flag mutations through peer review.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {requests.map((req) => {
            const isSelf = req.requester?.id === user?.id;
            const selfBlocked = req.requireSelfApprovalBlock && isSelf;
            const isPending = req.status === 'pending';

            return (
              <div key={req.id} className="bg-bg-1 border border-border rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link
                        to={`/p/${projectKey}/flags/${req.flagKey}`}
                        className="text-sm font-semibold text-text-1 hover:text-accent font-mono"
                      >
                        {req.flagKey}
                      </Link>
                      <Badge variant="neutral">{req.envKey}</Badge>
                      <Badge variant={statusVariant(req.status)} className="uppercase">
                        {req.status}
                      </Badge>
                      <span className="text-[11px] font-mono text-text-3">
                        base v{req.baseVersion}
                        {req.appliedVersion ? ` → applied v${req.appliedVersion}` : ''}
                      </span>
                    </div>
                    <p className="text-xs text-text-2">{req.comment}</p>
                    <p className="text-[11px] text-text-3 font-mono">
                      Requested by {req.requester?.name} ({req.requester?.email}) •{' '}
                      {new Date(req.createdAt).toLocaleString()}
                      {req.reviewer && ` • Reviewed by ${req.reviewer.name}`}
                    </p>
                  </div>
                </div>

                {/* Configuration Diff */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] font-mono">
                  <div className="p-3 bg-bg-2 border border-border rounded-lg max-h-48 overflow-auto">
                    <div className="text-text-3 mb-1">
                      // Current Live State (v{req.currentVersion}) —{' '}
                      {req.currentEnabled ? 'ENABLED' : 'DISABLED'}
                    </div>
                    <pre className="text-text-2">
                      {JSON.stringify({ enabled: req.currentEnabled, config: req.currentConfig }, null, 2)}
                    </pre>
                  </div>
                  <div className="p-3 bg-bg-2 border border-accent/30 rounded-lg max-h-48 overflow-auto">
                    <div className="text-accent mb-1">
                      // Proposed Change — {req.proposedEnabled ? 'ENABLED' : 'DISABLED'}
                    </div>
                    <pre className="text-text-1">
                      {JSON.stringify({ enabled: req.proposedEnabled, config: req.proposedConfig }, null, 2)}
                    </pre>
                  </div>
                </div>

                {/* Actions for Pending Requests */}
                {isPending && (
                  <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <input
                      type="text"
                      value={reviewComments[req.id] || ''}
                      onChange={(e) => setReviewComments({ ...reviewComments, [req.id]: e.target.value })}
                      placeholder="Optional review note..."
                      className="flex-1 h-8 px-3 bg-bg-2 border border-border rounded-md text-xs text-text-1"
                    />
                    <div className="flex items-center gap-2 flex-wrap">
                      {selfBlocked && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-warning mr-1">
                          <ShieldCheck size={13} /> Separation of duties: another member must approve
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
            );
          })}
          {hasNextPage && (
            <div className="flex justify-center pt-2">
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
