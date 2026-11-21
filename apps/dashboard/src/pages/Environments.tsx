import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Key } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { Modal } from '../components/ui/Modal.js';
import { Input } from '../components/ui/Input.js';

export const EnvironmentsPage: React.FC = () => {
  const { projectKey = 'my-first-project' } = useParams();
  const queryClient = useQueryClient();

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [color, setColor] = useState('#38BDF8');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['environments', projectKey],
    queryFn: () => apiRequest<{ items: any[] }>(`/api/projects/${projectKey}/environments`),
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
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-1">Environments</h1>
          <p className="text-xs text-text-2 mt-0.5">
            Environments isolate flag configurations and SDK credentials across your deployment pipeline.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setIsAddOpen(true)} className="gap-1.5">
          <Plus size={14} /> Add Environment
        </Button>
      </div>

      <div className="bg-bg-1 border border-border rounded-xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="p-8 text-center text-xs text-text-3">Loading environments...</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-bg-2/50 border-b border-border text-text-2">
              <tr>
                <th className="py-2.5 px-4 font-medium">Environment</th>
                <th className="py-2.5 px-4 font-medium">Key</th>
                <th className="py-2.5 px-4 font-medium text-center">Snapshot Version</th>
                <th className="py-2.5 px-4 font-medium text-center">Active Keys</th>
                <th className="py-2.5 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {environments.map((env) => (
                <tr key={env.id} className="hover:bg-bg-2/30 transition">
                  <td className="py-3 px-4 font-medium text-text-1 flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: env.color }} />
                    <span>{env.name}</span>
                  </td>
                  <td className="py-3 px-4 font-mono text-text-3">{env.key}</td>
                  <td className="py-3 px-4 text-center font-mono text-accent">v{env.snapshotVersion}</td>
                  <td className="py-3 px-4 text-center font-mono text-text-2">{env.apiKeyCount}</td>
                  <td className="py-3 px-4 text-right">
                    <Link
                      to={`/p/${projectKey}/sdk`}
                      className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                    >
                      <Key size={12} /> Manage Keys
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title="Add Environment"
        description="Creates a new deployment target with independent flag configurations."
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
            <label className="text-xs text-text-2 block mb-1">Color Indicator</label>
            <div className="flex items-center gap-2">
              {['#38BDF8', '#3DD68C', '#F5A524', '#F2555A', '#A855F7'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`w-6 h-6 rounded-full border-2 transition ${
                    color === c ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          {error && <p className="text-xs text-danger">{error}</p>}

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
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
