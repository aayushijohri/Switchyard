import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Target, Trash2, Archive, Edit3 } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { useResolvedProjectKey } from '../lib/useProjectContext.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';
import { Input } from '../components/ui/Input.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { QueryErrorState } from '../components/ui/QueryState.js';

export const SegmentsPage: React.FC = () => {
  const { projectKey } = useResolvedProjectKey();
  const queryClient = useQueryClient();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSegment, setEditingSegment] = useState<any | null>(null);

  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [includedText, setIncludedText] = useState('');
  const [excludedText, setExcludedText] = useState('');
  const [rules, setRules] = useState<Array<{ id: string; clauses: Array<{ attribute: string; operator: string; values: string[] }> }>>([]);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['segments', 'paged', projectKey],
    enabled: Boolean(projectKey),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: '25' });
      if (pageParam) params.set('cursor', pageParam);
      return apiRequest<{ items: any[]; nextCursor: string | null }>(
        `/api/projects/${projectKey}/segments?${params.toString()}`
      );
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const openCreateModal = () => {
    setEditingSegment(null);
    setName('');
    setKey('');
    setDescription('');
    setIncludedText('');
    setExcludedText('');
    setRules([]);
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  const openEditModal = (seg: any) => {
    setEditingSegment(seg);
    setName(seg.name);
    setKey(seg.key);
    setDescription(seg.description || '');
    setIncludedText((seg.includedKeys || []).join(', '));
    setExcludedText((seg.excludedKeys || []).join(', '));
    setRules(
      (seg.rules || []).map((r: any) => ({
        id: r.id,
        clauses: (r.clauses || []).map((c: any) => ({
          attribute: c.attribute,
          operator: c.operator,
          values: Array.isArray(c.values) ? c.values.map(String) : [String(c.values)],
        })),
      }))
    );
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const includedKeys = includedText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const excludedKeys = excludedText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const normalizedRules = rules.map((r) => ({
        id: r.id,
        clauses: r.clauses.map((c) => ({
          attribute: c.attribute.trim(),
          operator: c.operator,
          values:
            c.operator === 'exists'
              ? [c.values[0] !== 'false']
              : ['gt', 'gte', 'lt', 'lte'].includes(c.operator)
              ? [Number(c.values[0])]
              : c.values,
        })),
      }));

      if (editingSegment) {
        return await apiRequest(`/api/projects/${projectKey}/segments/${editingSegment.key}`, {
          method: 'PATCH',
          body: JSON.stringify({
            expectedVersion: editingSegment.version,
            name,
            description: description || undefined,
            includedKeys,
            excludedKeys,
            rules: normalizedRules,
          }),
        });
      }

      return await apiRequest(`/api/projects/${projectKey}/segments`, {
        method: 'POST',
        body: JSON.stringify({
          key,
          name,
          description: description || undefined,
          includedKeys,
          excludedKeys,
          rules: normalizedRules,
        }),
      });
    },
    onSuccess: () => {
      setIsModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['segments'] });
    },
    onError: (err: any) => {
      setErrorMsg(err.message || 'Failed to save segment');
    },
  });

  const archiveMutation = useMutation({
    mutationFn: async (seg: any) => {
      return await apiRequest(`/api/projects/${projectKey}/segments/${seg.key}`, {
        method: 'PATCH',
        body: JSON.stringify({ expectedVersion: seg.version, archived: true }),
      });
    },
    onSuccess: () => {
      setBannerError(null);
      queryClient.invalidateQueries({ queryKey: ['segments'] });
    },
    onError: (err: any) => {
      setBannerError(err.message || 'Cannot archive segment while flags still reference it.');
    },
  });

  const segments = data?.pages.flatMap((p) => p.items) || [];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Control Plane // Reusable Cohorts"
        title="Targeting Segments"
        description="Define reusable user cohorts once, enforce excluded-key overrides, and share rules safely across flags."
        actions={
          <Button variant="primary" size="sm" onClick={openCreateModal} className="gap-1.5">
            <Plus size={14} /> Create Segment
          </Button>
        }
      />

      {bannerError && (
        <NoticeBanner variant="danger" onDismiss={() => setBannerError(null)}>
          {bannerError}
        </NoticeBanner>
      )}

      <div className="bg-bg-1 border border-border rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-xs font-mono text-text-3">Loading targeting segments...</div>
        ) : isError ? (
          <div className="p-4">
            <QueryErrorState title="Failed to load targeting segments" error={error} onRetry={() => refetch()} />
          </div>
        ) : segments.length === 0 ? (
          <EmptyState
            icon={<Target size={16} />}
            title="No reusable segments configured"
            description="Create segments like beta-testers or enterprise-accounts to reference shared targeting cohorts cleanly."
            action={
              <Button variant="primary" size="sm" onClick={openCreateModal}>
                Create First Segment
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-bg-2/70 border-b border-border text-[11px] font-mono text-text-3 uppercase tracking-wider">
                  <th className="py-2.5 px-4 font-medium">Segment</th>
                  <th className="py-2.5 px-3 font-medium">Rules & Keys</th>
                  <th className="py-2.5 px-3 font-medium">Flag Dependencies</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {segments.map((seg) => (
                  <tr key={seg.id} className="hover:bg-bg-2/35 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-text-1">{seg.name}</span>
                        <Badge variant="accent">{seg.key}</Badge>
                        <Badge variant="steel">v{seg.version}</Badge>
                      </div>
                      {seg.description && <p className="text-xs text-text-2 mt-1">{seg.description}</p>}
                    </td>

                    <td className="py-3.5 px-3 font-mono text-[11px] text-text-2 space-y-0.5">
                      <div>+{seg.includedKeys?.length || 0} included / -{seg.excludedKeys?.length || 0} excluded</div>
                      <div className="text-text-3">{seg.rules?.length || 0} attribute rule{(seg.rules?.length || 0) === 1 ? '' : 's'}</div>
                    </td>

                    <td className="py-3.5 px-3">
                      {seg.usedByFlags?.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {seg.usedByFlags.map((ref: any) => (
                            <Link key={ref.flagKey} to={`/p/${projectKey}/flags/${ref.flagKey}`}>
                              <Badge variant="success" className="hover:opacity-80">
                                {ref.flagKey} ({ref.environments.join(', ')})
                              </Badge>
                            </Link>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[11px] font-mono text-text-3">No active references</span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button variant="secondary" size="sm" onClick={() => openEditModal(seg)} className="gap-1">
                          <Edit3 size={12} /> Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => archiveMutation.mutate(seg)}
                          className="text-text-3 hover:text-danger"
                          title="Archive segment"
                          aria-label={`Archive ${seg.key}`}
                        >
                          <Archive size={13} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {hasNextPage && (
              <div className="p-3 border-t border-border bg-bg-2/40 flex justify-center">
                <Button variant="secondary" size="sm" onClick={() => fetchNextPage()} loading={isFetchingNextPage}>
                  Load More Segments
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create / Edit Segment Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingSegment ? `Edit Segment: ${editingSegment.key}` : 'Create Targeting Segment'}
        description="Excluded keys always override included keys and attribute rules."
        maxWidth="max-w-xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Segment Name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!editingSegment) {
                  setKey(
                    e.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, '')
                  );
                }
              }}
              placeholder="e.g. Internal QA Team"
              required
            />
            <Input
              label="Segment Key"
              value={key}
              disabled={Boolean(editingSegment)}
              onChange={(e) => setKey(e.target.value)}
              placeholder="e.g. internal-qa"
              required
            />
          </div>

          <Input
            label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Who belongs in this reusable cohort?"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-text-2 mb-1">
                Explicitly Included Keys (comma-separated)
              </label>
              <textarea
                rows={2}
                value={includedText}
                onChange={(e) => setIncludedText(e.target.value)}
                placeholder="user-1, user-2"
                className="w-full p-2 bg-bg-2 border border-border rounded-md text-xs font-mono text-text-1"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-text-2 mb-1">
                Explicitly Excluded Keys (comma-separated)
              </label>
              <textarea
                rows={2}
                value={excludedText}
                onChange={(e) => setExcludedText(e.target.value)}
                placeholder="blocked-user"
                className="w-full p-2 bg-bg-2 border border-border rounded-md text-xs font-mono text-text-1"
              />
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-border">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-text-2">Attribute Matching Rules (OR-ed)</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setRules([
                    ...rules,
                    {
                      id: `seg_r_${Date.now()}`,
                      clauses: [{ attribute: 'email', operator: 'endsWith', values: ['@company.com'] }],
                    },
                  ])
                }
              >
                <Plus size={12} className="mr-1" /> Add Rule
              </Button>
            </div>

            {rules.map((r, rIdx) => (
              <div key={r.id} className="p-3 rounded-md bg-bg-2 border border-border space-y-2">
                {r.clauses.map((c, cIdx) => (
                  <div key={cIdx} className="flex items-center gap-2 text-xs">
                    <input
                      type="text"
                      value={c.attribute}
                      onChange={(e) => {
                        const next = [...rules];
                        next[rIdx]!.clauses[cIdx]!.attribute = e.target.value;
                        setRules(next);
                      }}
                      placeholder="attribute"
                      className="w-1/3 h-7 px-2 bg-bg-1 border border-border rounded font-mono text-text-1"
                    />
                    <select
                      value={c.operator}
                      onChange={(e) => {
                        const next = [...rules];
                        next[rIdx]!.clauses[cIdx]!.operator = e.target.value;
                        setRules(next);
                      }}
                      className="h-7 px-2 bg-bg-1 border border-border rounded font-mono text-text-2"
                    >
                      <option value="eq">eq</option>
                      <option value="neq">neq</option>
                      <option value="in">in</option>
                      <option value="contains">contains</option>
                      <option value="endsWith">endsWith</option>
                      <option value="startsWith">startsWith</option>
                    </select>
                    <input
                      type="text"
                      value={c.values.join(', ')}
                      onChange={(e) => {
                        const next = [...rules];
                        const raw = e.target.value;
                        next[rIdx]!.clauses[cIdx]!.values = raw.includes(',')
                          ? raw.split(',').map((s) => s.trim())
                          : [raw];
                        setRules(next);
                      }}
                      className="flex-1 h-7 px-2 bg-bg-1 border border-border rounded font-mono text-text-1"
                    />
                    <button
                      type="button"
                      onClick={() => setRules(rules.filter((_, i) => i !== rIdx))}
                      className="p-1 text-text-3 hover:text-danger"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            ))}
          </div>

          {errorMsg && <NoticeBanner variant="danger">{errorMsg}</NoticeBanner>}

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saveMutation.isPending}>
              {editingSegment ? 'Save Segment' : 'Create Segment'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
