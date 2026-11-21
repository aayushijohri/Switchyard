import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/authContext.js';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { Input } from '../components/ui/Input.js';
import { Trash2 } from 'lucide-react';

export const TeamSettingsPage: React.FC = () => {
  const { organization, role } = useAuth();
  const queryClient = useQueryClient();

  const [orgName, setOrgName] = useState(organization?.name || '');
  const [updatingOrg, setUpdatingOrg] = useState(false);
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
      queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (err: any) => {
      alert(err.message || 'Failed to update member role');
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: async (memberId: string) => {
      return await apiRequest(`/api/org/members/${memberId}`, {
        method: 'DELETE',
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (err: any) => {
      alert(err.message || 'Failed to remove member');
    },
  });

  const handleUpdateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpdatingOrg(true);
    try {
      await apiRequest('/api/org', {
        method: 'PATCH',
        body: JSON.stringify({ name: orgName }),
      });
      alert('Organization name updated');
    } catch (err: any) {
      alert(err.message || 'Failed to update organization');
    } finally {
      setUpdatingOrg(false);
    }
  };

  const members = data?.items || [];

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-text-1">Team & Organization Settings</h1>
        <p className="text-xs text-text-2 mt-0.5">
          Manage organization profiles, team members, and role-based access control.
        </p>
      </div>

      {/* Organization Profile Card */}
      <div className="bg-bg-1 border border-border rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-text-1">Organization Details</h3>
        <form onSubmit={handleUpdateOrg} className="space-y-4 max-w-md">
          <Input
            label="Organization Name"
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            disabled={!isOwner}
            required
          />
          {isOwner && (
            <Button type="submit" variant="secondary" size="sm" loading={updatingOrg}>
              Save Organization
            </Button>
          )}
        </form>
      </div>

      {/* Members Table */}
      <div className="bg-bg-1 border border-border rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <h3 className="text-xs font-semibold text-text-2 uppercase tracking-wider">
            Organization Members ({members.length})
          </h3>
        </div>

        {isLoading ? (
          <div className="p-8 text-center text-xs text-text-3">Loading members...</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-bg-2 border-b border-border text-text-2">
              <tr>
                <th className="py-2.5 px-4 font-medium">Name</th>
                <th className="py-2.5 px-4 font-medium">Email</th>
                <th className="py-2.5 px-4 font-medium">Role</th>
                <th className="py-2.5 px-4 font-medium">Joined</th>
                {isOwner && <th className="py-2.5 px-4 font-medium text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {members.map((m) => (
                <tr key={m.id} className="hover:bg-bg-2/30 transition">
                  <td className="py-3 px-4 font-medium text-text-1">{m.name}</td>
                  <td className="py-3 px-4 text-text-2">{m.email}</td>
                  <td className="py-3 px-4">
                    {isOwner ? (
                      <select
                        value={m.role}
                        onChange={(e) =>
                          updateRoleMutation.mutate({ memberId: m.id, newRole: e.target.value })
                        }
                        className="h-7 px-2 bg-bg-2 border border-border rounded text-xs text-text-1 focus:outline-none"
                      >
                        <option value="owner">Owner</option>
                        <option value="editor">Editor</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    ) : (
                      <span className="capitalize font-mono">{m.role}</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-text-3 font-mono">{new Date(m.joinedAt).toLocaleDateString()}</td>
                  {isOwner && (
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => {
                          if (confirm(`Remove member ${m.name} from the organization?`)) {
                            removeMemberMutation.mutate(m.id);
                          }
                        }}
                        className="text-text-3 hover:text-danger p-1 rounded"
                        title="Remove member"
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
