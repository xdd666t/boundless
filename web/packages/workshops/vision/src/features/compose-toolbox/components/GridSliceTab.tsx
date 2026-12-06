import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Copy, FolderPlus, Grid3x3, Loader2, Save } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { EmptyDropState } from '../../../shared/ui';
import { cn, extractErrorMessage } from '../../../shared/utils';
import {
  computeGridSliceRects,
  computeSquareCropBounds,
  computeSquareGridSliceRects,
  sliceAllCellsPng,
  sliceAssetToZip,
  sliceSingleCellPng,
} from '../services/collageSliceService';
import type { SliceRect } from '../types';

export interface GridSliceTabProps {
  activeAsset: ImageAsset | null;
  inspectorCollapsed?: boolean;
  initialSquareCell?: boolean;
  onRememberSquareCell?: (square: boolean) => void;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onOpenOnlineSearch?: () => void;
  onLoadDemoSample?: () => void;
  onImportGeneratedBytes: (bytes: Uint8Array, name: string, mime: string) => Promise<ImageAsset | null>;
  onSaveBytes: (bytes: Uint8Array, name: string, ext: string, opts?: { successToast?: string }) => Promise<boolean>;
  onCopyBytes: (bytes: Uint8Array, mime: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const SLICE_PRESETS: ReadonlyArray<{ label: string; rows: number; cols: number }> = [
  { label: '九宫格 3×3', rows: 3, cols: 3 },
  { label: '四宫格 2×2', rows: 2, cols: 2 },
  { label: '三连横图 1×3', rows: 1, cols: 3 },
  { label: '三连竖图 3×1', rows: 3, cols: 1 },
];

const GridSliceStage: React.FC<{
  asset: ImageAsset;
  rows: number;
  cols: number;
  squareCell: boolean;
  rects: readonly SliceRect[];
  cellBusyIdx: number | null;
  onSaveCell: (rect: SliceRect, idx: number) => void;
  onCopyCell: (rect: SliceRect, idx: number) => void;
}> = ({ asset, rows, cols, squareCell, rects, cellBusyIdx, onSaveCell, onCopyCell }) => {
  const imgW = Math.max(1, asset.width || 100);
  const imgH = Math.max(1, asset.height || 100);
  const bounds = squareCell
    ? computeSquareCropBounds(imgW, imgH, rows, cols)
    : { x: 0, y: 0, width: imgW, height: imgH, cellSize: 0 };

  const leftPct = (bounds.x / imgW) * 100;
  const topPct = (bounds.y / imgH) * 100;
  const widthPct = (bounds.width / imgW) * 100;
  const heightPct = (bounds.height / imgH) * 100;
  const rightPct = Math.max(0, 100 - leftPct - widthPct);
  const bottomPct = Math.max(0, 100 - topPct - heightPct);

  return (
    <div className="upm-checkerboard flex min-w-0 flex-1 items-center justify-center overflow-hidden p-5">
      <div className="relative inline-flex max-h-full max-w-full overflow-hidden rounded-lg shadow-soft">
        <img
          src={asset.originalUrl}
          alt={asset.name}
          className="block max-h-[calc(100vh-160px)] max-w-full object-contain"
        />

        {squareCell && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {topPct > 0.1 && <div style={{ height: `${topPct}%` }} className="absolute inset-x-0 top-0 bg-slate-950/60" />}
            {bottomPct > 0.1 && <div style={{ height: `${bottomPct}%` }} className="absolute inset-x-0 bottom-0 bg-slate-950/60" />}
            {leftPct > 0.1 && <div style={{ top: `${topPct}%`, height: `${heightPct}%`, width: `${leftPct}%` }} className="absolute left-0 bg-slate-950/60" />}
            {rightPct > 0.1 && <div style={{ top: `${topPct}%`, height: `${heightPct}%`, width: `${rightPct}%` }} className="absolute right-0 bg-slate-950/60" />}
          </div>
        )}

        <div
          style={{
            left: `${leftPct}%`,
            top: `${topPct}%`,
            width: `${widthPct}%`,
            height: `${heightPct}%`,
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
          }}
          className={cn(
            'absolute grid',
            squareCell && 'ring-1 ring-white/90'
          )}
        >
          {rects.map((rect, idx) => (
            <div
              key={`${rect.row}-${rect.col}`}
              className="group relative flex flex-col items-center justify-center border border-dashed border-white/85 bg-accent/5 transition-colors hover:bg-slate-950/25"
            >
              <span className="rounded-full bg-slate-950/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white shadow-soft backdrop-blur-[1px] tabular-nums">
                {idx + 1}
              </span>
              <div className="mt-1 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                <button
                  type="button"
                  disabled={cellBusyIdx !== null}
                  onClick={() => onSaveCell(rect, idx)}
                  title={`保存第 ${idx + 1} 块`}
                  aria-label={`保存第 ${idx + 1} 块`}
                  className="inline-flex items-center gap-0.5 rounded bg-slate-950/85 px-1.5 py-0.5 text-[10px] font-medium text-white transition hover:bg-accent hover:text-accent-contrast"
                >
                  {cellBusyIdx === idx ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <Save className="h-2.5 w-2.5" />}
                  存单张
                </button>
                <button
                  type="button"
                  disabled={cellBusyIdx !== null}
                  onClick={() => onCopyCell(rect, idx)}
                  title={`复制第 ${idx + 1} 块`}
                  aria-label={`复制第 ${idx + 1} 块`}
                  className="inline-flex items-center gap-0.5 rounded bg-slate-950/85 px-1.5 py-0.5 text-[10px] font-medium text-white transition hover:bg-accent hover:text-accent-contrast"
                >
                  <Copy className="h-2.5 w-2.5" />
                  复制
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const GridSliceTab: React.FC<GridSliceTabProps> = (p) => {
  const { activeAsset, inspectorCollapsed = false } = p;
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  const [squareCell, setSquareCell] = useState(Boolean(p.initialSquareCell));
  const squareTouchedRef = useRef(false);
  const [busyMode, setBusyMode] = useState<'zip' | 'enqueue' | null>(null);
  const [cellBusyIdx, setCellBusyIdx] = useState<number | null>(null);
  const enqueueLockRef = useRef(false);

  useEffect(() => {
    if (!squareTouchedRef.current && typeof p.initialSquareCell === 'boolean') {
      setSquareCell(p.initialSquareCell);
    }
  }, [p.initialSquareCell]);

  const totalCells = rows * cols;
  const invalidSliceCount = totalCells <= 1;
  const canEnqueueSlices = totalCells > 1 && totalCells <= 9;

  const rects = useMemo(() => {
    if (!activeAsset) return [];
    const w = activeAsset.width || 100;
    const h = activeAsset.height || 100;
    return squareCell
      ? computeSquareGridSliceRects(w, h, rows, cols)
      : computeGridSliceRects(w, h, rows, cols);
  }, [activeAsset, rows, cols, squareCell]);

  const handleExportZip = async () => {
    if (!activeAsset || invalidSliceCount || busyMode) return;
    setBusyMode('zip');
    try {
      const pkg = await sliceAssetToZip(activeAsset, rows, cols, squareCell);
      await p.onSaveBytes(pkg.zipBytes, pkg.fileName, 'zip', {
        successToast: `已切分 ${pkg.count} 张并打包导出 ZIP`,
      });
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, '网格切图失败'), 'error');
    } finally {
      setBusyMode(null);
    }
  };

  const handleEnqueueSlices = async () => {
    if (!activeAsset || !canEnqueueSlices || busyMode || enqueueLockRef.current) return;
    enqueueLockRef.current = true;
    setBusyMode('enqueue');
    try {
      const slices = await sliceAllCellsPng(activeAsset, { rows, cols, squareCell });
      let added = 0;
      for (const item of slices) {
        const res = await p.onImportGeneratedBytes(item.bytes, item.fileName, 'image/png');
        if (res) added += 1;
      }
      p.onPushToast(`已将 ${added} 张切片加入处理队列`, 'success');
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, '切片入队失败'), 'error');
    } finally {
      setBusyMode(null);
      enqueueLockRef.current = false;
    }
  };

  const handleCellAction = async (rect: SliceRect, idx: number, action: 'save' | 'copy') => {
    if (!activeAsset || cellBusyIdx !== null) return;
    setCellBusyIdx(idx);
    try {
      const single = await sliceSingleCellPng(activeAsset, rect, idx);
      if (action === 'save') await p.onSaveBytes(single.bytes, single.fileName, 'png');
      else await p.onCopyBytes(single.bytes, 'image/png');
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, '单格切片提取失败'), 'error');
    } finally {
      setCellBusyIdx(null);
    }
  };

