import React from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface BadgeProps {
  variant?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent' | 'lime';
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({ variant = 'neutral', dot = false, children, className }) => {
  const styles = {
    neutral: 'bg-bg-2 text-text-2 border-border',
    success: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
    warning: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
    danger: 'bg-red-500/10 text-red-400 border-red-500/25',
    accent: 'bg-sky-500/10 text-sky-400 border-sky-500/25',
    lime: 'bg-[#C5FF45]/10 text-[#C5FF45] border-[#C5FF45]/25',
  };

  const dots = {
    neutral: 'bg-text-3',
    success: 'bg-emerald-400',
    warning: 'bg-amber-400',
    danger: 'bg-red-400',
    accent: 'bg-sky-400',
    lime: 'bg-[#C5FF45]',
  };

  return (
    <span
      className={twMerge(
        clsx(
          'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-mono border select-none leading-tight',
          styles[variant],
          className
        )
      )}
    >
      {dot && <span className={clsx('w-1.5 h-1.5 rounded-full flex-shrink-0', dots[variant])} />}
      {children}
    </span>
  );
};
