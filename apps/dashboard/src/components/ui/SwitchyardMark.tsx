import React from 'react';

export interface SwitchyardMarkProps {
  size?: number;
  className?: string;
}

/**
 * Custom Switchyard emblem: diverging rail routing tracks joined by a live signal switch node.
 */
export const SwitchyardMark: React.FC<SwitchyardMarkProps> = ({ size = 28, className = '' }) => {
  return (
    <div
      className={`inline-flex items-center justify-center rounded-md bg-accent text-accent-ink flex-shrink-0 shadow-xs ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.62)}
        height={Math.round(size * 0.62)}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 7h7l4 10h7" />
        <path d="M14 7h7" />
        <circle cx="9.5" cy="7" r="1.75" fill="currentColor" stroke="none" />
        <circle cx="15" cy="17" r="1.75" fill="currentColor" stroke="none" />
      </svg>
    </div>
  );
};
