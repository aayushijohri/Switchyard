import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/authContext.js';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { Input } from '../components/ui/Input.js';
import { Modal } from '../components/ui/Modal.js';
import { Badge } from '../components/ui/Badge.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { Trash2 } from 'lucide-react';

export const TeamSettingsPage: React.FC = () => {
  const { organization, role, user } = useAuth();
  const queryClient = useQueryClient();

  const [orgName, setOrgName] = useState(organization?.name || '');
  const [updatingOrg, setUpdatingOrg] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{ id: string; name: string } | null>(null);
  const isOwner = role === 'owner';

  const { data, isLoading } = useQuery({
    queryKey: ['members'],
    queryFn: () => apiRequest<{ items: any[] }>('/api/org/members'),
  });

  const updateRoleMutation = useMutation({
    mutationFn: async ({ memberId, newRole }: { memberId: string; newRole: string }) => {
      return await apiRequest(`/api/org/members/${memberId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: newRole }),
      });
    },
    onSuccess: () => {
      setFeedback({ type: 'success', msg: 'Member role updated.' });
      queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', msg: err.message || 'Failed to update member role' });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: async (memberId: string) => {
      return await apiRequest(`/api/org/members/${memberId}`, {
        method: 'DELETE',
      });
    },
    onSuccess: () => {
      setRemoveTarget(null);
      setFeedback({ type: 'success', msg: 'Member removed from organization.' });
      queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (err: any) => {
      setRemoveTarget(null);
      setFeedback({ type: 'error', msg: err.message || 'Failed to remove member' });
    },
  });

  const handleUpdateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpdatingOrg(true);
    setFeedback(null);
    try {
      await apiRequest('/api/org', {
        method: 'PATCH',
        body: JSON.stringify({ name: orgName }),
      });
      setFeedback({ type: 'success', msg: 'Organization profile updated.' });
    } catch (err: any) {
      setFeedback({ type: 'error', msg: err.message || 'Failed to update organization' });
    } finally {
      setUpdatingOrg(false);
    }
  };

  const members = data?.items || [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace // Governance"
        title="Team & Organization Settings"
        description="Manage tenant identity, role-based access control, and PostgreSQL last-owner safety invariants."
      />

      {feedback && (
        <NoticeBanner variant={feedback.type === 'error' ? 'danger' : 'success'} onDismiss={() => setFeedback(null)}>
          {feedback.msg}
        </NoticeBanner>
      )}

      {/* Split 4 / 8 Profile & Member Access Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-bg-1 border border-border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
            <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-text-2">
              Organization Profile
            </h2>
            <Badge variant="steel">{organization?.slug}</Badge>
          </div>
          <form onSubmit={handleUpdateOrg} className="p-5 space-y-4">
            <Input
              label="Organization Name"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              disabled={!isOwner}
              required
            />
            {isOwner ? (
              <Button type="submit" variant="primary" size="sm" loading={updatingOrg}>
                Save Organization
              </Button>
            ) : (
              <p className="text-[11px] font-mono text-text-3">Owner privileges required to rename workspace.</p>
            )}
          </form>
        </div>

        <div className="lg:col-span-8 bg-bg-1 border border-border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
            <h2 className="text-xs font-mono font-semibold text-text-2 uppercase tracking-wider">
              Members & Permissions ({members.length})
            </h2>
            <span className="text-[11px] font-mono text-text-3">Min 1 owner enforced atomically</span>
          </div>

          {isLoading ? (
            <div className="p-8 text-center text-xs font-mono text-text-3">Loading members...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-bg-2/70 border-b border-border text-[11px] font-mono text-text-3 uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Member</th>
                    <th className="py-2.5 px-4 font-medium">Email</th>
                    <th className="py-2.5 px-4 font-medium">Role</th>
                    <th className="py-2.5 px-4 font-medium">Joined</th>
                    {isOwner && <th className="py-2.5 px-4 font-medium text-right">Remove</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {members.map((m) => (
                    <tr key={m.id} className="hover:bg-bg-2/35 transition-colors">
                      <td className="py-3 px-4 font-medium text-text-1">
                        {m.name} {m.userId === user?.id && <Badge variant="accent" className="ml-1.5">You</Badge>}
                      </td>
                      <td className="py-3 px-4 text-text-2 font-mono text-[11px]">{m.email}</td>
                      <td className="py-3 px-4">
                        {isOwner ? (
                          <select
                            aria-label={`Role for ${m.name}`}
                            value={m.role}
                            onChange={(e) =>
                              updateRoleMutation.mutate({ memberId: m.id, newRole: e.target.value })
                            }
                            className="h-7 px-2 bg-bg-2 border border-border rounded text-xs font-mono text-text-1 focus:outline-none focus:border-accent"
                          >
                            <option value="owner">Owner</option>
                            <option value="editor">Editor</option>
                            <option value="viewer">Viewer</option>
                          </select>
                        ) : (
                          <Badge variant="steel" className="capitalize">{m.role}</Badge>
                        )}
                      </td>
                      <td className="py-3 px-4 text-text-3 font-mono text-[11px]">
                        {new Date(m.joinedAt).toLocaleDateString()}
                      </td>
                      {isOwner && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setRemoveTarget({ id: m.id, name: m.name })}
                            className="text-text-3 hover:text-danger p-1.5 rounded hover:bg-bg-2 transition"
                            title="Remove member"
                            aria-label={`Remove ${m.name}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Remove Member Confirmation Modal */}
      <Modal
        isOpen={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        title={`Remove Member '${removeTarget?.name}'`}
        description="Access revokes immediately on next API request."
      >
        <div className="space-y-4 text-xs text-text-2">
          <p>Remove this member from {organization?.name}?</p>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button variant="ghost" onClick={() => setRemoveTarget(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={removeMemberMutation.isPending}
              onClick={() => removeTarget && removeMemberMutation.mutate(removeTarget.id)}
            >
              Remove Member
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
