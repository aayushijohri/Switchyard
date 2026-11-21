import React from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, helperText, id, ...props }, ref) => {
    const inputId = id || props.name || Math.random().toString(36).substring(2);

    return (
      <div className="w-full space-y-1">
        {label && (
          <label htmlFor={inputId} className="block text-xs font-medium text-text-2">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={twMerge(
            clsx(
              'w-full h-8 px-2.5 bg-bg-2 border border-border rounded text-xs text-text-1 placeholder:text-text-3',
              'focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-colors',
              error && 'border-danger focus:border-danger focus:ring-danger',
              className
            )
          )}
          {...props}
        />
        {error && <p className="text-[11px] text-danger">{error}</p>}
        {!error && helperText && <p className="text-[11px] text-text-3">{helperText}</p>}
      </div>
    );
  }
);

Input.displayName = 'Input';
