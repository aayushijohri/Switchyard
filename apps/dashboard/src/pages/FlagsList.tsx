import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Tag, Copy, Check, Archive, RotateCcw, Lock, Flag, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import { useResolvedProjectKey } from '../lib/useProjectContext.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { QueryErrorState } from '../components/ui/QueryState.js';
import { SwitchToggle } from '../components/ui/SwitchToggle.js';
import { CreateFlagModal } from './CreateFlagModal.js';

export const FlagsListPage: React.FC = () => {
  const { projectKey } = useResolvedProjectKey();
  const { role } = useAuth();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const [extraFlags, setExtraFlags] = useState<any[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const [pendingToggle, setPendingToggle] = useState<{
    flagKey: string;
    envKey: string;
    nextEnabled: boolean;
    expectedVersion: number;
    requiresApproval: boolean;
  } | null>(null);
  const [toggleComment, setToggleComment] = useState('');
  const [useEmergencyBreakGlass, setUseEmergencyBreakGlass] = useState(false);

  const { data: envsData } = useQuery({
    queryKey: ['environments', projectKey],
    enabled: Boolean(projectKey),
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/environments`),
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['flags', projectKey, search, kindFilter, showArchived],
    enabled: Boolean(projectKey),
    queryFn: () =>
      apiRequest<{ items: any[]; nextCursor: string | null }>(
        `/api/projects/${projectKey}/flags?search=${encodeURIComponent(search)}&kind=${kindFilter}&archived=${showArchived}&limit=25`
      ),
  });

  useEffect(() => {
    setExtraFlags([]);
    setNextCursor(data?.nextCursor ?? null);
  }, [data]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await apiRequest<{ items: any[]; nextCursor: string | null }>(
        `/api/projects/${projectKey}/flags?search=${encodeURIComponent(search)}&kind=${kindFilter}&archived=${showArchived}&limit=25&cursor=${encodeURIComponent(nextCursor)}`
      );
      setExtraFlags((prev) => [...prev, ...res.items]);
      setNextCursor(res.nextCursor);
    } catch (err: any) {
      setBannerError(err.message || 'Failed to load next page');
    } finally {
      setLoadingMore(false);
    }
  };

  const envsByKey = new Map((envsData?.items || []).map((e: any) => [e.key, e]));

  const toggleMutation = useMutation({
    mutationFn: async ({
      flagKey,
      envKey,
      enabled,
      expectedVersion,
      comment,
      requiresApproval,
      emergencyDisable,
    }: {
      flagKey: string;
      envKey: string;
      enabled: boolean;
      expectedVersion: number;
      comment?: string;
      requiresApproval: boolean;
      emergencyDisable?: boolean;
    }) => {
      if (requiresApproval && !emergencyDisable) {
        const flagRes = await apiRequest<any>(`/api/projects/${projectKey}/flags/${flagKey}`);
        const envCfg = flagRes.environments?.[envKey]?.config;
        return await apiRequest(`/api/projects/${projectKey}/approvals`, {
          method: 'POST',
          body: JSON.stringify({
            flagKey,
            envKey,
            baseVersion: expectedVersion,
            proposedEnabled: enabled,
            proposedConfig: envCfg,
            comment: comment || `Toggle flag ${enabled ? 'ON' : 'OFF'} in ${envKey}`,
          }),
        });
      }
      return await apiRequest(
        `/api/projects/${projectKey}/flags/${flagKey}/environments/${envKey}/toggle`,
        {
          method: 'POST',
          body: JSON.stringify({
            enabled,
            expectedVersion,
            ...(emergencyDisable ? { emergencyDisable: true, reason: comment } : { comment }),
          }),
        }
      );
    },
    onSuccess: (_res, vars) => {
      setBannerError(null);
      if (vars.emergencyDisable) {
        setBannerSuccess(`Emergency kill switch disabled '${vars.flagKey}' in ${vars.envKey} (audited break-glass).`);
      } else if (vars.requiresApproval) {
        setBannerSuccess(`Approval request submitted for '${vars.flagKey}' in ${vars.envKey}.`);
        queryClient.invalidateQueries({ queryKey: ['approvals', projectKey] });
      } else {
        setBannerSuccess(`Updated '${vars.flagKey}' (${vars.envKey}) to ${vars.enabled ? 'ON' : 'OFF'}.`);
      }
      queryClient.invalidateQueries({ queryKey: ['flags', projectKey] });
    },
    onError: (err: any) => {
      setBannerError(err.message || 'Failed to toggle flag');
      queryClient.invalidateQueries({ queryKey: ['flags', projectKey] });
    },
  });

  const archiveMutation = useMutation({
    mutationFn: async ({ flagKey, archived }: { flagKey: string; archived: boolean }) => {
      return await apiRequest(`/api/projects/${projectKey}/flags/${flagKey}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived }),
      });
    },
    onSuccess: (_res, vars) => {
      setBannerError(null);
      setBannerSuccess(vars.archived ? `Archived flag '${vars.flagKey}'.` : `Restored flag '${vars.flagKey}'.`);
      queryClient.invalidateQueries({ queryKey: ['flags', projectKey] });
    },
    onError: (err: any) => {
      setBannerError(err.message || 'Failed to update flag archive state');
    },
  });

  const handleToggleClick = (flagKey: string, envKey: string, currentEnabled: boolean, version: number) => {
    const nextEnabled = !currentEnabled;
    const envMeta = envsByKey.get(envKey);
    const requiresApproval = Boolean(envMeta?.requireApproval);

    if (envKey === 'production' || requiresApproval) {
      setToggleComment('');
      setUseEmergencyBreakGlass(false);
      setPendingToggle({
        flagKey,
        envKey,
        nextEnabled,
        expectedVersion: version,
        requiresApproval,
      });
    } else {
      toggleMutation.mutate({
        flagKey,
        envKey,
        enabled: nextEnabled,
        expectedVersion: version,
        requiresApproval: false,
      });
    }
  };

  const confirmToggle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingToggle) return;
    const isBreakGlass = Boolean(
      useEmergencyBreakGlass && pendingToggle.requiresApproval && !pendingToggle.nextEnabled && role === 'owner'
    );
    if (isBreakGlass && toggleComment.trim().length < 5) {
      setBannerError('Emergency break-glass disable requires an audit reason of at least 5 characters.');
      return;
    }
    toggleMutation.mutate({
      flagKey: pendingToggle.flagKey,
      envKey: pendingToggle.envKey,
      enabled: pendingToggle.nextEnabled,
      expectedVersion: pendingToggle.expectedVersion,
      comment: toggleComment.trim() || undefined,
      requiresApproval: pendingToggle.requiresApproval,
      emergencyDisable: isBreakGlass,
    });
    setPendingToggle(null);
  };

  const copyToClipboard = (keyStr: string) => {
    navigator.clipboard?.writeText(keyStr);
    setCopiedKey(keyStr);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const flags = [...(data?.items || []), ...extraFlags];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Control Plane // Feature Flags"
        title="Feature Flags"
        description="Manage typed switches, ordered targeting rules, deterministic percentage rollouts, and environment kill switches."
        actions={
          <Button variant="primary" size="md" onClick={() => setIsCreateOpen(true)} className="gap-1.5">
            <Plus size={14} />
            <span>Create Flag</span>
          </Button>
        }
      >
        {/* Integrated Filter & Kind Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search size={14} className="absolute left-2.5 top-2 text-text-3" />
            <input
              type="text"
              placeholder="Filter flags by key or name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-8 pl-8 pr-3 bg-bg-1 border border-border rounded-md text-xs text-text-1 placeholder:text-text-3 focus:outline-none focus:border-accent"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by flag kind"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
              className="h-8 px-2.5 bg-bg-1 border border-border rounded-md text-xs font-mono text-text-1 focus:outline-none focus:border-accent"
            >
              <option value="">All Kinds</option>
              <option value="boolean">Boolean</option>
              <option value="string">String</option>
              <option value="number">Number</option>
              <option value="json">JSON</option>
            </select>

            <div className="flex items-center rounded-md border border-border bg-bg-1 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setShowArchived(false)}
                className={`px-2.5 py-1 rounded transition ${
                  !showArchived ? 'bg-bg-2 text-text-1 font-medium' : 'text-text-3 hover:text-text-1'
                }`}
              >
                Active
              </button>
              <button
                type="button"
                onClick={() => setShowArchived(true)}
                className={`px-2.5 py-1 rounded transition ${
                  showArchived ? 'bg-bg-2 text-text-1 font-medium' : 'text-text-3 hover:text-text-1'
                }`}
              >
                Archived
              </button>
            </div>
          </div>
        </div>
      </PageHeader>

      {bannerError && (
        <NoticeBanner variant="danger" onDismiss={() => setBannerError(null)}>
          {bannerError}
        </NoticeBanner>
      )}
      {bannerSuccess && (
        <NoticeBanner variant="success" onDismiss={() => setBannerSuccess(null)}>
          {bannerSuccess}
        </NoticeBanner>
      )}

      {/* Release Matrix Table */}
      <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-xs font-mono text-text-3">Loading feature flags...</div>
        ) : error ? (
          <div className="p-4">
            <QueryErrorState title="Failed to load feature flags" error={error} onRetry={() => refetch()} />
          </div>
        ) : flags.length === 0 ? (
          <EmptyState
            icon={<Flag size={16} />}
            title={showArchived ? 'No archived flags' : 'No feature flags match your filter'}
            description={
              showArchived
                ? 'Archived flags are safely preserved here and can be restored anytime.'
                : 'Create a flag to begin controlling runtime behavior across environments.'
            }
            action={
              !showArchived ? (
                <Button variant="primary" size="sm" onClick={() => setIsCreateOpen(true)}>
                  Create Your First Flag
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-bg-2/70 text-[11px] font-mono text-text-3 uppercase tracking-wider">
                  <th className="py-2.5 px-4 font-medium">Flag & Identity</th>
                  <th className="py-2.5 px-3 font-medium">Kind</th>
                  <th className="py-2.5 px-3 font-medium text-center border-l border-border/60">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-steel" /> Dev
                    </span>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-center border-l border-border/60">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-warning" /> Staging
                    </span>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-center border-l border-border/60 bg-accent/5 text-accent">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                      Production
                      {envsByKey.get('production')?.requireApproval && (
                        <span title="Approval required">
                          <Lock size={11} className="text-warning" />
                        </span>
                      )}
                    </span>
                  </th>
                  <th className="py-2.5 px-4 font-medium text-right border-l border-border/60">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {flags.map((flag) => (
                  <tr key={flag.id} className="hover:bg-bg-2/35 transition-colors">
                    <td className="py-3 px-4 min-w-[240px]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            to={`/p/${projectKey}/flags/${flag.key}`}
                            className="font-semibold text-text-1 hover:text-accent transition-colors block truncate"
                          >
                            {flag.name}
                          </Link>
                          <div className="flex items-center gap-1.5 mt-0.5 text-text-3 font-mono text-[11px]">
                            <span>{flag.key}</span>
                            <button
                              type="button"
                              onClick={() => copyToClipboard(flag.key)}
                              className="hover:text-text-1 p-0.5 rounded transition"
                              title="Copy flag key"
                              aria-label={`Copy key ${flag.key}`}
                            >
                              {copiedKey === flag.key ? <Check size={11} className="text-success" /> : <Copy size={11} />}
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1 justify-end max-w-[140px]">
                          {(flag.tags || []).slice(0, 2).map((t: string) => (
                            <span
                              key={t}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-bg-2 text-text-3 border border-border"
                            >
                              <Tag size={8} />
                              {t}
                            </span>
                          ))}
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <Badge variant="steel" className="capitalize">
                        {flag.kind}
                      </Badge>
                    </td>

                    {(['development', 'staging', 'production'] as const).map((env) => {
                      const envConfig = flag.environments?.[env] || { enabled: false, version: 1, summary: 'Off' };
                      const isEnabled = Boolean(envConfig.enabled);
                      return (
                        <td
                          key={env}
                          className={`py-3 px-3 text-center border-l border-border/50 ${
                            env === 'production' ? 'bg-accent/[0.02]' : ''
                          }`}
                        >
                          <div className="inline-flex flex-col items-center gap-1">
                            <SwitchToggle
                              checked={isEnabled}
                              disabled={showArchived}
                              tone={env === 'production' ? 'production' : 'standard'}
                              ariaLabel={`Toggle ${flag.key} in ${env}`}
                              onChange={() => handleToggleClick(flag.key, env, isEnabled, envConfig.version)}
                            />
                            <span className="text-[10px] text-text-3 truncate max-w-[100px] font-mono">
                              {envConfig.summary}
                            </span>
                          </div>
                        </td>
                      );
                    })}

                    <td className="py-3 px-4 text-right border-l border-border/50">
                      <div className="inline-flex items-center gap-1">
                        <Link to={`/p/${projectKey}/flags/${flag.key}`}>
                          <Button variant="secondary" size="sm">Configure</Button>
                        </Link>
                        <button
                          type="button"
                          onClick={() => archiveMutation.mutate({ flagKey: flag.key, archived: !showArchived })}
                          className="p-1.5 rounded text-text-3 hover:text-text-1 hover:bg-bg-2 transition"
                          title={showArchived ? 'Restore flag' : 'Archive flag'}
                          aria-label={showArchived ? `Restore ${flag.key}` : `Archive ${flag.key}`}
                        >
                          {showArchived ? <RotateCcw size={13} /> : <Archive size={13} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {nextCursor && (
              <div className="p-3 border-t border-border bg-bg-2/30 text-center">
                <Button variant="secondary" size="sm" loading={loadingMore} onClick={loadMore}>
                  Load More Flags
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create Flag Drawer */}
      <CreateFlagModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        projectKey={projectKey}
        onCreated={() => queryClient.invalidateQueries({ queryKey: ['flags', projectKey] })}
      />

      {/* Production / Approval Confirmation Modal */}
      <Modal
        isOpen={Boolean(pendingToggle)}
        onClose={() => setPendingToggle(null)}
        title={
          useEmergencyBreakGlass && pendingToggle?.requiresApproval && !pendingToggle?.nextEnabled
            ? `Emergency Kill Switch (${pendingToggle.envKey})`
            : pendingToggle?.requiresApproval
            ? `Submit Approval Request (${pendingToggle.envKey})`
            : `Confirm ${pendingToggle?.envKey} Toggle`
        }
        description={
          useEmergencyBreakGlass && pendingToggle?.requiresApproval && !pendingToggle?.nextEnabled
            ? 'Immediate owner break-glass disable bypassing approval policy. Strictly logged in immutable audit history.'
            : pendingToggle?.requiresApproval
            ? `${pendingToggle.envKey} requires peer approval before changes take effect.`
            : 'Changing live flag state impacts connected SDK snapshots on the next refresh cycle.'
        }
      >
        <form onSubmit={confirmToggle} className="space-y-4">
          <NoticeBanner variant={useEmergencyBreakGlass ? 'danger' : 'warning'}>
            <span className="font-mono font-semibold">{pendingToggle?.flagKey}</span> will be set to{' '}
            <strong className="font-mono">{pendingToggle?.nextEnabled ? 'ON' : 'OFF'}</strong> in{' '}
            <span className="font-mono">{pendingToggle?.envKey}</span>.
          </NoticeBanner>

          {pendingToggle?.requiresApproval && !pendingToggle?.nextEnabled && role === 'owner' && (
            <label className="flex items-start gap-2.5 p-3 rounded-md bg-danger/10 border border-danger/30 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={useEmergencyBreakGlass}
                onChange={(e) => setUseEmergencyBreakGlass(e.target.checked)}
                className="mt-0.5 accent-danger"
              />
              <span className="space-y-0.5">
                <span className="font-semibold text-danger flex items-center gap-1.5">
                  <ShieldAlert size={13} /> Execute Emergency Kill Switch immediately (Owner break-glass)
                </span>
                <span className="block text-text-2">
                  Disables this flag right away without waiting for peer approval. Audit log records your identity and reason.
                </span>
              </span>
            </label>
          )}

          <div>
            <label className="block text-xs font-medium text-text-2 mb-1">
              {useEmergencyBreakGlass ? 'Incident / Break-Glass Reason (min 5 chars)' : 'Change Reason'}{' '}
              {(pendingToggle?.requiresApproval || useEmergencyBreakGlass) && <span className="text-danger">*</span>}
            </label>
            <input
              type="text"
              value={toggleComment}
              onChange={(e) => setToggleComment(e.target.value)}
              placeholder={
                useEmergencyBreakGlass
                  ? 'e.g. Incident #412: elevated checkout 5xx errors'
                  : 'e.g. Emergency kill switch or progressive rollout toggle'
              }
              required={pendingToggle?.requiresApproval || useEmergencyBreakGlass}
              minLength={useEmergencyBreakGlass ? 5 : undefined}
              className="w-full h-8 px-2.5 bg-bg-2 border border-border rounded-md text-xs text-text-1 focus:outline-none focus:border-accent"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setPendingToggle(null)}>
              Cancel
            </Button>
            <Button type="submit" variant={pendingToggle?.nextEnabled ? 'primary' : 'danger'}>
              {useEmergencyBreakGlass && !pendingToggle?.nextEnabled
                ? 'Execute Emergency Disable'
                : pendingToggle?.requiresApproval
                ? 'Submit for Approval'
                : 'Confirm Toggle'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
