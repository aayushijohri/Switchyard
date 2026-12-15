import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Clock, Plus, Ban, Edit3, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { useResolvedProjectKey } from '../lib/useProjectContext.js';
import { formatInTimezone, utcIsoToWallInput, zonedWallTimeToUtcIso } from '../lib/timezone.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { QueryErrorState } from '../components/ui/QueryState.js';

const TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Kolkata',
  'Asia/Tokyo',
  'Australia/Sydney',
];

export const SchedulesPage: React.FC = () => {
  const { projectKey } = useResolvedProjectKey();
  const queryClient = useQueryClient();

  const browserTz = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  }, []);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');

  const [flagKey, setFlagKey] = useState('');
  const [envKey, setEnvKey] = useState('staging');
  const [actionType, setActionType] = useState<'toggle' | 'config_update'>('toggle');
  const [proposedEnabled, setProposedEnabled] = useState(true);
  const [proposedConfigText, setProposedConfigText] = useState('');
  const [timezone, setTimezone] = useState(browserTz);
  const [scheduledWallTime, setScheduledWallTime] = useState(() =>
    utcIsoToWallInput(new Date(Date.now() + 60 * 60 * 1000), browserTz)
  );
  const [comment, setComment] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['schedules', 'paged', projectKey, statusFilter],
    enabled: Boolean(projectKey),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: '20' });
      if (statusFilter) params.set('status', statusFilter);
      if (pageParam) params.set('cursor', pageParam);
      return apiRequest<{ items: any[]; nextCursor: string | null }>(
        `/api/projects/${projectKey}/schedules?${params.toString()}`
      );
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const { data: flagsData } = useQuery({
    queryKey: ['flags', projectKey, 'all'],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/flags?limit=100`),
  });

  const { data: envsData } = useQuery({
    queryKey: ['environments', projectKey],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/environments`),
  });

  const activeFlagKey = flagKey || flagsData?.items?.[0]?.key || '';
  const { data: selectedFlagDetail } = useQuery({
    queryKey: ['flag', projectKey, activeFlagKey],
    enabled: Boolean(activeFlagKey) && isModalOpen && actionType === 'config_update',
    queryFn: () => apiRequest<any>(`/api/projects/${projectKey}/flags/${activeFlagKey}`),
  });

  const prefillConfigFromFlag = (targetEnvKey: string) => {
    const envCfg = selectedFlagDetail?.environments?.[targetEnvKey];
    if (envCfg?.config) {
      setProposedConfigText(JSON.stringify(envCfg.config, null, 2));
      return;
    }
    const matchedFlag = (flagsData?.items || []).find((f) => f.key === activeFlagKey);
    const defaultVariantKey = matchedFlag?.variants?.[0]?.key || 'true';
    const offVariantKey = matchedFlag?.variants?.[1]?.key || matchedFlag?.variants?.[0]?.key || 'false';
    setProposedConfigText(
      JSON.stringify(
        {
          offVariant: offVariantKey,
          fallthrough: { type: 'variant', variant: defaultVariantKey },
          rules: [],
        },
        null,
        2
      )
    );
  };

  const utcPreview = useMemo(() => {
    try {
      const iso = zonedWallTimeToUtcIso(scheduledWallTime, timezone);
      return { iso, error: null as string | null };
    } catch (err: any) {
      return { iso: null, error: err?.message || 'Invalid time for timezone' };
    }
  }, [scheduledWallTime, timezone]);

  const openCreateModal = () => {
    const defaultFlag = flagsData?.items?.[0]?.key || '';
    const defaultTz = browserTz;
    setEditingScheduleId(null);
    setFlagKey(defaultFlag);
    setEnvKey('staging');
    setActionType('toggle');
    setProposedEnabled(true);
    setProposedConfigText('');
    setTimezone(defaultTz);
    setScheduledWallTime(utcIsoToWallInput(new Date(Date.now() + 60 * 60 * 1000), defaultTz));
    setComment('');
    setErrorMsg('');
    setIsModalOpen(true);
  };

  const openEditModal = (s: any) => {
    setEditingScheduleId(s.id);
    setFlagKey(s.flagKey);
    setEnvKey(s.envKey);
    setActionType(s.actionType === 'config_update' ? 'config_update' : 'toggle');
    setProposedEnabled(Boolean(s.proposedEnabled));
    setProposedConfigText(s.proposedConfig ? JSON.stringify(s.proposedConfig, null, 2) : '');
    const targetTz = s.timezone || 'UTC';
    setTimezone(targetTz);
    setScheduledWallTime(utcIsoToWallInput(s.scheduledAt, targetTz));
    setComment(s.comment || '');
    setErrorMsg('');
    setIsModalOpen(true);
  };

  const handleTimezoneSwitch = (nextTz: string) => {
    if (utcPreview.iso) {
      setScheduledWallTime(utcIsoToWallInput(utcPreview.iso, nextTz));
    }
    setTimezone(nextTz);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!utcPreview.iso) {
        throw new Error(utcPreview.error || 'Please enter a valid wall-clock schedule time');
      }

      let parsedConfig: unknown = undefined;
      if (actionType === 'config_update') {
        try {
          parsedConfig = JSON.parse(proposedConfigText);
        } catch {
          throw new Error('Proposed configuration must be valid JSON');
        }
      }

      if (editingScheduleId) {
        return await apiRequest(`/api/projects/${projectKey}/schedules/${editingScheduleId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            actionType,
            proposedEnabled,
            ...(actionType === 'config_update' ? { proposedConfig: parsedConfig } : { proposedConfig: null }),
            scheduledAt: utcPreview.iso,
            timezone,
            comment: comment.trim() || undefined,
          }),
        });
      }

      return await apiRequest(`/api/projects/${projectKey}/schedules`, {
        method: 'POST',
        body: JSON.stringify({
          flagKey: activeFlagKey,
          envKey,
          actionType,
          proposedEnabled,
          ...(actionType === 'config_update' ? { proposedConfig: parsedConfig } : {}),
          scheduledAt: utcPreview.iso,
          timezone,
          comment: comment.trim() || undefined,
        }),
      });
    },
    onSuccess: () => {
      setIsModalOpen(false);
      setEditingScheduleId(null);
      setComment('');
      setErrorMsg('');
      queryClient.invalidateQueries({ queryKey: ['schedules'] });
    },
    onError: (err: any) => {
      setErrorMsg(err.message || 'Failed to save scheduled change');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest(`/api/projects/${projectKey}/schedules/${id}/cancel`, {
        method: 'POST',
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schedules'] });
    },
  });

  const schedules = data?.pages.flatMap((p) => p.items) || [];
  const flags = flagsData?.items || [];
  const envs = envsData?.items || [];

  const statusVariant = (s: string) => {
    if (s === 'completed') return 'success';
    if (s === 'pending') return 'warning';
    if (s === 'failed') return 'danger';
    return 'neutral';
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Release Safety // Timed Transitions"
        title="Scheduled Flag Changes"
        description="Schedule IANA timezone-accurate toggles and full JSON config transitions claimed atomically via PostgreSQL SKIP LOCKED."
        actions={
          <div className="flex items-center gap-2">
            <select
              aria-label="Filter schedules by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs font-mono text-text-1"
            >
              <option value="">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
              <option value="failed">Failed</option>
            </select>
            <Button
              variant="primary"
              size="sm"
              onClick={openCreateModal}
              disabled={flags.length === 0}
              className="gap-1.5"
            >
              <Plus size={14} /> Schedule Change
            </Button>
          </div>
        }
      />

      <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-xs font-mono text-text-3">Loading scheduled changes...</div>
        ) : isError ? (
          <div className="p-4">
            <QueryErrorState title="Failed to load scheduled changes" error={error} onRetry={() => refetch()} />
          </div>
        ) : schedules.length === 0 ? (
          <EmptyState
            icon={<Clock size={16} />}
            title="No scheduled flag changes"
            description="Schedule future enable, disable, or rule/rollout changes with DST-safe IANA timezone conversion."
          />
        ) : (
          <div className="divide-y divide-border text-xs">
            {schedules.map((s) => (
              <div
                key={s.id}
                className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-bg-2/30 transition-colors"
              >
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link
                      to={`/p/${projectKey}/flags/${s.flagKey}`}
                      className="font-mono font-semibold text-text-1 hover:text-accent text-sm"
                    >
                      {s.flagKey}
                    </Link>
                    <Badge variant="steel">{s.envKey}</Badge>
                    <Badge variant={statusVariant(s.status)} dot className="uppercase">
                      {s.status}
                    </Badge>
                    <Badge variant="accent" className="uppercase">
                      {s.actionType === 'config_update' ? 'Config + State' : 'Toggle'}
                    </Badge>
                    <span className="font-mono text-text-2">
                      → {s.proposedEnabled ? 'ENABLE (ON)' : 'DISABLE (OFF)'}
                    </span>
                  </div>

                  {s.comment && <p className="text-text-2">{s.comment}</p>}

                  <div className="text-[11px] font-mono text-text-3 flex flex-wrap gap-x-4 gap-y-1">
                    <span>
                      Scheduled: <strong className="text-text-1">{formatInTimezone(s.scheduledAt, s.timezone)}</strong> ({s.timezone})
                    </span>
                    <span>UTC: {s.scheduledAt}</span>
                    <span>By: {s.creator?.name}</span>
                    <span>Attempts: {s.executionAttempts ?? 0}</span>
                    {s.executedAt && (
                      <span className="text-success">
                        Executed: {formatInTimezone(s.executedAt, s.timezone)} (v{s.appliedVersion})
                      </span>
                    )}
                  </div>

                  {s.actionType === 'config_update' && s.proposedConfig && (
                    <details className="text-[11px] font-mono text-text-3">
                      <summary className="cursor-pointer hover:text-text-1">Inspect scheduled JSON payload</summary>
                      <pre className="mt-1.5 p-2.5 rounded-md bg-bg-2 border border-border text-text-2 overflow-x-auto max-h-36">
                        {JSON.stringify(s.proposedConfig, null, 2)}
                      </pre>
                    </details>
                  )}

                  {s.lastError && (
                    <div className="p-2.5 rounded-md bg-danger/10 border border-danger/25 text-danger text-[11px] font-mono flex items-start gap-1.5">
                      <AlertTriangle size={12} className="flex-shrink-0 mt-0.5" />
                      <span>Error: {s.lastError}</span>
                    </div>
                  )}
                </div>

                {s.status === 'pending' && (
                  <div className="flex items-center gap-1.5 self-start shrink-0">
                    <Button variant="secondary" size="sm" onClick={() => openEditModal(s)} className="gap-1">
                      <Edit3 size={12} /> Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => cancelMutation.mutate(s.id)}
                      className="gap-1 text-text-3 hover:text-danger"
                    >
                      <Ban size={13} /> Cancel
                    </Button>
                  </div>
                )}
              </div>
            ))}

            {hasNextPage && (
              <div className="p-3 bg-bg-2/40 flex justify-center">
                <Button variant="secondary" size="sm" onClick={() => fetchNextPage()} loading={isFetchingNextPage}>
                  Load More Schedules
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create / Edit Schedule Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingScheduleId ? 'Edit Pending Schedule' : 'Schedule Flag Change'}
        description="Wall-clock inputs convert strictly in your chosen IANA timezone into UTC."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4 text-xs"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-text-2 mb-1">Feature Flag</label>
              <select
                value={activeFlagKey}
                disabled={Boolean(editingScheduleId)}
                onChange={(e) => setFlagKey(e.target.value)}
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1 disabled:opacity-60"
              >
                {flags.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.key}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-text-2 mb-1">Environment</label>
              <select
                value={envKey}
                disabled={Boolean(editingScheduleId)}
                onChange={(e) => setEnvKey(e.target.value)}
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1 disabled:opacity-60"
              >
                {envs.map((env) => (
                  <option key={env.key} value={env.key}>
                    {env.key} {env.requireApproval ? '(Approval Req)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium text-text-2 mb-1">Schedule Change Type</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setActionType('toggle')}
                className={`py-2 rounded-md border font-mono ${
                  actionType === 'toggle'
                    ? 'bg-accent-soft border-accent text-accent font-semibold'
                    : 'bg-bg-2 border-border text-text-3'
                }`}
              >
                State Toggle Only
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionType('config_update');
                  if (!proposedConfigText) prefillConfigFromFlag(envKey);
                }}
                className={`py-2 rounded-md border font-mono ${
                  actionType === 'config_update'
                    ? 'bg-accent-soft border-accent text-accent font-semibold'
                    : 'bg-bg-2 border-border text-text-3'
                }`}
              >
                Full Config Update
              </button>
            </div>
          </div>

          <div>
            <label className="block font-medium text-text-2 mb-1">Target State</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setProposedEnabled(true)}
                className={`py-2 rounded-md border font-mono ${
                  proposedEnabled
                    ? 'bg-success/15 border-success/40 text-success font-semibold'
                    : 'bg-bg-2 border-border text-text-3'
                }`}
              >
                Enable Flag (ON)
              </button>
              <button
                type="button"
                onClick={() => setProposedEnabled(false)}
                className={`py-2 rounded-md border font-mono ${
                  !proposedEnabled ? 'bg-danger/15 border-danger/40 text-danger font-semibold' : 'bg-bg-2 border-border text-text-3'
                }`}
              >
                Disable Flag (OFF)
              </button>
            </div>
          </div>

          {actionType === 'config_update' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-medium text-text-2">Target Environment Configuration (JSON)</label>
                <button
                  type="button"
                  onClick={() => prefillConfigFromFlag(envKey)}
                  className="text-[11px] font-mono text-accent hover:underline"
                >
                  Load Current Config
                </button>
              </div>
              <textarea
                rows={6}
                value={proposedConfigText}
                onChange={(e) => setProposedConfigText(e.target.value)}
                placeholder='{"offVariant":"false","fallthrough":{"type":"variant","variant":"true"},"rules":[]}'
                className="w-full p-2.5 bg-bg-2 border border-border rounded-md font-mono text-[11px] text-text-1 focus:outline-none focus:border-accent"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-text-2 mb-1">
                Scheduled Wall-Clock Time
              </label>
              <input
                type="datetime-local"
                value={scheduledWallTime}
                onChange={(e) => setScheduledWallTime(e.target.value)}
                required
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1"
              />
            </div>
            <div>
              <label className="block font-medium text-text-2 mb-1">IANA Timezone</label>
              <select
                aria-label="Schedule timezone"
                value={timezone}
                onChange={(e) => handleTimezoneSwitch(e.target.value)}
                className="w-full h-8 px-2 bg-bg-2 border border-border rounded-md font-mono text-text-1"
              >
                {Array.from(new Set([timezone, browserTz, ...TIMEZONES])).map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="p-2.5 rounded-md bg-bg-2 border border-border text-[11px] font-mono">
            {utcPreview.iso ? (
              <span className="text-text-2">
                Converted UTC Execution: <strong className="text-accent">{utcPreview.iso}</strong>
              </span>
            ) : (
              <span className="text-danger">{utcPreview.error}</span>
            )}
          </div>

          <div>
            <label className="block font-medium text-text-2 mb-1">Comment</label>
            <input
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="e.g. Ramp holiday rollout at 00:00 America/New_York"
              className="w-full h-8 px-2.5 bg-bg-2 border border-border rounded-md text-text-1"
            />
          </div>

          {errorMsg && <NoticeBanner variant="danger">{errorMsg}</NoticeBanner>}

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saveMutation.isPending}>
              {editingScheduleId ? 'Save Changes' : 'Save Schedule'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
