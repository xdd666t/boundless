import React, { useEffect, useRef, useState } from 'react';
import { Palette, QrCode } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { cn } from '../../../shared/utils';
import type { PaletteCopyFormat } from '../types';
import { PalettePanelView } from './PalettePanelView';
import { QrStudioView } from './QrStudioView';

export interface PaletteQrTabProps {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  inspectorCollapsed?: boolean;
  initialView?: 'palette' | 'qr';
  onRememberView?: (view: 'palette' | 'qr') => void;
  initialPaletteFmt?: PaletteCopyFormat;
  onRememberPaletteFmt?: (fmt: PaletteCopyFormat) => void;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onOpenOnlineSearch?: () => void;
  onLoadDemoSample?: () => void;
  onImportGeneratedBytes: (bytes: Uint8Array, name: string, mime: string) => Promise<ImageAsset | null>;
  onSaveBytes: (bytes: Uint8Array, name: string, ext: string, opts?: { successToast?: string }) => Promise<boolean>;
  onCopyBytes: (bytes: Uint8Array, mime: string) => Promise<void>;
  onCopyText: (text: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const PaletteQrTab: React.FC<PaletteQrTabProps> = (p) => {
  const [view, setView] = useState<'palette' | 'qr'>(p.initialView ?? 'palette');
  const touchedRef = useRef(false);

  useEffect(() => {
    if (!touchedRef.current && p.initialView) setView(p.initialView);
  }, [p.initialView]);

  const handleSelectView = (next: 'palette' | 'qr') => {
    touchedRef.current = true;
    setView(next);
    p.onRememberView?.(next);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-center border-b border-line/75 bg-sidebar/30 px-4 py-2">
        <div
          role="tablist"
          aria-label="色板与二维码子工具"
          className="inline-flex rounded-full border border-line/85 bg-surface-muted/85 p-0.5 shadow-soft"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === 'palette'}
            onClick={() => handleSelectView('palette')}
            className={cn(
              'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1 text-xs font-medium transition',
              view === 'palette'
                ? 'bg-surface font-semibold text-accent-ink shadow-soft'
                : 'text-ink-muted hover:text-ink'
            )}
          >
            <Palette className="h-3.5 w-3.5" />
            主色调板
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'qr'}
            onClick={() => handleSelectView('qr')}
            className={cn(
              'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1 text-xs font-medium transition',
              view === 'qr'
                ? 'bg-surface font-semibold text-accent-ink shadow-soft'
                : 'text-ink-muted hover:text-ink'
            )}
          >
            <QrCode className="h-3.5 w-3.5" />
            二维码
          </button>
        </div>
      </div>

      {view === 'palette' ? (
        <PalettePanelView
          activeAsset={p.activeAsset}
          inspectorCollapsed={p.inspectorCollapsed}
          initialCopyFmt={p.initialPaletteFmt}
          onRememberCopyFmt={p.onRememberPaletteFmt}
          onImportFiles={p.onImportFiles}
          onPasteClipboard={p.onPasteClipboard}
          onOpenOnlineSearch={p.onOpenOnlineSearch}
          onLoadDemoSample={p.onLoadDemoSample}
          onImportGeneratedBytes={p.onImportGeneratedBytes}
          onSaveBytes={p.onSaveBytes}
          onCopyBytes={p.onCopyBytes}
          onCopyText={p.onCopyText}
          onPushToast={p.onPushToast}
        />
      ) : (
        <QrStudioView
          assets={p.assets}
          activeAsset={p.activeAsset}
          inspectorCollapsed={p.inspectorCollapsed}
          onImportGeneratedBytes={p.onImportGeneratedBytes}
          onSaveBytes={p.onSaveBytes}
          onCopyBytes={p.onCopyBytes}
          onCopyText={p.onCopyText}
          onPushToast={p.onPushToast}
        />
      )}
    </div>
  );
};
