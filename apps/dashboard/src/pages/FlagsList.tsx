import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Tag, Copy, Check, AlertTriangle } from 'lucide-react';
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
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // Production toggle confirmation dialog state
  const [pendingToggle, setPendingToggle] = useState<{
    flagKey: string;
    envKey: string;
    nextEnabled: boolean;
    expectedVersion: number;
  } | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['flags', projectKey, search, kindFilter],
    queryFn: () =>
      apiRequest<{ items: any[] }>(
        `/api/projects/${projectKey}/flags?search=${encodeURIComponent(search)}&kind=${kindFilter}`
      ),
  });

  const toggleMutation = useMutation({
    mutationFn: async ({
      flagKey,
      envKey,
      enabled,
      expectedVersion,
    }: {
      flagKey: string;
      envKey: string;
      enabled: boolean;
      expectedVersion: number;
    }) => {
      return await apiRequest(
        `/api/projects/${projectKey}/flags/${flagKey}/environments/${envKey}/toggle`,
        {
          method: 'POST',
          body: JSON.stringify({
            enabled,
            expectedVersion,
          }),
        }
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['flags', projectKey] });
    },
    onError: (err: any) => {
      alert(`Conflict or error: ${err.message}. Reloading latest state.`);
      queryClient.invalidateQueries({ queryKey: ['flags', projectKey] });
    },
  });

  const handleToggleClick = (flagKey: string, envKey: string, currentEnabled: boolean, version: number) => {
    const nextEnabled = !currentEnabled;
    // In production, require explicit confirmation before toggling
    if (envKey === 'production') {
      setPendingToggle({
        flagKey,
        envKey,
        nextEnabled,
        expectedVersion: version,
      });
    } else {
      toggleMutation.mutate({
        flagKey,
        envKey,
        enabled: nextEnabled,
        expectedVersion: version,
      });
    }
  };

  const confirmProductionToggle = () => {
    if (pendingToggle) {
      toggleMutation.mutate({
        flagKey: pendingToggle.flagKey,
        envKey: pendingToggle.envKey,
        enabled: pendingToggle.nextEnabled,
        expectedVersion: pendingToggle.expectedVersion,
      });
      setPendingToggle(null);
    }
  };

  const copyToClipboard = (keyStr: string) => {
    navigator.clipboard.writeText(keyStr);
    setCopiedKey(keyStr);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const flags = data?.items || [];

  return (
    <div className="space-y-6">
      {/* Page Title & Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-1">Feature Flags</h1>
          <p className="text-xs text-text-2 mt-0.5">
            Configure targeting rules, deterministic percentage rollouts, and kill switches.
          </p>
        </div>
        <Button variant="primary" size="md" onClick={() => setIsCreateOpen(true)} className="gap-1.5 self-start">
          <Plus size={14} />
          <span>Create Flag</span>
        </Button>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-3 bg-bg-1 border border-border p-2.5 rounded-lg">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-2.5 top-2.5 text-text-3" />
          <input
            type="text"
            placeholder="Search by flag name or key..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-8 pl-8 pr-3 bg-bg-2 border border-border rounded text-xs text-text-1 placeholder:text-text-3 focus:outline-none focus:border-accent"
          />
        </div>

        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
          className="h-8 px-2.5 bg-bg-2 border border-border rounded text-xs text-text-1 focus:outline-none focus:border-accent"
        >
          <option value="">All Kinds</option>
          <option value="boolean">Boolean</option>
          <option value="string">String</option>
          <option value="number">Number</option>
          <option value="json">JSON</option>
        </select>
      </div>

      {/* Flags Table */}
      <div className="bg-bg-1 border border-border rounded-xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="p-8 text-center text-xs text-text-3 animate-pulse">Loading feature flags...</div>
        ) : error ? (
          <div className="p-8 text-center text-xs text-danger">Failed to load feature flags.</div>
        ) : flags.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm text-text-2">No feature flags found in this project.</p>
            <Button variant="primary" size="sm" onClick={() => setIsCreateOpen(true)}>
              Create Your First Flag
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-bg-2/50 text-text-2 font-medium">
                  <th className="py-2.5 px-4">Flag</th>
                  <th className="py-2.5 px-3">Kind</th>
                  <th className="py-2.5 px-3">Tags</th>
                  <th className="py-2.5 px-3 text-center">Development</th>
                  <th className="py-2.5 px-3 text-center">Staging</th>
                  <th className="py-2.5 px-3 text-center">Production</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {flags.map((flag) => (
                  <tr key={flag.id} className="hover:bg-bg-2/40 transition-colors">
                    {/* Flag Name & Key */}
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
                          onClick={() => copyToClipboard(flag.key)}
                          className="hover:text-text-1 p-0.5 rounded transition"
                          title="Copy flag key"
                        >
                          {copiedKey === flag.key ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                        </button>
                      </div>
                    </td>

                    {/* Kind */}
                    <td className="py-3 px-3">
                      <Badge variant="neutral" className="capitalize">
                        {flag.kind}
                      </Badge>
                    </td>

                    {/* Tags */}
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap gap-1">
                        {(flag.tags || []).map((t: string) => (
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

                    {/* Environments Toggles */}
                    {(['development', 'staging', 'production'] as const).map((env) => {
                      const envConfig = flag.environments?.[env] || { enabled: false, version: 1, summary: 'Off' };
                      const isEnabled = envConfig.enabled;
                      return (
                        <td key={env} className="py-3 px-3 text-center">
                          <div className="inline-flex flex-col items-center gap-1">
                            <button
                              onClick={() => handleToggleClick(flag.key, env, isEnabled, envConfig.version)}
                              className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                                isEnabled ? (env === 'production' ? 'bg-danger' : 'bg-success') : 'bg-neutral-800'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 transform rounded-full bg-white transition duration-200 ease-in-out ${
                                  isEnabled ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                            <span className="text-[10px] text-text-3 truncate max-w-[80px]">
                              {envConfig.summary}
                            </span>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Production Confirmation Dialog */}
      <Modal
        isOpen={!!pendingToggle}
        onClose={() => setPendingToggle(null)}
        title="Confirm Production Change"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 p-3 rounded-lg bg-danger/10 border border-danger/20 text-danger text-xs leading-relaxed">
            <AlertTriangle size={18} className="flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Turn {pendingToggle?.nextEnabled ? 'ON' : 'OFF'} {pendingToggle?.flagKey} in production?
              </p>
              <p className="text-[11px] text-text-2 mt-1">
                {pendingToggle?.nextEnabled
                  ? 'Active rules and rollouts will immediately take effect for all live traffic.'
                  : 'All production users will immediately fall back to the configured off-variation within seconds.'}
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setPendingToggle(null)}>
              Cancel
            </Button>
            <Button
              variant={pendingToggle?.nextEnabled ? 'primary' : 'danger'}
              onClick={confirmProductionToggle}
            >
              {pendingToggle?.nextEnabled ? 'Enable in Production' : 'Turn Off in Production'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Create Flag SlideOver */}
      <CreateFlagModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        projectKey={projectKey}
        onCreated={() => queryClient.invalidateQueries({ queryKey: ['flags', projectKey] })}
      />
    </div>
  );
};
