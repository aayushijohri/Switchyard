import React from 'react';

export interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  eyebrow,
  title,
  description,
  actions,
  children,
}) => {
  return (
    <div className="space-y-3 border-b border-border pb-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1 min-w-0">
          {eyebrow && (
            <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-accent">
              {eyebrow}
            </div>
          )}
          <h1 className="text-xl font-semibold tracking-tight text-text-1">{title}</h1>
          {description && <p className="text-xs text-text-2 max-w-2xl leading-relaxed">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </div>
      {children}
    </div>
  );
};
