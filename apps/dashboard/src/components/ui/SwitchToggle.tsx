import React from 'react';
import { Lock } from 'lucide-react';

export interface SwitchToggleProps {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  tone?: 'production' | 'standard';
  ariaLabel: string;
  showLabel?: boolean;
}

export const SwitchToggle: React.FC<SwitchToggleProps> = ({
  checked,
  onChange,
  disabled = false,
  tone = 'standard',
  ariaLabel,
  showLabel = false,
}) => {
  const activeBg = tone === 'production' ? 'bg-accent' : 'bg-success';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onChange}
      className="inline-flex items-center gap-2 group focus-visible:outline-none disabled:opacity-45 disabled:cursor-not-allowed"
    >
      <span
        className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full border transition-colors group-focus-visible:ring-2 group-focus-visible:ring-accent group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-bg-1 ${
          checked ? `${activeBg} border-transparent` : 'bg-bg-3 border-border-strong'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full transition-transform ${
            checked
              ? tone === 'production'
                ? 'translate-x-[18px] bg-accent-ink'
                : 'translate-x-[18px] bg-white'
              : 'translate-x-[2px] bg-text-2'
          }`}
        />
      </span>
      {showLabel && (
        <span className={`text-[11px] font-mono font-semibold ${checked ? 'text-text-1' : 'text-text-3'}`}>
          {checked ? 'ON' : 'OFF'}
        </span>
      )}
      {disabled && <Lock size={11} className="text-text-3" aria-hidden="true" />}
    </button>
  );
};
