import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Tag, Copy, Check, AlertTriangle, Archive, RotateCcw, Lock } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';
import { CreateFlagModal } from './CreateFlagModal.js';

export const FlagsListPage: React.FC = () => {
  const { projectKey = 'my-first-project' } = useParams();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Pagination items accumulation
  const [extraFlags, setExtraFlags] = useState<any[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // Production / Approval toggle dialog state
  const [pendingToggle, setPendingToggle] = useState<{
    flagKey: string;
    envKey: string;
    nextEnabled: boolean;
    expectedVersion: number;
    requiresApproval: boolean;
  } | null>(null);
  const [toggleComment, setToggleComment] = useState('');

  const { data: envsData } = useQuery({
    queryKey: ['environments', projectKey],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/environments`),
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['flags', projectKey, search, kindFilter, showArchived],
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
    }: {
      flagKey: string;
      envKey: string;
      enabled: boolean;
      expectedVersion: number;
      comment?: string;
      requiresApproval: boolean;
    }) => {
      if (requiresApproval) {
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
            comment,
          }),
        }
      );
    },
    onSuccess: (_res, vars) => {
      setBannerError(null);
      if (vars.requiresApproval) {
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
    toggleMutation.mutate({
      flagKey: pendingToggle.flagKey,
      envKey: pendingToggle.envKey,
      enabled: pendingToggle.nextEnabled,
      expectedVersion: pendingToggle.expectedVersion,
      comment: toggleComment.trim() || undefined,
      requiresApproval: pendingToggle.requiresApproval,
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
    <div className="space-y-6 max-w-6xl">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-1">Feature Flags</h1>
          <p className="text-xs text-text-2 mt-0.5">
            Configure targeting rules, deterministic percentage rollouts, and environment kill switches.
          </p>
        </div>
        <Button variant="primary" size="md" onClick={() => setIsCreateOpen(true)} className="gap-1.5 self-start">
          <Plus size={14} />
          <span>Create Flag</span>
        </Button>
      </div>

      {bannerError && (
        <div className="p-3 rounded-lg bg-danger/10 border border-danger/25 text-danger text-xs flex items-center justify-between">
          <span>{bannerError}</span>
          <button onClick={() => setBannerError(null)} className="underline ml-3">Dismiss</button>
        </div>
      )}
      {bannerSuccess && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 text-xs flex items-center justify-between">
          <span>{bannerSuccess}</span>
          <button onClick={() => setBannerSuccess(null)} className="underline ml-3">Dismiss</button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5 bg-bg-1 border border-border p-2.5 rounded-lg">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-2.5 top-2 text-text-3" />
          <input
            type="text"
            placeholder="Search by flag name or key..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-8 pl-8 pr-3 bg-bg-2 border border-border rounded-md text-xs text-text-1 placeholder:text-text-3 focus:outline-none focus:border-accent"
          />
        </div>

        <select
          aria-label="Filter by flag kind"
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
          className="h-8 px-2.5 bg-bg-2 border border-border rounded-md text-xs text-text-1 focus:outline-none focus:border-accent"
        >
          <option value="">All Kinds</option>
          <option value="boolean">Boolean</option>
          <option value="string">String</option>
          <option value="number">Number</option>
          <option value="json">JSON</option>
        </select>

        <div className="flex items-center rounded-md border border-border bg-bg-2 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setShowArchived(false)}
            className={`px-2.5 py-1 rounded transition ${!showArchived ? 'bg-bg-1 text-text-1 font-medium shadow-xs' : 'text-text-3 hover:text-text-1'}`}
          >
            Active
          </button>
          <button
            type="button"
            onClick={() => setShowArchived(true)}
            className={`px-2.5 py-1 rounded transition ${showArchived ? 'bg-bg-1 text-text-1 font-medium shadow-xs' : 'text-text-3 hover:text-text-1'}`}
          >
            Archived
          </button>
        </div>
      </div>

      {/* Flags Table */}
      <div className="bg-bg-1 border border-border rounded-xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="p-10 text-center text-xs text-text-3">Loading feature flags...</div>
        ) : error ? (
          <div className="p-8 text-center text-xs text-danger">Failed to load feature flags.</div>
        ) : flags.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm text-text-2">
              {showArchived ? 'No archived flags in this project.' : 'No feature flags match your current filter.'}
            </p>
            {!showArchived && (
              <Button variant="primary" size="sm" onClick={() => setIsCreateOpen(true)}>
                Create Your First Flag
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-bg-2/60 text-text-2 font-medium">
                  <th className="py-2.5 px-4">Flag</th>
                  <th className="py-2.5 px-3">Kind</th>
                  <th className="py-2.5 px-3">Tags</th>
                  <th className="py-2.5 px-3 text-center">Development</th>
                  <th className="py-2.5 px-3 text-center">Staging</th>
                  <th className="py-2.5 px-3 text-center">
                    <span className="inline-flex items-center gap-1">
                      Production
                      {envsByKey.get('production')?.requireApproval && (
                        <span title="Approval required" className="inline-flex">
                          <Lock size={11} className="text-warning" />
                        </span>
                      )}
                    </span>
                  </th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {flags.map((flag) => (
                  <tr key={flag.id} className="hover:bg-bg-2/40 transition-colors">
                    <td className="py-3 px-4">
                      <Link
                        to={`/p/${projectKey}/flags/${flag.key}`}
                        className="font-medium text-text-1 hover:text-accent transition-colors block"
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
                          {copiedKey === flag.key ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                        </button>
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <Badge variant="neutral" className="capitalize">
                        {flag.kind}
                      </Badge>
                    </td>

                    <td className="py-3 px-3">
                      <div className="flex flex-wrap gap-1">
                        {(flag.tags || []).slice(0, 3).map((t: string) => (
                          <span
                            key={t}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-bg-2 text-text-3 border border-border"
                          >
                            <Tag size={9} />
                            {t}
                          </span>
                        ))}
                      </div>
                    </td>

                    {(['development', 'staging', 'production'] as const).map((env) => {
                      const envConfig = flag.environments?.[env] || { enabled: false, version: 1, summary: 'Off' };
                      const isEnabled = envConfig.enabled;
                      return (
                        <td key={env} className="py-3 px-3 text-center">
                          <div className="inline-flex flex-col items-center gap-1">
                            <button
                              type="button"
                              disabled={showArchived}
                              aria-label={`Toggle ${flag.key} in ${env}`}
                              onClick={() => handleToggleClick(flag.key, env, isEnabled, envConfig.version)}
                              className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40 ${
                                isEnabled ? (env === 'production' ? 'bg-danger' : 'bg-success') : 'bg-bg-3 border border-border-strong'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                                  isEnabled ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                            <span className="text-[10px] text-text-3 truncate max-w-[90px] font-mono">
                              {envConfig.summary}
                            </span>
                          </div>
                        </td>
                      );
                    })}

                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Link to={`/p/${projectKey}/flags/${flag.key}`}>
                          <Button variant="ghost" size="sm">Configure</Button>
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
          pendingToggle?.requiresApproval
            ? `Submit Approval Request (${pendingToggle.envKey})`
            : `Confirm ${pendingToggle?.envKey} Toggle`
        }
        description={
          pendingToggle?.requiresApproval
            ? `${pendingToggle.envKey} requires peer approval before changes take effect.`
            : 'Changing live flag state impacts active SDK evaluations immediately on next poll.'
        }
      >
        <form onSubmit={confirmToggle} className="space-y-4">
          <div className="p-3 rounded-lg bg-warning/10 border border-warning/25 text-warning text-xs flex items-start gap-2.5">
            <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" />
            <div>
              <strong>{pendingToggle?.flagKey}</strong> will be set to{' '}
              <span className="font-mono font-semibold">{pendingToggle?.nextEnabled ? 'ON' : 'OFF'}</span> in{' '}
              <span className="font-mono">{pendingToggle?.envKey}</span>.
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-text-2 mb-1">
              Change Reason {pendingToggle?.requiresApproval && <span className="text-danger">*</span>}
            </label>
            <input
              type="text"
              value={toggleComment}
              onChange={(e) => setToggleComment(e.target.value)}
              placeholder="e.g. Emergency kill switch or progressive rollout toggle"
              required={pendingToggle?.requiresApproval}
              className="w-full h-8 px-2.5 bg-bg-2 border border-border rounded-md text-xs text-text-1 focus:outline-none focus:border-accent"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setPendingToggle(null)}>
              Cancel
            </Button>
            <Button type="submit" variant={pendingToggle?.nextEnabled ? 'primary' : 'danger'}>
              {pendingToggle?.requiresApproval ? 'Submit for Approval' : 'Confirm Toggle'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
