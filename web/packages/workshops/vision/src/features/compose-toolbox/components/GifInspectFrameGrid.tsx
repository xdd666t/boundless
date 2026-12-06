import React from 'react';
import { Archive, Eye, EyeOff, Film, GripVertical, Loader2, Save } from 'lucide-react';
import { cn, useDragReorder } from '../../../shared/utils';
import type { DecodedGifFrame, GifFrameKeepStride } from '../types';

export interface GifInspectFrameGridProps {
  frames: readonly DecodedGifFrame[];
  excludedIndices: ReadonlySet<number>;
  stride: GifFrameKeepStride;
  busy: boolean;
  onReorderIndices: (nextFrameKeys: string[]) => void;
  onToggleExclude: (frameIndex: number) => void;
  onExportSingleFrame: (frame: DecodedGifFrame) => void;
  onExportAllZip: () => void;
  onSwitchToCompose: () => void;
  canCompose: boolean;
}

export const GifInspectFrameGrid: React.FC<GifInspectFrameGridProps> = (p) => {
  const frameIds = p.frames.map((f) => String(f.index));
  const dnd = useDragReorder({
    ids: frameIds,
    mimeType: 'application/x-upm-gif-inspect-order',
    onReorder: p.onReorderIndices,
  });

  if (p.frames.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center text-center text-xs text-ink-muted">
        <Film className="mb-2 h-6 w-6 text-ink-subtle" />
        <p className="font-semibold text-ink">当前选中的图片不是 GIF 动图</p>
        <p className="mt-1 text-2xs text-ink-subtle">
          拖入 GIF 可逐帧拆解、拖拽调序、抽帧瘦身，或使用多图合成制作新动图
        </p>
        {p.canCompose && (
          <button
            type="button"
            onClick={p.onSwitchToCompose}
            className="upm-btn-secondary mt-3 px-3 py-1 text-2xs"
          >
            前往多图合成 GIF
          </button>
        )}
      </div>
    );
  }

  let activeSeq = 0;
  const activeCount = p.frames.filter((f) => !p.excludedIndices.has(f.index)).length;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-ink">
            已拆解 {p.frames.length} 帧（保留 {activeCount} 帧）
          </span>
          <span className="text-3xs text-ink-subtle">拖拽调序 · 角落按钮排除或存单帧</span>
        </div>
        <button
          type="button"
          disabled={p.busy}
          onClick={p.onExportAllZip}
          className="upm-btn-secondary px-2 py-1 text-2xs"
        >
          {p.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
          导出全帧 ZIP
        </button>
      </div>

      <div
        {...dnd.containerHandlers}
        className="grid grid-cols-[repeat(auto-fill,minmax(108px,1fr))] gap-2"
      >
        {p.frames.map((frame) => {
          const id = String(frame.index);
          const excluded = p.excludedIndices.has(frame.index);
          const orderPos = excluded ? -1 : activeSeq++;
          const droppedByStride = !excluded && p.stride > 1 && orderPos % p.stride !== 0;
          const dropPos = dnd.getDropIndicator(id);

          return (
            <div
              key={id}
              tabIndex={0}
              data-testid={`gif-inspect-frame-${frame.index}`}
              {...dnd.getDragHandlers(id)}
              className={cn(
                'group relative overflow-hidden rounded-lg border bg-surface/85 transition focus:outline-none focus-visible:ring-1 focus-visible:ring-accent',
                dnd.draggingId === id && 'opacity-45',
                excluded ? 'border-line/60 opacity-45' : droppedByStride ? 'border-dashed border-line opacity-60' : 'border-line hover:border-accent/70'
              )}
            >
              {dropPos === 'before' && <span aria-hidden="true" className="pointer-events-none absolute inset-y-1 left-0 z-20 w-[2px] rounded-full bg-accent" />}
              {dropPos === 'after' && <span aria-hidden="true" className="pointer-events-none absolute inset-y-1 right-0 z-20 w-[2px] rounded-full bg-accent" />}

              <div className="upm-checkerboard-sm relative aspect-square overflow-hidden">
                {frame.previewUrl && (
                  <img src={frame.previewUrl} alt={`第 ${frame.index + 1} 帧`} draggable={false} className="h-full w-full object-contain" />
                )}

                <span className="pointer-events-none absolute left-1 top-1 flex items-center gap-0.5 rounded bg-slate-950/65 px-1 py-0.5 text-[9.5px] font-medium text-white">
                  <GripVertical className="h-2.5 w-2.5" />
                  #{frame.index + 1}
                </span>

                <div className="absolute right-1 top-1 flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={p.busy}
                    onClick={(e) => {
                      e.stopPropagation();
                      p.onToggleExclude(frame.index);
                    }}
                    title={excluded ? '恢复此帧' : '排除此帧'}
                    aria-label={excluded ? `恢复第 ${frame.index + 1} 帧` : `排除第 ${frame.index + 1} 帧`}
                    className={cn(
                      'flex h-5 w-5 items-center justify-center rounded bg-slate-950/75 text-white transition hover:bg-accent hover:text-accent-contrast',
                      excluded && 'bg-danger/85 hover:bg-emerald-600'
                    )}
                  >
                    {excluded ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    disabled={p.busy}
                    onClick={(e) => {
                      e.stopPropagation();
                      p.onExportSingleFrame(frame);
                    }}
                    title={`保存第 ${frame.index + 1} 帧为 PNG`}
                    aria-label={`保存第 ${frame.index + 1} 帧`}
                    className="flex h-5 w-5 items-center justify-center rounded bg-slate-950/75 text-white transition hover:bg-accent hover:text-accent-contrast"
                  >
                    <Save className="h-3 w-3" />
                  </button>
                </div>

                {droppedByStride && (
                  <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-amber-500/90 px-1 py-[1px] text-[9px] font-semibold text-slate-950">
                    抽帧跳过
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between px-1.5 py-1 font-mono text-3xs text-ink-muted tabular-nums">
                <span>{excluded ? '已排除' : `帧 ${orderPos + 1}`}</span>
                <span>{frame.delayMs}ms</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
