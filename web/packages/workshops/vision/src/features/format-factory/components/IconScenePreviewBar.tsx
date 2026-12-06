import React from 'react';
import { X } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { IconFitMode } from '../types';

export interface IconScenePreviewBarProps {
  imageUrl: string;
  appName: string;
  fitMode: IconFitMode;
  backgroundColor: string;
  paddingPercent: number;
}

const IconTilePreview: React.FC<{
  imageUrl: string;
  fitMode: IconFitMode;
  backgroundColor: string;
  paddingPercent: number;
  className?: string;
}> = ({ imageUrl, fitMode, backgroundColor, paddingPercent, className }) => {
  const isTransparent = !backgroundColor || backgroundColor === 'transparent';
  return (
    <span
      style={{
        backgroundColor: isTransparent ? undefined : backgroundColor,
        padding: `${paddingPercent}%`,
      }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden',
        isTransparent && 'upm-checkerboard-sm',
        className
      )}
    >
      <img
        src={imageUrl}
        alt=""
        className={cn('h-full w-full', fitMode === 'cover' ? 'object-cover' : 'object-contain')}
      />
    </span>
  );
};

export const IconScenePreviewBar: React.FC<IconScenePreviewBarProps> = ({
  imageUrl,
  appName,
  fitMode,
  backgroundColor,
  paddingPercent,
}) => {
  const title = appName.trim() || 'My App';

  return (
    <div
      data-testid="icon-scene-preview-bar"
      className="flex min-h-[52px] flex-wrap items-center justify-between gap-2.5 rounded-xl border border-line bg-sidebar/55 px-3 py-2"
    >
      {/* Light browser tab */}
      <div className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 text-3xs font-medium text-ink-subtle">浅色标签</span>
        <div className="flex h-7 w-[142px] items-center gap-1.5 rounded-t-lg border border-slate-200 bg-white px-2 text-slate-800 shadow-soft">
          <IconTilePreview
            imageUrl={imageUrl}
            fitMode={fitMode}
            backgroundColor={backgroundColor}
            paddingPercent={paddingPercent}
            className="h-4 w-4 rounded-[3px]"
          />
          <span className="min-w-0 flex-1 truncate text-3xs font-medium">{title}</span>
          <X className="h-2.5 w-2.5 shrink-0 text-slate-400" />
        </div>
      </div>

      {/* Dark browser tab */}
      <div className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 text-3xs font-medium text-ink-subtle">深色标签</span>
        <div className="flex h-7 w-[142px] items-center gap-1.5 rounded-t-lg border border-slate-700 bg-slate-900 px-2 text-slate-100 shadow-soft">
          <IconTilePreview
            imageUrl={imageUrl}
            fitMode={fitMode}
            backgroundColor={backgroundColor}
            paddingPercent={paddingPercent}
            className="h-4 w-4 rounded-[3px]"
          />
          <span className="min-w-0 flex-1 truncate text-3xs font-medium">{title}</span>
          <X className="h-2.5 w-2.5 shrink-0 text-slate-500" />
        </div>
      </div>

      {/* iOS rounded app icon */}
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-3xs font-medium text-ink-subtle">iOS 图标</span>
        <div className="flex items-center gap-1.5">
          <IconTilePreview
            imageUrl={imageUrl}
            fitMode={fitMode}
            backgroundColor={backgroundColor}
            paddingPercent={paddingPercent}
            className="h-9 w-9 rounded-[22%] border border-line-strong/60 shadow-soft"
          />
          <span className="max-w-[72px] truncate text-3xs font-medium text-ink-muted">{title}</span>
        </div>
      </div>
    </div>
  );
};
