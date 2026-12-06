import React from 'react';
import { Plus } from 'lucide-react';
import { cn } from '../../../shared/utils';

export interface SidebarBrandHeaderProps {
  compact?: boolean;
  ultraCompact?: boolean;
  onImportFiles: () => void;
}

const MiniBrandLogo: React.FC<{ compact?: boolean }> = ({ compact }) => (
  <span
    aria-hidden="true"
    className={cn(
      'flex shrink-0 items-center justify-center rounded-[6px] bg-accent text-accent-contrast shadow-soft',
      compact ? 'h-5 w-5' : 'h-[22px] w-[22px]'
    )}
  >
    <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="12" r="3.6" stroke="currentColor" strokeWidth="1.9" />
      <circle cx="17" cy="7" r="1.2" fill="currentColor" />
    </svg>
  </span>
);

export const SidebarBrandHeader: React.FC<SidebarBrandHeaderProps> = ({
  compact = false,
  ultraCompact = false,
  onImportFiles,
}) => (
  <div
    data-sidebar-brand-header="true"
    data-compact={compact ? 'true' : 'false'}
    data-ultra-compact={ultraCompact ? 'true' : 'false'}
    className={cn(
      'flex h-[50px] shrink-0 items-center justify-between border-b border-line/80',
      compact ? 'gap-1.5 px-2.5' : 'gap-2 px-3'
    )}
  >
    <div className={cn('flex min-w-0 items-center', compact ? 'gap-1.5' : 'gap-2')}>
      <MiniBrandLogo compact={compact} />
      <span
        data-testid="sidebar-brand-title"
        className={cn(
          'whitespace-nowrap font-bold tracking-tight text-ink',
          compact ? 'text-[12.5px]' : 'text-[13.5px]'
        )}
      >
        视觉工坊
      </span>
    </div>

    <button
      type="button"
      onClick={onImportFiles}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-lg border border-line bg-surface/80 font-medium text-ink-muted transition hover:border-accent/50 hover:bg-surface-hover hover:text-ink active:scale-95',
        ultraCompact
          ? 'h-[26px] w-[26px] p-0'
          : compact
            ? 'h-[26px] gap-0.5 px-1.5 text-[11px]'
            : 'h-7 gap-1 px-2 text-[11.5px]'
      )}
      title="导入本地图片（也可直接拖入或 Ctrl+V 粘贴）"
      aria-label="导入本地图片"
    >
      <Plus className={compact && !ultraCompact ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} strokeWidth={2.2} />
      {!ultraCompact && <span className="whitespace-nowrap">导入</span>}
    </button>
  </div>
);
