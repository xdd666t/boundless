import React from 'react';
import { cn } from '../utils';

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  className?: string;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={cn(
      'flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-2 text-left transition hover:border-accent/40 disabled:cursor-not-allowed disabled:opacity-50',
      className
    )}
  >
    {(label || description) && (
      <div className="min-w-0">
        {label && <div className="text-xs font-semibold text-ink">{label}</div>}
        {description && <div className="mt-0.5 text-3xs text-ink-subtle">{description}</div>}
      </div>
    )}
    <span
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
        checked ? 'bg-accent ring-1 ring-inset ring-black/15' : 'bg-line-strong'
      )}
    >
      <span
        className={cn(
          'inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm ring-1 ring-black/15 transition-transform',
          checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
        )}
      />
    </span>
  </button>
);
