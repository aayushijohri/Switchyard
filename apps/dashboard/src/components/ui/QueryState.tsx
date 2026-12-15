import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './Button.js';

export interface QueryErrorStateProps {
  title?: string;
  error: unknown;
  onRetry?: () => void;
  compact?: boolean;
}

export function getErrorMessage(error: unknown, fallback = 'Failed to load data from server.'): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
    return (error as { message: string }).message;
  }
  return fallback;
}

export const QueryErrorState: React.FC<QueryErrorStateProps> = ({
  title = 'Unable to load control-plane data',
  error,
  onRetry,
  compact = false,
}) => {
  const message = getErrorMessage(error);
  return (
    <div
      role="alert"
      className={`border border-danger/35 bg-danger/10 rounded-lg text-danger ${
        compact ? 'p-3.5 flex items-center justify-between gap-3' : 'p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4'
      }`}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle size={18} className="shrink-0 mt-0.5 text-danger" aria-hidden="true" />
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-text-1">{title}</p>
          <p className="text-xs text-danger/90">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button type="button" variant="secondary" size="sm" onClick={onRetry} className="gap-1.5 shrink-0">
          <RefreshCw size={13} aria-hidden="true" />
          Retry
        </Button>
      )}
    </div>
  );
};