  if (!activeAsset) {
    return (
      <EmptyDropState
        onImportFiles={p.onImportFiles}
        onPasteClipboard={p.onPasteClipboard}
        onOpenOnlineSearch={p.onOpenOnlineSearch}
        onLoadDemoSample={p.onLoadDemoSample}
      />
    );
  }

  const firstRect = rects[0];

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <GridSliceStage
        asset={activeAsset}
        rows={rows}
        cols={cols}
        squareCell={squareCell}
        rects={rects}
        cellBusyIdx={cellBusyIdx}
        onSaveCell={(rect, idx) => void handleCellAction(rect, idx, 'save')}
        onCopyCell={(rect, idx) => void handleCellAction(rect, idx, 'copy')}
      />

      {!inspectorCollapsed && (
        <aside className="flex w-[236px] min-[960px]:w-[260px] shrink-0 flex-col overflow-hidden border-l border-line/80 bg-sidebar/45">
          <div className="nm-scroll-stable min-h-0 flex-1 space-y-3 overflow-y-auto p-2.5">
            <div className="space-y-1.5 rounded-xl border border-line bg-surface/75 p-2.5">
              <div className="flex items-center gap-1.5 text-2xs font-semibold text-ink">
                <Grid3x3 className="h-3.5 w-3.5 text-accent-ink" />
                常用切图模板
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {SLICE_PRESETS.map((pr) => (
                  <button
                    key={pr.label}
                    type="button"
                    onClick={() => { setRows(pr.rows); setCols(pr.cols); }}
                    className={cn(
                      'rounded-lg border py-1.5 text-2xs font-medium transition',
                      rows === pr.rows && cols === pr.cols
                        ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                        : 'border-line bg-canvas text-ink-muted hover:text-ink'
                    )}
                  >
                    {pr.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-line bg-surface/75 p-2.5">
              <div className="text-2xs font-semibold text-ink">自定义 M×N 网格 (1–6)</div>
              <label className="block space-y-1 text-3xs text-ink-muted">
                <div className="flex justify-between"><span>行数 M</span><span className="font-mono font-semibold text-accent-ink">{rows}</span></div>
                <input type="range" min={1} max={6} value={rows} onChange={(e) => setRows(Number(e.target.value))} className="h-1.5 w-full accent-accent" />
              </label>
              <label className="block space-y-1 text-3xs text-ink-muted">
                <div className="flex justify-between"><span>列数 N</span><span className="font-mono font-semibold text-accent-ink">{cols}</span></div>
                <input type="range" min={1} max={6} value={cols} onChange={(e) => setCols(Number(e.target.value))} className="h-1.5 w-full accent-accent" />
              </label>

              <label className="flex cursor-pointer items-start justify-between gap-2 rounded-lg border border-line/80 bg-canvas/80 px-2.5 py-2 text-2xs">
                <div>
                  <div className="font-semibold text-ink">单格等比正方形 (1:1)</div>
                  <div className="mt-0.5 text-3xs text-ink-subtle">微信朋友圈 / 小红书九宫格居中裁切</div>
                </div>
                <input
                  type="checkbox"
                  checked={squareCell}
                  onChange={(e) => {
                    squareTouchedRef.current = true;
                    setSquareCell(e.target.checked);
                    p.onRememberSquareCell?.(e.target.checked);
                  }}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
                />
              </label>

              {firstRect && (
                <div className="rounded-lg bg-surface-muted/70 px-2.5 py-1.5 font-mono text-3xs text-ink-muted tabular-nums">
                  单块 {firstRect.width} × {firstRect.height} px · 共 {totalCells} 张
                </div>
              )}
              {invalidSliceCount && (
                <div data-testid="slice-min-warning" className="rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-3xs font-medium text-warning">
                  请至少切分为 2 块（调整行数或列数）
                </div>
              )}
            </div>
          </div>

          <div className="shrink-0 space-y-1.5 border-t border-line/80 bg-sidebar/95 p-3">
            <button type="button" disabled={invalidSliceCount || busyMode !== null} onClick={() => void handleExportZip()} className="upm-btn-primary w-full py-1.5 text-xs">
              {busyMode === 'zip' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
              {busyMode === 'zip' ? '正在打包切片 ZIP...' : `一键切片打包 ZIP (${totalCells} 张)`}
            </button>
            {canEnqueueSlices && (
              <button type="button" disabled={busyMode !== null} onClick={() => void handleEnqueueSlices()} className="upm-btn-secondary w-full py-1.5 text-2xs">
                {busyMode === 'enqueue' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderPlus className="h-3.5 w-3.5" />}
                {busyMode === 'enqueue' ? '切片入队中...' : `切片入队 (${totalCells} 张)`}
              </button>
            )}
          </div>
        </aside>
      )}
    </div>
  );
};
