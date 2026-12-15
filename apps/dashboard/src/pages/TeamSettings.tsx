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
import { Trash2, MailPlus, Copy, Ban } from 'lucide-react';

export const TeamSettingsPage: React.FC = () => {
  const { organization, role, user } = useAuth();
  const queryClient = useQueryClient();

  const [orgName, setOrgName] = useState(organization?.name || '');
  const [updatingOrg, setUpdatingOrg] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; msg: string } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{ id: string; name: string } | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'viewer' | 'editor' | 'admin' | 'owner'>('editor');
  const [latestInviteLink, setLatestInviteLink] = useState<string | null>(null);
  const isOwner = role === 'owner';
  const canInvite = role === 'owner' || role === 'admin';

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['members'],
    queryFn: () => apiRequest<{ items: any[] }>('/api/org/members'),
  });

  const { data: invitesData } = useQuery({
    queryKey: ['org-invitations'],
    queryFn: () => apiRequest<{ items: any[] }>('/api/org/invitations'),
    enabled: canInvite,
  });

  const createInviteMutation = useMutation({
    mutationFn: async () => {
      return await apiRequest<{ email: string; role: string; invitePath: string }>('/api/org/invitations', {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
    },
    onSuccess: (res) => {
      const fullUrl = `${window.location.origin}${res.invitePath}`;
      setLatestInviteLink(fullUrl);
      setInviteEmail('');
      setFeedback({ type: 'success', msg: `Invitation created for ${res.email} (${res.role}). Copy the one-time invite URL below.` });
      queryClient.invalidateQueries({ queryKey: ['org-invitations'] });
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', msg: err.message || 'Failed to create invitation' });
    },
  });

  const revokeInviteMutation = useMutation({
    mutationFn: async (invitationId: string) => {
      return await apiRequest(`/api/org/invitations/${invitationId}/revoke`, { method: 'POST' });
    },
    onSuccess: () => {
      setFeedback({ type: 'success', msg: 'Invitation revoked.' });
      queryClient.invalidateQueries({ queryKey: ['org-invitations'] });
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', msg: err.message || 'Failed to revoke invitation' });
    },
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
          ) : isError ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-xs text-danger">{(error as Error)?.message || 'Failed to load members'}</p>
              <Button size="sm" variant="secondary" onClick={() => refetch()}>Retry</Button>
            </div>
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
                            <option value="admin">Admin</option>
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

      {canInvite && (
        <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-bg-2/40 flex items-center justify-between">
            <h2 className="text-xs font-mono font-semibold text-text-2 uppercase tracking-wider flex items-center gap-2">
              <MailPlus size={13} /> Organization Invitations ({(invitesData?.items || []).length})
            </h2>
            <span className="text-[11px] font-mono text-text-3">7-day expiry · Single-use SHA-256 token</span>
          </div>
          <div className="p-5 space-y-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createInviteMutation.mutate();
              }}
              className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
            >
              <div className="md:col-span-6">
                <Input
                  label="Invite Teammate Email"
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="teammate@company.com"
                  required
                />
              </div>
              <div className="md:col-span-3 space-y-1">
                <label htmlFor="invite-role-select" className="block text-[11px] font-mono uppercase tracking-wider text-text-3">
                  Role
                </label>
                <select
                  id="invite-role-select"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as any)}
                  className="w-full h-9 px-2.5 bg-bg-2 border border-border rounded-md text-xs font-mono text-text-1 focus:outline-none focus:border-accent"
                >
                  <option value="viewer">Viewer</option>
                  <option value="editor">Editor</option>
                  <option value="admin">Admin</option>
                  {isOwner && <option value="owner">Owner</option>}
                </select>
              </div>
              <div className="md:col-span-3">
                <Button type="submit" variant="primary" size="sm" className="w-full h-9" loading={createInviteMutation.isPending}>
                  Send Invitation
                </Button>
              </div>
            </form>

            {latestInviteLink && (
              <div className="p-3 rounded-md bg-accent/10 border border-accent/30 flex items-center justify-between gap-3">
                <code className="text-[11px] font-mono text-text-1 truncate">{latestInviteLink}</code>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigator.clipboard.writeText(latestInviteLink)}
                >
                  <Copy size={12} /> Copy Link
                </Button>
              </div>
            )}

            {(invitesData?.items || []).length > 0 && (
              <div className="overflow-x-auto border border-border rounded-md">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-bg-2/70 border-b border-border text-[11px] font-mono text-text-3 uppercase tracking-wider">
                    <tr>
                      <th className="py-2 px-3 font-medium">Email</th>
                      <th className="py-2 px-3 font-medium">Role</th>
                      <th className="py-2 px-3 font-medium">Status</th>
                      <th className="py-2 px-3 font-medium">Expires</th>
                      <th className="py-2 px-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(invitesData?.items || []).map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-text-1">{inv.email}</td>
                        <td className="py-2.5 px-3 capitalize text-text-2">{inv.role}</td>
                        <td className="py-2.5 px-3">
                          <Badge
                            variant={
                              inv.status === 'accepted'
                                ? 'success'
                                : inv.status === 'pending'
                                ? 'accent'
                                : 'steel'
                            }
                          >
                            {inv.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-text-3">
                          {new Date(inv.expiresAt).toLocaleDateString()}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {inv.status === 'pending' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={revokeInviteMutation.isPending}
                              onClick={() => revokeInviteMutation.mutate(inv.id)}
                            >
                              <Ban size={12} /> Revoke
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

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
