import React from 'react';
import { Globe } from 'lucide-react';
import { cn } from '../../../shared/utils';

export interface SidebarSearchEntryProps {
  compact?: boolean;
  active: boolean;
  onClick: () => void;
}

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

export const SidebarSearchEntry: React.FC<SidebarSearchEntryProps> = ({
  compact = false,
  active,
  onClick,
}) => {
  const isMac = isMacPlatform();

  return (
    <div className="shrink-0 border-b border-line/75 px-2 py-1.5">
      <button
        type="button"
        data-testid="sidebar-online-search-entry"
        onClick={onClick}
        aria-current={active ? 'page' : undefined}
        title={isMac ? '全网搜图找素材（快捷键 9 或 ⇧⌘F）' : '全网搜图找素材（快捷键 9 或 Ctrl+Shift+F）'}
        className={cn(
          'group flex h-8 w-full items-center gap-2 rounded-[8px] border px-2 text-[12.5px] transition-colors',
          active
            ? 'border-accent/55 bg-accent-soft font-semibold text-accent-ink shadow-soft'
            : 'border-line/85 bg-surface/85 text-ink/90 hover:border-accent/45 hover:bg-surface-hover/85 hover:text-ink'
        )}
      >
        <Globe
          className="h-[15px] w-[15px] shrink-0 text-accent-ink transition-colors"
          strokeWidth={1.9}
        />
        <span className="min-w-0 flex-1 truncate text-left">{compact ? '搜图' : '全网搜图'}</span>
      </button>
    </div>
  );
};
