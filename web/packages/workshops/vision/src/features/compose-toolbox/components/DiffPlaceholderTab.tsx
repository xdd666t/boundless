import React, { useEffect, useRef, useState } from 'react';
import { Diff, ImageIcon } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { cn } from '../../../shared/utils';
import { PlaceholderView } from './PlaceholderView';
import { UiDiffView } from './UiDiffView';

export interface DiffPlaceholderTabProps {
  assets: ImageAsset[];
  inspectorCollapsed?: boolean;
  initialView?: 'diff' | 'placeholder';
  onRememberView?: (view: 'diff' | 'placeholder') => void;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onOpenOnlineSearch?: () => void;
  onLoadDemoSample?: () => void;
  onImportGeneratedBytes: (bytes: Uint8Array, name: string, mime: string) => Promise<ImageAsset | null>;
  onSaveBytes: (bytes: Uint8Array, name: string, ext: string, opts?: { successToast?: string }) => Promise<boolean>;
  onCopyBytes: (bytes: Uint8Array, mime: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const DiffPlaceholderTab: React.FC<DiffPlaceholderTabProps> = (p) => {
  const [view, setView] = useState<'diff' | 'placeholder'>(p.initialView ?? 'diff');
  const touchedRef = useRef(false);

  useEffect(() => {
    if (!touchedRef.current && p.initialView) setView(p.initialView);
  }, [p.initialView]);

  const handleSelectView = (next: 'diff' | 'placeholder') => {
    touchedRef.current = true;
    setView(next);
    p.onRememberView?.(next);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-center border-b border-line/75 bg-sidebar/30 px-4 py-2">
        <div
          role="tablist"
          aria-label="UI 对比与占位图子工具"
          className="inline-flex rounded-full border border-line/85 bg-surface-muted/85 p-0.5 shadow-soft"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === 'diff'}
            onClick={() => handleSelectView('diff')}
            className={cn(
              'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1 text-xs font-medium transition',
              view === 'diff'
                ? 'bg-surface font-semibold text-accent-ink shadow-soft'
                : 'text-ink-muted hover:text-ink'
            )}
          >
            <Diff className="h-3.5 w-3.5" />
            UI 对比
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'placeholder'}
            onClick={() => handleSelectView('placeholder')}
            className={cn(
              'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1 text-xs font-medium transition',
              view === 'placeholder'
                ? 'bg-surface font-semibold text-accent-ink shadow-soft'
                : 'text-ink-muted hover:text-ink'
            )}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            占位图
          </button>
        </div>
      </div>

      {view === 'diff' ? (
        <UiDiffView
          assets={p.assets}
          inspectorCollapsed={p.inspectorCollapsed}
          onImportFiles={p.onImportFiles}
          onPasteClipboard={p.onPasteClipboard}
          onOpenOnlineSearch={p.onOpenOnlineSearch}
          onLoadDemoSample={p.onLoadDemoSample}
          onSaveBytes={p.onSaveBytes}
          onCopyBytes={p.onCopyBytes}
          onPushToast={p.onPushToast}
        />
      ) : (
        <PlaceholderView
          inspectorCollapsed={p.inspectorCollapsed}
          onImportGeneratedBytes={p.onImportGeneratedBytes}
          onSaveBytes={p.onSaveBytes}
          onCopyBytes={p.onCopyBytes}
          onPushToast={p.onPushToast}
        />
      )}
    </div>
  );
};
