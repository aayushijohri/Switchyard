import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Target, Trash2, Archive, Edit3, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Modal } from '../components/ui/Modal.js';
import { Input } from '../components/ui/Input.js';

export const SegmentsPage: React.FC = () => {
  const { projectKey = 'my-first-project' } = useParams();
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

  const { data, isLoading, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['segments', 'paged', projectKey],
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
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-1">Targeting Segments</h1>
          <p className="text-xs text-text-2 mt-0.5">
            Define reusable user cohorts once and reference them across multiple flags cleanly.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={openCreateModal} className="gap-1.5 self-start">
          <Plus size={14} /> Create Segment
        </Button>
      </div>

      {bannerError && (
        <div className="p-3 rounded-lg bg-danger/10 border border-danger/25 text-danger text-xs flex items-center justify-between">
          <span className="flex items-center gap-2">
            <AlertCircle size={14} />
            {bannerError}
          </span>
          <button onClick={() => setBannerError(null)} className="underline">Dismiss</button>
        </div>
      )}

      <div className="bg-bg-1 border border-border rounded-xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="p-10 text-center text-xs text-text-3">Loading targeting segments...</div>
        ) : segments.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Target size={24} className="mx-auto text-text-3" />
            <p className="text-sm text-text-2">No reusable segments configured yet.</p>
            <p className="text-xs text-text-3 max-w-md mx-auto">
              Create segments like <code className="font-mono text-accent">beta-testers</code> or{' '}
              <code className="font-mono text-accent">enterprise-accounts</code> to avoid duplicating rules across flags.
            </p>
            <Button variant="primary" size="sm" onClick={openCreateModal}>
              Create First Segment
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {segments.map((seg) => (
              <div key={seg.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-bg-2/30 transition">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-sm font-semibold text-text-1">{seg.name}</span>
                    <Badge variant="accent">{seg.key}</Badge>
                    <Badge variant="neutral">v{seg.version}</Badge>
                  </div>
                  {seg.description && <p className="text-xs text-text-2">{seg.description}</p>}
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-text-3 pt-1">
                    <span>{seg.includedKeys?.length || 0} included keys</span>
                    <span>•</span>
                    <span>{seg.excludedKeys?.length || 0} excluded keys</span>
                    <span>•</span>
                    <span>{seg.rules?.length || 0} attribute rule{(seg.rules?.length || 0) === 1 ? '' : 's'}</span>
                  </div>

                  {seg.usedByFlags?.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
                      <span className="text-[11px] text-text-3">Referenced by:</span>
                      {seg.usedByFlags.map((ref: any) => (
                        <Link key={ref.flagKey} to={`/p/${projectKey}/flags/${ref.flagKey}`}>
                          <Badge variant="lime" className="hover:opacity-80">
                            {ref.flagKey} ({ref.environments.join(', ')})
                          </Badge>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 self-start sm:self-center">
                  <Button variant="secondary" size="sm" onClick={() => openEditModal(seg)} className="gap-1.5">
                    <Edit3 size={12} /> Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => archiveMutation.mutate(seg)}
                    className="text-text-3 hover:text-danger gap-1"
                    title="Archive segment"
                  >
                    <Archive size={13} />
                  </Button>
                </div>
              </div>
            ))}
            {hasNextPage && (
              <div className="p-3 bg-bg-2/40 flex justify-center">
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
        description="Excluded keys always take precedence over included keys and rules."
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

          {/* Attribute Rules */}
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
              <div key={r.id} className="p-3 rounded-lg bg-bg-2 border border-border space-y-2">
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

          {errorMsg && (
            <div className="p-2.5 rounded-md bg-danger/10 border border-danger/25 text-danger text-xs">
              {errorMsg}
            </div>
          )}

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
