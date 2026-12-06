import React from 'react';
import { Eye, EyeOff, GripVertical, Play } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { cn, useDragReorder } from '../../../shared/utils';

export interface GifComposeFrameListProps {
  orderedAssets: readonly ImageAsset[];
  excludedIds: ReadonlySet<string>;
  onReorderIds: (nextIds: string[]) => void;
  onToggleExclude: (id: string) => void;
}

export const GifComposeFrameList: React.FC<GifComposeFrameListProps> = ({
  orderedAssets,
  excludedIds,
  onReorderIds,
  onToggleExclude,
}) => {
  const ids = orderedAssets.map((a) => a.id);
  const dnd = useDragReorder({
    ids,
    mimeType: 'application/x-upm-gif-compose-order',
    onReorder: (nextIds) => onReorderIds(nextIds),
  });

  if (orderedAssets.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center text-center text-xs text-ink-muted">
        <Play className="mb-2 h-6 w-6 text-accent-ink" />
        <p className="font-semibold text-ink">请先导入至少 2 张图片以合成 GIF</p>
        <p className="mt-1 text-2xs text-ink-subtle">
          导入后可在此可视化拖拽调整帧顺序与一键排除不需要的帧
        </p>
      </div>
    );
  }

  let activeFrameNum = 0;

  return (
    <div className="flex flex-1 flex-col space-y-2.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-ink">
          合成帧序（已选 {orderedAssets.length - excludedIds.size} / {orderedAssets.length} 帧）
        </span>
        <span className="text-2xs text-ink-subtle">拖拽调整帧序 · Alt+↑/↓ 键盘微调</span>
      </div>

      <div
        {...dnd.containerHandlers}
        className="nm-scroll-stable space-y-1.5 overflow-y-auto py-0.5"
      >
        {orderedAssets.map((asset) => {
          const excluded = excludedIds.has(asset.id);
          const frameNo = excluded ? null : ++activeFrameNum;
          const dropPos = dnd.getDropIndicator(asset.id);
          const isDragging = dnd.draggingId === asset.id;

          return (
            <div
              key={asset.id}
              tabIndex={0}
              data-testid={`gif-frame-item-${asset.id}`}
              {...dnd.getDragHandlers(asset.id)}
              className={cn(
                'relative flex items-center gap-2 rounded-xl border border-line/80 bg-surface/85 px-2.5 py-1.5 text-xs transition focus:outline-none focus-visible:ring-1 focus-visible:ring-accent',
                isDragging && 'opacity-45',
                excluded && 'opacity-45'
              )}
            >
              {dropPos === 'before' && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-2 -top-[3px] z-10 h-[2px] rounded-full bg-accent"
                />
              )}
              {dropPos === 'after' && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-2 -bottom-[3px] z-10 h-[2px] rounded-full bg-accent"
                />
              )}
              <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-ink-subtle active:cursor-grabbing" />
              <span className="w-7 shrink-0 font-mono text-2xs font-semibold text-accent-ink tabular-nums">
                {frameNo ? `#${frameNo}` : '忽略'}
              </span>
              <div className="upm-checkerboard-sm h-8 w-8 shrink-0 overflow-hidden rounded-md border border-line/70">
                {asset.originalUrl && (
                  <img src={asset.originalUrl} alt="" className="h-full w-full object-cover" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-ink">{asset.name}</div>
                <div className="font-mono text-3xs text-ink-subtle tabular-nums">
                  {asset.width}×{asset.height}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onToggleExclude(asset.id)}
                aria-label={excluded ? `恢复帧 ${asset.name}` : `排除帧 ${asset.name}`}
                title={excluded ? '恢复此帧参与合成' : '排除此帧不参与合成'}
                className={cn(
                  'upm-icon-btn h-6 w-6 shrink-0',
                  excluded ? 'text-ink-subtle hover:text-accent-ink' : 'text-ink-muted hover:text-danger'
                )}
              >
                {excluded ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
