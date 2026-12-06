import React, { useEffect, useRef, useState } from 'react';
import type { ImageAsset } from '../../../business';
import { cn } from '../../../shared/utils';
import type { CollageConfig, CollageLayoutResult } from '../types';

export interface CollagePreviewStageProps {
  pickedAssets: readonly ImageAsset[];
  layout: CollageLayoutResult;
  cfg: CollageConfig;
}

export const CollagePreviewStage: React.FC<CollagePreviewStageProps> = ({
  pickedAssets,
  layout,
  cfg,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 560, h: 420 });

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const sync = () => {
      const w = Math.max(160, el.clientWidth - 36);
      const h = Math.max(160, el.clientHeight - 52);
      setBox((prev) => (Math.abs(prev.w - w) >= 2 || Math.abs(prev.h - h) >= 2 ? { w, h } : prev));
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(sync);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const totalW = Math.max(1, layout.totalWidth);
  const totalH = Math.max(1, layout.totalHeight);
  const scale = Math.min(box.w / totalW, box.h / totalH, 1);
  const viewW = Math.max(40, Math.round(totalW * scale));
  const viewH = Math.max(40, Math.round(totalH * scale));
  const scaledRadius = Math.max(0, cfg.borderRadius * scale);

  return (
    <div
      ref={hostRef}
      data-testid="collage-live-stage"
      className="upm-checkerboard relative flex min-w-0 flex-1 flex-col items-center justify-center overflow-hidden p-4"
    >
      <div className="mb-2.5 flex items-center gap-2 rounded-full border border-line/85 bg-surface/95 px-3 py-1 font-mono text-2xs text-ink shadow-soft tabular-nums">
        <span className="font-semibold text-accent-ink">
          预计输出 {layout.totalWidth}×{layout.totalHeight}
        </span>
        <span className="text-ink-subtle">·</span>
        <span className="text-ink-muted">{pickedAssets.length} 张</span>
        {pickedAssets.length < 2 && (
          <span className="text-warning">（至少勾选 2 张可导出）</span>
        )}
      </div>

      {pickedAssets.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface/85 px-5 py-4 text-center text-xs text-ink-muted shadow-soft">
          请在右侧勾选至少 2 张图片参与拼图
        </div>
      ) : (
        <div
          style={{
            width: viewW,
            height: viewH,
            backgroundColor: cfg.backgroundColor === 'transparent' ? 'transparent' : cfg.backgroundColor,
          }}
          className={cn(
            'relative shrink-0 overflow-hidden rounded-lg border border-line/80 shadow-soft transition-[background-color] duration-150',
            cfg.backgroundColor === 'transparent' && 'upm-checkerboard-sm'
          )}
        >
          {layout.placements.map((place) => {
            const asset = pickedAssets[place.index];
            if (!asset) return null;
            return (
              <div
                key={`${asset.id}-${place.index}`}
                style={{
                  left: `${(place.x / totalW) * 100}%`,
                  top: `${(place.y / totalH) * 100}%`,
                  width: `${(place.width / totalW) * 100}%`,
                  height: `${(place.height / totalH) * 100}%`,
                  borderRadius: scaledRadius,
                }}
                className="absolute overflow-hidden bg-surface-muted/40"
              >
                {asset.originalUrl && (
                  <img
                    src={asset.originalUrl}
                    alt={asset.name}
                    draggable={false}
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
