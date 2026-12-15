import React from 'react';
import type { FlagVariant } from '@switchyard/eval-core';
import type { FlagEnvironmentConfigState } from '../../lib/types.js';

export interface RolloutEditorProps {
  fallthrough: FlagEnvironmentConfigState['fallthrough'];
  variants: FlagVariant[];
  onChange: (nextFallthrough: FlagEnvironmentConfigState['fallthrough']) => void;
}

const ALLOCATION_COLORS = ['bg-accent', 'bg-steel', 'bg-success', 'bg-copper'];

export const RolloutEditor: React.FC<RolloutEditorProps> = ({ fallthrough, variants, onChange }) => {
  const strategy = fallthrough?.type ?? 'variant';

  const handleStrategyChange = (nextType: 'variant' | 'rollout') => {
    if (nextType === 'variant') {
      onChange({ type: 'variant', variant: variants[0]?.key || 'false' });
      return;
    }

    const first = variants[0]?.key || 'true';
    const rest = variants.slice(1);
    const variations =
      rest.length > 0
        ? [
            { variant: first, weight: 5000 },
            ...rest.map((v, idx) => ({
              variant: v.key,
              weight:
                idx === rest.length - 1
                  ? 5000 - (rest.length - 1) * Math.floor(5000 / rest.length)
                  : Math.floor(5000 / rest.length),
            })),
          ]
        : [{ variant: first, weight: 10000 }];

    onChange({
      type: 'rollout',
      bucketBy: 'key',
      variations,
    });
  };

  const formatPercent = (basisPoints: number): string => {
    const pct = basisPoints / 100;
    return Number.isInteger(pct) ? String(pct) : String(Number(pct.toFixed(2)));
  };

  const totalBp =
    fallthrough.type === 'rollout'
      ? fallthrough.variations.reduce((sum, v) => sum + v.weight, 0)
      : 10000;

  return (
    <div className="bg-bg-1 border border-border rounded-lg p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-text-1">Default Rule (Fallthrough)</h2>
          <p className="text-xs text-text-3 mt-0.5">
            Applied deterministically using Weighted Rendezvous bucketing when no targeting rule matches.
          </p>
        </div>
        <select
          aria-label="Fallthrough strategy"
          value={strategy}
          onChange={(e) => handleStrategyChange(e.target.value as 'variant' | 'rollout')}
          className="h-8 px-2.5 bg-bg-2 border border-border rounded-md text-xs font-mono text-text-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
          <option value="variant">Single Variant</option>
          <option value="rollout">Percentage Rollout</option>
        </select>
      </div>

      {fallthrough.type === 'variant' ? (
        <div className="flex items-center justify-between text-xs pt-2 border-t border-border">
          <label htmlFor="fallthrough-single-variant" className="text-text-2">
            Serve variant:
          </label>
          <select
            id="fallthrough-single-variant"
            value={fallthrough.variant}
            onChange={(e) => onChange({ type: 'variant', variant: e.target.value })}
            className="h-8 px-2.5 bg-bg-2 border border-border rounded-md text-xs font-mono text-text-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          >
            {variants.map((v) => (
              <option key={v.key} value={v.key}>
                {v.key}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="space-y-3 pt-2 border-t border-border">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="fallthrough-bucket-by" className="text-text-2">
              Bucket by attribute:
            </label>
            <input
              id="fallthrough-bucket-by"
              type="text"
              value={fallthrough.bucketBy || 'key'}
              onChange={(e) =>
                onChange({
                  ...fallthrough,
                  bucketBy: e.target.value || 'key',
                })
              }
              className="w-36 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-xs text-text-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            />
          </div>

          {/* Stacked Allocation Bar */}
          <div className="h-3 w-full rounded overflow-hidden flex bg-bg-2 border border-border">
            {fallthrough.variations.map((v, idx) => (
              <div
                key={v.variant}
                className={ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length]}
                style={{ width: `${Math.max(0, Math.min(100, v.weight / 100))}%` }}
                title={`${v.variant}: ${formatPercent(v.weight)}%`}
              />
            ))}
          </div>

          {fallthrough.variations.map((v, vIdx) => (
            <div key={v.variant} className="flex items-center justify-between text-xs">
              <label htmlFor={`rollout-pct-${v.variant}`} className="font-mono text-text-1">
                {v.variant}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id={`rollout-pct-${v.variant}`}
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  aria-label={`${v.variant} rollout percentage`}
                  value={formatPercent(v.weight)}
                  onChange={(e) => {
                    const raw = Number(e.target.value);
                    const clampedPct = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0;
                    const newWeight = Math.round(clampedPct * 100);
                    onChange({
                      ...fallthrough,
                      variations: fallthrough.variations.map((item, idx) =>
                        idx === vIdx ? { ...item, weight: newWeight } : item
                      ),
                    });
                  }}
                  className="w-24 h-7 px-2 bg-bg-2 border border-border rounded text-right font-mono text-xs text-text-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                />
                <span className="text-text-3 font-mono">%</span>
              </div>
            </div>
          ))}

          <p className={`text-[11px] font-mono ${totalBp === 10000 ? 'text-text-3' : 'text-danger'}`}>
            Allocation total: {totalBp} / 10000 basis points ({formatPercent(totalBp)}%)
            {totalBp !== 10000 ? ' — weights must total exactly 100% (10000 basis points).' : ''}
          </p>
        </div>
      )}
    </div>
  );
};
