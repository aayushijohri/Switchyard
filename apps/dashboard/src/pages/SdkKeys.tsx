import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Copy, Check, AlertTriangle, ShieldCheck, Terminal, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';
import { Input } from '../components/ui/Input.js';

export const SdkKeysPage: React.FC = () => {
  const { projectKey = 'my-first-project' } = useParams();
  const queryClient = useQueryClient();

  const [activeEnv, setActiveEnv] = useState<'development' | 'staging' | 'production'>('development');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [keyType, setKeyType] = useState<'server' | 'client'>('server');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Show-once generated key dialog
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['api-keys', projectKey, activeEnv],
    queryFn: () =>
      apiRequest<{ items: any[] }>(
        `/api/projects/${projectKey}/environments/${activeEnv}/api-keys`
      ),
  });

  const revokeMutation = useMutation({
    mutationFn: async (keyId: string) => {
      return await apiRequest(
        `/api/projects/${projectKey}/environments/${activeEnv}/api-keys/${keyId}/revoke`,
        { method: 'POST' }
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['api-keys', projectKey, activeEnv] });
    },
    onError: (err: any) => {
      alert(`Failed to revoke key: ${err.message}`);
    },
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await apiRequest(
        `/api/projects/${projectKey}/environments/${activeEnv}/api-keys`,
        {
          method: 'POST',
          body: JSON.stringify({ name: keyName, type: keyType }),
        }
      );

      queryClient.invalidateQueries({ queryKey: ['api-keys', projectKey, activeEnv] });
      setIsCreateOpen(false);
      setKeyName('');
      setNewlyCreatedKey(res.key); // Display once
    } catch (err: any) {
      setError(err.message || 'Failed to generate key');
    } finally {
      setLoading(false);
    }
  };

  const copyKeyToClipboard = (txt: string) => {
    navigator.clipboard.writeText(txt);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  const keys = data?.items || [];
  const serverKeySnippet = keys.find((k) => k.type === 'server' && !k.revokedAt)?.prefix || 'sy_srv_your_key_here';

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-1">API Keys & SDK Setup</h1>
          <p className="text-xs text-text-2 mt-0.5">
            Manage high-entropy SDK credentials and view quick-start integration code.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setIsCreateOpen(true)} className="gap-1.5 self-start">
          <Plus size={14} /> Generate API Key
        </Button>
      </div>

      {/* Environment Selector Tabs */}
      <div className="flex items-center border-b border-border">
        {(['development', 'staging', 'production'] as const).map((env) => (
          <button
            key={env}
            onClick={() => setActiveEnv(env)}
            className={`px-4 py-2.5 text-xs font-medium border-b-2 transition-colors capitalize ${
              activeEnv === env ? 'border-accent text-accent' : 'border-transparent text-text-2 hover:text-text-1'
            }`}
          >
            {env}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Keys Table (Left 2 cols) */}
        <div className="lg:col-span-2 bg-bg-1 border border-border rounded-xl overflow-hidden shadow-sm">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <h3 className="text-xs font-semibold text-text-2 uppercase tracking-wider">
              Active Keys for {activeEnv}
            </h3>
            <span className="text-xs text-text-3 font-mono">{keys.length} total</span>
          </div>

          {isLoading ? (
            <div className="p-8 text-center text-xs text-text-3">Loading API keys...</div>
          ) : keys.length === 0 ? (
            <div className="p-8 text-center text-xs text-text-3 space-y-2">
              <p>No keys created for this environment yet.</p>
              <Button variant="secondary" size="sm" onClick={() => setIsCreateOpen(true)}>
                Generate Key
              </Button>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-bg-2 border-b border-border text-text-2">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Name</th>
                  <th className="py-2.5 px-3 font-medium">Type</th>
                  <th className="py-2.5 px-3 font-medium">Key Prefix</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {keys.map((k) => (
                  <tr key={k.id} className="hover:bg-bg-2/30 transition">
                    <td className="py-3 px-4 font-medium text-text-1">{k.name}</td>
                    <td className="py-3 px-3">
                      <Badge variant={k.type === 'server' ? 'accent' : 'neutral'} className="capitalize">
                        {k.type}
                      </Badge>
                    </td>
                    <td className="py-3 px-3 font-mono text-text-3">{k.prefix}</td>
                    <td className="py-3 px-3">
                      {k.revokedAt ? (
                        <span className="text-[11px] font-mono text-danger">Revoked</span>
                      ) : (
                        <span className="text-[11px] font-mono text-emerald-400">Active</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {!k.revokedAt && (
                        <button
                          onClick={() => {
                            if (confirm(`Revoke key '${k.name}'? Applications using it will stop receiving flag updates.`)) {
                              revokeMutation.mutate(k.id);
                            }
                          }}
                          className="text-text-3 hover:text-danger p-1 rounded transition"
                          title="Revoke key"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Quick Start Card (Right 1 col) */}
        <div className="bg-bg-1 border border-border rounded-xl p-5 space-y-4 font-mono text-xs">
          <div className="flex items-center gap-2 text-text-1 font-semibold pb-2 border-b border-border">
            <Terminal size={15} className="text-accent" />
            <span>Quick Start Integration</span>
          </div>

          <div className="space-y-3">
            <div>
              <p className="text-text-3 text-[11px] mb-1 font-sans">1. Install Node.js SDK</p>
              <div className="bg-bg-2 p-2 rounded border border-border text-text-2">
                npm install @switchyard/sdk-node
              </div>
            </div>

            <div>
              <p className="text-text-3 text-[11px] mb-1 font-sans">2. Evaluate Flags Locally</p>
              <pre className="bg-bg-2 p-2.5 rounded border border-border text-text-2 overflow-x-auto text-[11px] leading-relaxed">
{`import { SwitchyardClient } from '@switchyard/sdk-node';

const client = new SwitchyardClient({
  apiKey: process.env.SWITCHYARD_SERVER_KEY,
});

await client.waitForReady();

const isEnabled = client.isEnabled('new-checkout', {
  key: 'user-123',
  plan: 'pro',
});`}
              </pre>
            </div>
          </div>
        </div>
      </div>

      {/* Create Key Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title={`Generate API Key for ${activeEnv.toUpperCase()}`}
        description="Choose key type and purpose. Secrets are stored hashed at rest."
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
            <label className="text-xs text-text-2 block font-medium">Key Type</label>
            <div className="grid grid-cols-2 gap-3">
              <label
                className={`p-3 rounded-lg border cursor-pointer transition ${
                  keyType === 'server'
                    ? 'border-accent bg-accent/10 text-text-1'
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
                <div className="font-semibold text-xs text-text-1">Server Key</div>
                <div className="text-[11px] text-text-2 mt-1">
                  Downloads snapshot rules. Evaluates locally with microsecond speed. Keep secret.
                </div>
              </label>

              <label
                className={`p-3 rounded-lg border cursor-pointer transition ${
                  keyType === 'client'
                    ? 'border-accent bg-accent/10 text-text-1'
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
                <div className="font-semibold text-xs text-text-1">Client Key</div>
                <div className="text-[11px] text-text-2 mt-1">
                  Evaluates remotely on the server. Safe to embed in frontend React applications.
                </div>
              </label>
            </div>
          </div>

          {error && <p className="text-xs text-danger">{error}</p>}

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={loading}>
              Generate Key
            </Button>
          </div>
        </form>
      </Modal>

      {/* Show-Once Plaintext Key Dialog */}
      <Modal
        isOpen={!!newlyCreatedKey}
        onClose={() => setNewlyCreatedKey(null)}
        title="API Key Generated"
        description="Save this secret key immediately. For security reasons, Switchyard hashes the key and will never show it again."
      >
        <div className="space-y-4">
          <div className="p-3 bg-bg-2 border border-border rounded flex items-center justify-between font-mono text-xs text-emerald-400 break-all select-all">
            <span>{newlyCreatedKey}</span>
            <button
              onClick={() => copyKeyToClipboard(newlyCreatedKey!)}
              className="p-1.5 text-text-2 hover:text-white transition flex-shrink-0 ml-2"
              title="Copy Key"
            >
              {copiedKey ? <Check size={16} className="text-emerald-400" /> : <Copy size={16} />}
            </button>
          </div>

          <div className="p-3 bg-warning/10 border border-warning/30 rounded text-warning text-xs flex items-center gap-2">
            <AlertTriangle size={16} className="flex-shrink-0" />
            <span>If you lose this key, you will have to generate a new one.</span>
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="primary" onClick={() => setNewlyCreatedKey(null)}>
              I've Copied the Key
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
