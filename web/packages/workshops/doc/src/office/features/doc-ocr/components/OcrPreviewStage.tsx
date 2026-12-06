import React from "react";
import { ChevronLeft, ChevronRight, ScanText } from "lucide-react";
import type { OcrPageResult } from "../contracts";

export const OcrPreviewStage: React.FC<{
  pages: readonly OcrPageResult[];
  activeIndex: number;
  selectedBlockIdx: number | null;
  onChangeIndex: (next: number) => void;
  onSelectBlock: (idx: number | null) => void;
}> = ({ pages, activeIndex, selectedBlockIdx, onChangeIndex, onSelectBlock }) => {
  const current = pages[activeIndex];
  if (!current) {
    return (
      <div className="flex min-h-[340px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-sidebar/40 p-6 text-center text-xs text-ink-muted">
        <ScanText className="h-6 w-6 text-ink-subtle" />
        <span>识别完成后将在此展示高清原图与文字检测坐标框</span>
        <span className="text-2xs text-ink-subtle">点击任意蓝色检测框可在右侧快速定位文本</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-line bg-sidebar/50 px-3.5 py-2 text-2xs">
        <span className="truncate font-semibold text-ink" title={current.label}>
          {current.label}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="rounded bg-accent-soft px-1.5 py-0.5 font-mono text-3xs font-semibold text-accent-ink">
            {current.blocks.length} 行 · {current.elapsedMs}ms
          </span>
          {pages.length > 1 && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={activeIndex <= 0}
                onClick={() => onChangeIndex(Math.max(0, activeIndex - 1))}
                className="om-icon-btn h-6 w-6 disabled:opacity-35"
                aria-label="上一页"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono text-2xs tabular-nums text-ink-muted">
                {activeIndex + 1}/{pages.length}
              </span>
              <button
                type="button"
                disabled={activeIndex >= pages.length - 1}
                onClick={() => onChangeIndex(Math.min(pages.length - 1, activeIndex + 1))}
                className="om-icon-btn h-6 w-6 disabled:opacity-35"
                aria-label="下一页"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex min-h-[340px] max-h-[520px] items-center justify-center overflow-auto bg-canvas/70 p-3">
        <div className="relative inline-block max-w-full">
          <img
            src={current.previewUrl}
            alt={current.label}
            className="max-h-[480px] w-auto rounded-lg object-contain shadow-soft"
          />
          {current.blocks.length > 0 && (
            <svg
              viewBox={`0 0 ${current.width} ${current.height}`}
              className="absolute inset-0 h-full w-full"
            >
              {current.blocks.map((block, idx) => {
                if (!block.box) return null;
                const active = selectedBlockIdx === idx;
                return (
                  <polygon
                    key={idx}
                    points={block.box.map(([x, y]) => `${x},${y}`).join(" ")}
                    fill={active ? "rgba(37, 99, 235, 0.28)" : "rgba(37, 99, 235, 0.11)"}
                    stroke={active ? "#1d4ed8" : "#2563eb"}
                    strokeWidth={Math.max(1.5, current.width / 420)}
                    className="cursor-pointer transition-colors"
                    onClick={() => onSelectBlock(active ? null : idx)}
                  >
                    <title>{`${block.text} (置信度 ${Math.round(block.score * 100)}%)`}</title>
                  </polygon>
                );
              })}
            </svg>
          )}
        </div>
      </div>
    </div>
  );
};
