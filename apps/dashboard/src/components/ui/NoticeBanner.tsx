import React from 'react';
import { AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react';

export interface NoticeBannerProps {
  variant?: 'info' | 'success' | 'warning' | 'danger';
  children: React.ReactNode;
  onDismiss?: () => void;
  action?: React.ReactNode;
  className?: string;
}

export const NoticeBanner: React.FC<NoticeBannerProps> = ({
  variant = 'info',
  children,
  onDismiss,
  action,
  className = '',
}) => {
  const styles = {
    info: 'bg-bg-1 border-border-strong text-text-2',
    success: 'bg-success/10 border-success/30 text-success',
    warning: 'bg-warning/10 border-warning/30 text-warning',
    danger: 'bg-danger/10 border-danger/30 text-danger',
  };

  const icons = {
    info: <Info size={14} className="text-accent flex-shrink-0 mt-0.5" />,
    success: <CheckCircle2 size={14} className="flex-shrink-0 mt-0.5" />,
    warning: <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />,
    danger: <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />,
  };

  return (
    <div
      className={`px-3.5 py-2.5 rounded-md border text-xs flex items-start justify-between gap-3 ${styles[variant]} ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        {icons[variant]}
        <div className="leading-relaxed">{children}</div>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        {action}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="text-[11px] font-mono underline opacity-85 hover:opacity-100"
          >
            Dismiss
          </button>
        )}
      </div>
    </div>
  );
};
