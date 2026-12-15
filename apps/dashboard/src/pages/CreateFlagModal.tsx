import React, { useState } from 'react';
import { SlideOver } from '../components/ui/SlideOver.js';
import { Input } from '../components/ui/Input.js';
import { Button } from '../components/ui/Button.js';
import { NoticeBanner } from '../components/ui/NoticeBanner.js';
import { apiRequest } from '../lib/api.js';
import { Plus, Trash2 } from 'lucide-react';

export interface CreateFlagModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectKey: string;
  onCreated: () => void;
}

export const CreateFlagModal: React.FC<CreateFlagModalProps> = ({
  isOpen,
  onClose,
  projectKey,
  onCreated,
}) => {
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<'boolean' | 'string' | 'number' | 'json'>('boolean');
  const [clientVisible, setClientVisible] = useState(false);
  const [tags, setTags] = useState('checkout, web');
  const [variants, setVariants] = useState<Array<{ key: string; value: string }>>([
    { key: 'control', value: 'baseline' },
    { key: 'treatment', value: 'variant-b' },
  ]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleNameChange = (val: string) => {
    setName(val);
    setKey(
      val
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
    );
  };

  const handleAddVariant = () => {
    setVariants([...variants, { key: `variant-${variants.length + 1}`, value: '' }]);
  };

  const handleRemoveVariant = (index: number) => {
    if (variants.length <= 2) return;
    setVariants(variants.filter((_, i) => i !== index));
  };

  const handleVariantChange = (index: number, field: 'key' | 'value', val: string) => {
    const next = [...variants];
    next[index]![field] = val;
    setVariants(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    let parsedVariants: any[] = [];
    if (kind === 'boolean') {
      parsedVariants = [
        { key: 'true', value: true },
        { key: 'false', value: false },
      ];
    } else {
      try {
        parsedVariants = variants.map((v) => {
          let parsedVal: any = v.value;
          if (kind === 'number') parsedVal = Number(v.value);
          if (kind === 'json') parsedVal = JSON.parse(v.value);
          return { key: v.key.trim(), value: parsedVal };
        });
      } catch (parseErr: any) {
        setError(`JSON variant value parse error: ${parseErr.message}`);
        setLoading(false);
        return;
      }
    }

    try {
      const tagList = tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      await apiRequest(`/api/projects/${projectKey}/flags`, {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          key: key.trim(),
          description: description.trim() || undefined,
          kind,
          clientVisible,
          variants: parsedVariants,
          tags: tagList,
        }),
      });

      onCreated();
      onClose();
      setName('');
      setKey('');
      setDescription('');
    } catch (err: any) {
      setError(err.message || 'Failed to create flag');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SlideOver
      isOpen={isOpen}
      onClose={onClose}
      title="Create Feature Flag"
      description="Provisions independent OFF states across Development, Staging, and Production."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Flag Name"
          placeholder="e.g. New Checkout Experience"
          value={name}
          onChange={(e) => handleNameChange(e.target.value)}
          required
        />
        <Input
          label="Flag Key"
          placeholder="e.g. new-checkout"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          helperText="Immutable lowercase identifier passed to SDK calls."
          required
        />
        <Input
          label="Description (optional)"
          placeholder="Ramping new checkout flow for Q4"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <Input
          label="Tags (comma separated)"
          placeholder="checkout, payments, q4"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
        />

        {/* Flag Kind Selector */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-text-2">Flag Kind</label>
          <div className="grid grid-cols-4 gap-2">
            {(['boolean', 'string', 'number', 'json'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`py-1.5 text-xs font-mono rounded-md border capitalize transition-colors ${
                  kind === k
                    ? 'bg-accent-soft border-accent text-accent font-semibold'
                    : 'bg-bg-2 border-border text-text-2 hover:border-border-strong'
                }`}
              >
                {k}
              </button>
            ))}
          </div>
        </div>

        {/* Variants editor for non-boolean flags */}
        {kind !== 'boolean' && (
          <div className="space-y-2 pt-2 border-t border-border">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-text-2">Variants (min 2)</label>
              <button
                type="button"
                onClick={handleAddVariant}
                className="text-xs font-mono text-accent hover:underline flex items-center gap-1"
              >
                <Plus size={13} /> Add Variant
              </button>
            </div>
            <div className="space-y-2">
              {variants.map((v, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={v.key}
                    onChange={(e) => handleVariantChange(idx, 'key', e.target.value)}
                    placeholder="variant key"
                    className="w-1/3 h-8 px-2 bg-bg-2 border border-border rounded-md text-xs font-mono text-text-1"
                    required
                  />
                  <input
                    type="text"
                    value={v.value}
                    onChange={(e) => handleVariantChange(idx, 'value', e.target.value)}
                    placeholder={kind === 'json' ? '{"theme": "dark"}' : 'value'}
                    className="flex-1 h-8 px-2 bg-bg-2 border border-border rounded-md text-xs font-mono text-text-1"
                    required
                  />
                  {variants.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveVariant(idx)}
                      className="text-text-3 hover:text-danger p-1"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <label className="flex items-start gap-2.5 p-3 rounded-md bg-bg-2 border border-border cursor-pointer">
          <input
            type="checkbox"
            checked={clientVisible}
            onChange={(e) => setClientVisible(e.target.checked)}
            className="mt-0.5 accent-accent"
          />
          <span className="text-xs leading-normal">
            <strong className="text-text-1 block">Expose to browser client SDK keys</strong>
            <span className="text-text-3">
              Keep unchecked for server-only flags. Client keys (`sy_cli_`) can only evaluate explicitly client-visible flags.
            </span>
          </span>
        </label>

        <NoticeBanner variant="info">
          Flags are initialized <strong>OFF</strong> in all environments to prevent accidental production exposure.
        </NoticeBanner>

        {error && <NoticeBanner variant="danger">{error}</NoticeBanner>}

        <div className="flex justify-end gap-2 pt-4 border-t border-border">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={loading}>
            Create Flag
          </Button>
        </div>
      </form>
    </SlideOver>
  );
};
