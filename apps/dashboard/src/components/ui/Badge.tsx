import React from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface BadgeProps {
  variant?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent' | 'lime' | 'steel';
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({ variant = 'neutral', dot = false, children, className }) => {
  const styles: Record<NonNullable<BadgeProps['variant']>, string> = {
    neutral: 'bg-bg-2 text-text-2 border-border',
    steel: 'bg-bg-2 text-steel border-border-strong',
    success: 'bg-success/10 text-success border-success/25',
    warning: 'bg-warning/10 text-warning border-warning/30',
    danger: 'bg-danger/10 text-danger border-danger/25',
    accent: 'bg-accent/10 text-accent border-accent/30',
    lime: 'bg-accent/10 text-accent border-accent/30',
  };

  const dots: Record<NonNullable<BadgeProps['variant']>, string> = {
    neutral: 'bg-text-3',
    steel: 'bg-steel',
    success: 'bg-success',
    warning: 'bg-warning',
    danger: 'bg-danger',
    accent: 'bg-accent',
    lime: 'bg-accent',
  };

  return (
    <span
      className={twMerge(
        clsx(
          'inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono font-medium border select-none leading-tight',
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
