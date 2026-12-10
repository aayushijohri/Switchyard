import React from 'react';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon, title, description, action }) => {
  return (
    <div className="px-6 py-12 text-center space-y-2.5">
      {icon && <div className="mx-auto w-9 h-9 rounded-md bg-bg-2 border border-border flex items-center justify-center text-text-3">{icon}</div>}
      <h2 className="text-sm font-medium text-text-1">{title}</h2>
      {description && <p className="text-xs text-text-2 max-w-md mx-auto leading-relaxed">{description}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
};
