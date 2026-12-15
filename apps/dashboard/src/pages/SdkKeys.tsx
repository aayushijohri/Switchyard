import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Copy, Check, Terminal, Trash2, Key } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { useResolvedProjectKey } from '../lib/useProjectContext.js';
import { SDK_API_BASE_URL } from '../lib/env.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';
import { Input } from '../components/ui/Input.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { QueryErrorState } from '../components/ui/QueryState.js';

export const SdkKeysPage: React.FC = () => {
  const { projectKey } = useResolvedProjectKey();
  const queryClient = useQueryClient();

  const [activeEnv, setActiveEnv] = useState<'development' | 'staging' | 'production'>('development');
  const [sdkTab, setSdkTab] = useState<'node' | 'react'>('node');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [keyType, setKeyType] = useState<'server' | 'client'>('server');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<{ id: string; name: string } | null>(null);
  const [actionError, setActionError] = useState('');

  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const { data, isLoading, isError, error: queryError, refetch } = useQuery({
    queryKey: ['api-keys', projectKey, activeEnv],
    enabled: Boolean(projectKey),
    queryFn: () =>
      apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/environments/${activeEnv}/api-keys`),
  });

  const revokeMutation = useMutation({
    mutationFn: async (keyId: string) => {
      return await apiRequest(
        `/api/projects/${projectKey}/environments/${activeEnv}/api-keys/${keyId}/revoke`,
        { method: 'POST' }
      );
    },
    onSuccess: () => {
      setRevokeTarget(null);
      setActionError('');
      queryClient.invalidateQueries({ queryKey: ['api-keys', projectKey, activeEnv] });
    },
    onError: (err: any) => {
      setRevokeTarget(null);
      setActionError(err.message || 'Failed to revoke key');
    },
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await apiRequest(`/api/projects/${projectKey}/environments/${activeEnv}/api-keys`, {
        method: 'POST',
        body: JSON.stringify({ name: keyName, type: keyType }),
      });

      queryClient.invalidateQueries({ queryKey: ['api-keys', projectKey, activeEnv] });
      setIsCreateOpen(false);
      setKeyName('');
      setNewlyCreatedKey(res.key);
    } catch (err: any) {
      setError(err.message || 'Failed to generate key');
    } finally {
      setLoading(false);
    }
  };

  const copyText = (txt: string, kind: 'key' | 'code') => {
    navigator.clipboard?.writeText(txt);
    if (kind === 'key') {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } else {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const keys = data?.items || [];
  const serverKeyHint = keys.find((k) => k.type === 'server' && !k.revokedAt)?.prefix || 'sy_srv_your_key_here';
  const clientKeyHint = keys.find((k) => k.type === 'client' && !k.revokedAt)?.prefix || 'sy_cli_your_key_here';

  const nodeSnippet = `import { SwitchyardClient } from '@switchyard/sdk-node';

const client = new SwitchyardClient({
  apiKey: process.env.SWITCHYARD_SERVER_KEY!, // ${serverKeyHint}
  baseUrl: '${SDK_API_BASE_URL}',
  pollIntervalMs: 15000, // HTTP 304 ETag polling
  analytics: { enabled: true }, // idempotent counts, zero PII
});

const ready = await client.waitForReady({ timeoutMs: 3000 });
const enabled = client.isEnabled('new-checkout', {
  key: user.id,
  plan: user.plan,
}, false);`;

  const reactSnippet = `import { SwitchyardProvider, useFlagDetail } from '@switchyard/sdk-react';

export function App({ user }) {
  return (
    <SwitchyardProvider
      clientKey="${clientKeyHint}"
      baseUrl="${SDK_API_BASE_URL}"
      context={{ key: user.id, plan: user.plan }}
    >
      <Checkout />
    </SwitchyardProvider>
  );
}

function Checkout() {
  const { value, isReady, isLoading } = useFlagDetail('new-checkout', false);
  if (isLoading && !isReady) return <Spinner />;
  return value ? <ExpressCheckout /> : <StandardCheckout />;
}`;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Runtime & Audit // Credentials & Quickstart"
        title="API Keys & SDK Setup"
        description="SHA-256 hashed credentials with strict environment scoping and 5s cross-instance revocation consistency."
        actions={
          <Button variant="primary" size="sm" onClick={() => setIsCreateOpen(true)} className="gap-1.5">
            <Plus size={14} /> Generate API Key
          </Button>
        }
      >
        {/* Environment Selector Pills */}
        <div className="inline-flex items-center bg-bg-1 border border-border rounded-md p-1 mt-1">
          {(['development', 'staging', 'production'] as const).map((env) => (
            <button
              key={env}
              type="button"
              onClick={() => setActiveEnv(env)}
              className={`px-3 py-1 rounded text-xs font-mono transition-colors capitalize ${
                activeEnv === env
                  ? 'bg-accent text-accent-ink font-semibold'
                  : 'text-text-2 hover:text-text-1 hover:bg-bg-2/50'
              }`}
            >
              {env}
            </button>
          ))}
        </div>
      </PageHeader>

      {actionError && (
        <NoticeBanner variant="danger" onDismiss={() => setActionError('')}>
          {actionError}
        </NoticeBanner>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Keys Ledger (7 cols) */}
        <div className="lg:col-span-7 bg-bg-1 border border-border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
            <h2 className="text-xs font-mono font-semibold text-text-2 uppercase tracking-wider">
              Credentials ({activeEnv})
            </h2>
            <span className="text-xs text-text-3 font-mono">{keys.length} total</span>
          </div>

          {isLoading ? (
            <div className="p-8 text-center text-xs font-mono text-text-3">Loading API keys...</div>
          ) : isError ? (
            <div className="p-4">
              <QueryErrorState title="Failed to load API keys" error={queryError} onRetry={() => refetch()} />
            </div>
          ) : keys.length === 0 ? (
            <EmptyState
              icon={<Key size={16} />}
              title={`No keys in ${activeEnv}`}
              description="Generate a server secret key (sy_srv_) for Node workers or a publishable client key (sy_cli_) for browser apps."
              action={
                <Button variant="secondary" size="sm" onClick={() => setIsCreateOpen(true)}>
                  Generate Key
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-bg-2/70 border-b border-border text-[11px] font-mono text-text-3 uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Name</th>
                    <th className="py-2.5 px-3 font-medium">Scope</th>
                    <th className="py-2.5 px-3 font-medium">Prefix</th>
                    <th className="py-2.5 px-3 font-medium">Last Used</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Revoke</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {keys.map((k) => (
                    <tr key={k.id} className="hover:bg-bg-2/35 transition-colors">
                      <td className="py-3 px-4 font-medium text-text-1">{k.name}</td>
                      <td className="py-3 px-3">
                        <Badge variant={k.type === 'server' ? 'accent' : 'steel'} className="capitalize">
                          {k.type}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 font-mono text-text-2">{k.prefix}</td>
                      <td className="py-3 px-3 font-mono text-[11px] text-text-3">
                        {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleDateString() : 'Never'}
                      </td>
                      <td className="py-3 px-3">
                        {k.revokedAt ? (
                          <Badge variant="danger">Revoked</Badge>
                        ) : (
                          <Badge variant="success" dot>Active</Badge>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {!k.revokedAt && (
                          <button
                            type="button"
                            onClick={() => setRevokeTarget({ id: k.id, name: k.name })}
                            className="text-text-3 hover:text-danger p-1.5 rounded hover:bg-bg-2 transition"
                            title="Revoke key"
                            aria-label={`Revoke key ${k.name}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* SDK Quickstart Workbench (5 cols) */}
        <div className="lg:col-span-5 bg-bg-1 border border-border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-mono font-semibold text-text-2 uppercase tracking-wider">
              <Terminal size={13} className="text-accent" />
              <span>SDK Quickstart</span>
            </div>
            <div className="flex items-center rounded border border-border bg-bg-2 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setSdkTab('node')}
                className={`px-2 py-0.5 rounded font-mono ${
                  sdkTab === 'node' ? 'bg-accent text-accent-ink font-semibold' : 'text-text-3'
                }`}
              >
                Node.js
              </button>
              <button
                type="button"
                onClick={() => setSdkTab('react')}
                className={`px-2 py-0.5 rounded font-mono ${
                  sdkTab === 'react' ? 'bg-accent text-accent-ink font-semibold' : 'text-text-3'
                }`}
              >
                React
              </button>
            </div>
          </div>

          <div className="p-4 space-y-3">
            <div className="relative">
              <button
                type="button"
                onClick={() => copyText(sdkTab === 'node' ? nodeSnippet : reactSnippet, 'code')}
                className="absolute right-2.5 top-2.5 p-1.5 rounded bg-bg-1 border border-border text-text-3 hover:text-text-1 transition"
                title="Copy snippet"
              >
                {copiedCode ? <Check size={12} className="text-success" /> : <Copy size={12} />}
              </button>
              <pre className="bg-bg-2 p-3.5 rounded-md border border-border text-text-1 overflow-x-auto text-[11px] font-mono leading-relaxed">
                {sdkTab === 'node' ? nodeSnippet : reactSnippet}
              </pre>
            </div>
          </div>
        </div>
      </div>

      {/* Create Key Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title={`Generate API Key (${activeEnv})`}
        description="Keys are hashed with SHA-256 at rest and displayed once."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Key Name"
            placeholder="e.g. backend-api-worker"
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            required
          />

          <div className="space-y-2">
            <label className="text-xs text-text-2 block font-medium">Credential Scope</label>
            <div className="grid grid-cols-2 gap-3">
              <label
                className={`p-3 rounded-md border cursor-pointer transition ${
                  keyType === 'server'
                    ? 'border-accent bg-accent-soft text-text-1'
                    : 'border-border bg-bg-2 text-text-3 hover:border-border-strong'
                }`}
              >
                <input
                  type="radio"
                  name="keyType"
                  value="server"
                  checked={keyType === 'server'}
                  onChange={() => setKeyType('server')}
                  className="sr-only"
                />
                <div className="font-mono font-semibold text-xs text-text-1">Server Secret (sy_srv_)</div>
                <div className="text-[11px] text-text-2 mt-1 leading-relaxed">
                  Fetches full snapshots & submits telemetry. Keep strictly server-side.
                </div>
              </label>

              <label
                className={`p-3 rounded-md border cursor-pointer transition ${
                  keyType === 'client'
                    ? 'border-accent bg-accent-soft text-text-1'
                    : 'border-border bg-bg-2 text-text-3 hover:border-border-strong'
                }`}
              >
                <input
                  type="radio"
                  name="keyType"
                  value="client"
                  checked={keyType === 'client'}
                  onChange={() => setKeyType('client')}
                  className="sr-only"
                />
                <div className="font-mono font-semibold text-xs text-text-1">Client Key (sy_cli_)</div>
                <div className="text-[11px] text-text-2 mt-1 leading-relaxed">
                  Publishable browser token restricted to safe remote evaluation.
                </div>
              </label>
            </div>
          </div>

          {error && <NoticeBanner variant="danger">{error}</NoticeBanner>}

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setIsCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={loading}>Generate Key</Button>
          </div>
        </form>
      </Modal>

      {/* Revoke Key Confirmation Modal */}
      <Modal
        isOpen={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        title={`Revoke Key '${revokeTarget?.name}'`}
        description="Immediate invalidation locally; propagated within 5s across peer instances."
      >
        <div className="space-y-4 text-xs text-text-2">
          <p>Services using this credential will receive HTTP 401 on subsequent snapshot or evaluation requests.</p>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button variant="ghost" onClick={() => setRevokeTarget(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={revokeMutation.isPending}
              onClick={() => revokeTarget && revokeMutation.mutate(revokeTarget.id)}
            >
              Confirm Revoke
            </Button>
          </div>
        </div>
      </Modal>

      {/* Show-Once Plaintext Key Dialog */}
      <Modal
        isOpen={Boolean(newlyCreatedKey)}
        onClose={() => setNewlyCreatedKey(null)}
        title="API Key Generated"
        description="Copy this secret now. Switchyard stores only its SHA-256 digest and cannot reveal it again."
      >
        <div className="space-y-4">
          <div className="p-3 bg-bg-2 border border-border rounded-md flex items-center justify-between font-mono text-xs text-success break-all select-all">
            <span>{newlyCreatedKey}</span>
            <button
              type="button"
              onClick={() => copyText(newlyCreatedKey!, 'key')}
              className="p-1.5 text-text-2 hover:text-text-1 transition flex-shrink-0 ml-2"
              title="Copy Key"
            >
              {copiedKey ? <Check size={15} className="text-success" /> : <Copy size={15} />}
            </button>
          </div>

          <NoticeBanner variant="warning">
            Store server keys (<code className="font-mono">sy_srv_</code>) strictly in environment variables, never in client bundles.
          </NoticeBanner>

          <div className="flex justify-end pt-2">
            <Button variant="primary" onClick={() => setNewlyCreatedKey(null)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
