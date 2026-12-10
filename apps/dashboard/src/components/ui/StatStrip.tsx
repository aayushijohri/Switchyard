import React from 'react';
import { Link } from 'react-router-dom';

export interface StatStripItem {
  label: string;
  value: string | number;
  hint?: string;
  tone?: 'default' | 'accent' | 'success' | 'warning' | 'danger';
  to?: string;
}

export interface StatStripProps {
  items: StatStripItem[];
}

export const StatStrip: React.FC<StatStripProps> = ({ items }) => {
  const toneText = {
    default: 'text-text-1',
    accent: 'text-accent',
    success: 'text-success',
    warning: 'text-warning',
    danger: 'text-danger',
  };

  return (
    <div
      className="bg-bg-1 border border-border rounded-lg grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-border overflow-hidden"
    >
      {items.map((item) => {
        const inner = (
          <div className="p-3.5 sm:px-4 sm:py-3.5 h-full flex flex-col justify-between gap-1 hover:bg-bg-2/40 transition-colors">
            <span className="text-[11px] font-mono uppercase tracking-wider text-text-3">
              {item.label}
            </span>
            <div className={`text-xl font-semibold font-mono tabular-nums ${toneText[item.tone || 'default']}`}>
              {item.value}
            </div>
            {item.hint && <span className="text-[11px] text-text-2 truncate">{item.hint}</span>}
          </div>
        );

        return item.to ? (
          <Link
            key={item.label}
            to={item.to}
            className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          >
            {inner}
          </Link>
        ) : (
          <div key={item.label}>{inner}</div>
        );
      })}
    </div>
  );
};
