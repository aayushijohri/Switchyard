import React, { useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useFocusTrap } from '../../lib/useFocusTrap.js';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: string;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  maxWidth = 'max-w-lg',
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useFocusTrap(isOpen, panelRef, onClose);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
    >
      <div className="fixed inset-0 bg-black/65 backdrop-blur-xs transition-opacity" onClick={onClose} />

      <div
        ref={panelRef}
        tabIndex={-1}
        className={`relative w-full ${maxWidth} bg-bg-1 border border-border-strong rounded-lg shadow-2xl z-10 overflow-hidden focus:outline-none`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between px-5 py-4 border-b border-border bg-bg-2/40">
          <div>
            <h3 id={titleId} className="text-sm font-semibold text-text-1 tracking-tight">{title}</h3>
            {description && <p id={descriptionId} className="text-xs text-text-2 mt-0.5">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-text-3 hover:text-text-1 p-1 rounded hover:bg-bg-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-5 max-h-[82vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};
