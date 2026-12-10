import React from 'react';

export interface DiffViewerProps {
  leftLabel: string;
  leftState: unknown;
  rightLabel: string;
  rightState: unknown;
  maxHeightClass?: string;
}

export const DiffViewer: React.FC<DiffViewerProps> = ({
  leftLabel,
  leftState,
  rightLabel,
  rightState,
  maxHeightClass = 'max-h-52',
}) => {
  const formatJson = (val: unknown) => {
    if (val === undefined) return 'undefined';
    if (val === null) return 'null';
    return JSON.stringify(val, null, 2);
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px] font-mono">
      <div className={`bg-bg-2 border border-border rounded-md overflow-auto ${maxHeightClass}`}>
        <div className="px-3 py-1.5 border-b border-border bg-bg-3/40 text-text-3 font-medium sticky top-0">
          {leftLabel}
        </div>
        <pre className="p-3 text-text-2 leading-relaxed whitespace-pre-wrap break-words">
          {formatJson(leftState)}
        </pre>
      </div>
      <div className={`bg-bg-2 border border-accent/35 rounded-md overflow-auto ${maxHeightClass}`}>
        <div className="px-3 py-1.5 border-b border-accent/25 bg-accent-soft text-accent font-medium sticky top-0">
          {rightLabel}
        </div>
        <pre className="p-3 text-text-1 leading-relaxed whitespace-pre-wrap break-words">
          {formatJson(rightState)}
        </pre>
      </div>
    </div>
  );
};
