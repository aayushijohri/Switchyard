import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Key, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../lib/authContext.js';
import { apiRequest } from '../lib/api.js';
import { useResolvedProjectKey } from '../lib/useProjectContext.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';
import { Input } from '../components/ui/Input.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { QueryErrorState } from '../components/ui/QueryState.js';

export const EnvironmentsPage: React.FC = () => {
  const { projectKey } = useResolvedProjectKey();
  const { role } = useAuth();
  const queryClient = useQueryClient();
  const isOwner = role === 'owner';

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [color, setColor] = useState('#F59E0B');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);

  const { data, isLoading, isError, error: queryError, refetch } = useQuery({
    queryKey: ['environments', projectKey],
    enabled: Boolean(projectKey),
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/environments`),
  });

  const policyMutation = useMutation({
    mutationFn: async ({
      envKey,
      requireApproval,
      requireSelfApprovalBlock,
    }: {
      envKey: string;
      requireApproval?: boolean;
      requireSelfApprovalBlock?: boolean;
    }) => {
      return await apiRequest(`/api/projects/${projectKey}/environments/${envKey}`, {
        method: 'PATCH',
        body: JSON.stringify({ requireApproval, requireSelfApprovalBlock }),
      });
    },
    onSuccess: (_res, vars) => {
      setBanner({ type: 'success', msg: `Updated approval policy for '${vars.envKey}'.` });
      queryClient.invalidateQueries({ queryKey: ['environments', projectKey] });
    },
    onError: (err: any) => {
      setBanner({ type: 'error', msg: err.message || 'Failed to update environment policy' });
    },
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      await apiRequest(`/api/projects/${projectKey}/environments`, {
        method: 'POST',
        body: JSON.stringify({ name, key, color }),
      });
      queryClient.invalidateQueries({ queryKey: ['environments', projectKey] });
      setIsAddOpen(false);
      setName('');
      setKey('');
    } catch (err: any) {
      setError(err.message || 'Failed to create environment');
    } finally {
      setLoading(false);
    }
  };

  const environments = data?.items || [];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Runtime & Audit // Deployment Targets"
        title="Environments & Governance"
        description="Isolate flag evaluations, snapshot versions, SDK credentials, and peer-approval locks per environment."
        actions={
          <Button variant="primary" size="sm" onClick={() => setIsAddOpen(true)} className="gap-1.5">
            <Plus size={14} /> Add Environment
          </Button>
        }
      />

      {banner && (
        <NoticeBanner variant={banner.type === 'error' ? 'danger' : 'success'} onDismiss={() => setBanner(null)}>
          {banner.msg}
        </NoticeBanner>
      )}

      <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-xs font-mono text-text-3">Loading environments...</div>
        ) : isError ? (
          <div className="p-4">
            <QueryErrorState title="Failed to load environments" error={queryError} onRetry={() => refetch()} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-bg-2/70 border-b border-border text-[11px] font-mono text-text-3 uppercase tracking-wider">
                  <th className="py-2.5 px-4 font-medium">Environment</th>
                  <th className="py-2.5 px-3 font-medium">Snapshot Version</th>
                  <th className="py-2.5 px-3 font-medium text-center">Active Keys</th>
                  <th className="py-2.5 px-3 font-medium">Require Approval</th>
                  <th className="py-2.5 px-3 font-medium">Block Self-Approval</th>
                  <th className="py-2.5 px-4 font-medium text-right">Credentials</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {environments.map((env) => (
                  <tr key={env.id} className="hover:bg-bg-2/35 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5 font-semibold text-text-1">
                        <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: env.color }} />
                        <span>{env.name}</span>
                      </div>
                      <span className="font-mono text-[11px] text-text-3">{env.key}</span>
                    </td>
                    <td className="py-3.5 px-3">
                      <Badge variant="accent">v{env.snapshotVersion}</Badge>
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono text-text-1 tabular-nums">{env.apiKeyCount}</td>
                    <td className="py-3.5 px-3">
                      <button
                        type="button"
                        disabled={!isOwner}
                        onClick={() =>
                          policyMutation.mutate({
                            envKey: env.key,
                            requireApproval: !env.requireApproval,
                          })
                        }
                        title={isOwner ? 'Toggle approval requirement' : 'Owner role required'}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-mono transition disabled:opacity-50 ${
                          env.requireApproval
                            ? 'bg-warning/10 border-warning/30 text-warning font-semibold'
                            : 'bg-bg-2 border-border text-text-3'
                        }`}
                      >
                        <Lock size={11} />
                        <span>{env.requireApproval ? 'Required' : 'Off'}</span>
                      </button>
                    </td>
                    <td className="py-3.5 px-3">
                      <button
                        type="button"
                        disabled={!isOwner || !env.requireApproval}
                        onClick={() =>
                          policyMutation.mutate({
                            envKey: env.key,
                            requireSelfApprovalBlock: !env.requireSelfApprovalBlock,
                          })
                        }
                        title={isOwner ? 'Toggle separation of duties' : 'Owner role required'}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-mono transition disabled:opacity-40 ${
                          env.requireSelfApprovalBlock && env.requireApproval
                            ? 'bg-success/10 border-success/30 text-success font-semibold'
                            : 'bg-bg-2 border-border text-text-3'
                        }`}
                      >
                        <ShieldCheck size={11} />
                        <span>{env.requireSelfApprovalBlock ? 'Enforced' : 'Allowed'}</span>
                      </button>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <Link
                        to={`/p/${projectKey}/sdk`}
                        className="inline-flex items-center gap-1 font-mono text-xs text-accent hover:underline"
                      >
                        <Key size={12} /> Manage Keys
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title="Add Environment"
        description="Creates an independent target with isolated snapshot state and API credentials."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Environment Name"
            placeholder="e.g. Quality Assurance"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setKey(
                e.target.value
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-|-$/g, '')
              );
            }}
            required
          />
          <Input
            label="Environment Key (Slug)"
            placeholder="e.g. qa"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            required
          />

          <div>
            <label className="text-xs font-medium text-text-2 block mb-1.5">Signal Color Indicator</label>
            <div className="flex items-center gap-2">
              {['#F59E0B', '#EA580C', '#22C55E', '#94A3B8', '#EF4444'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`w-6 h-6 rounded border-2 transition ${
                    color === c ? 'border-text-1 scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          {error && <NoticeBanner variant="danger">{error}</NoticeBanner>}

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setIsAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={loading}>
              Create Environment
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
