import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, FolderPlus, GripVertical, Loader2, Save } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { EmptyDropState } from '../../../shared/ui';
import { cn, extractErrorMessage, formatBytes, useDragReorder } from '../../../shared/utils';
import { composeCollagePng, computeCollageLayout } from '../services/collageSliceService';
import type { CollageConfig, CollageMode } from '../types';
import { CollagePreviewStage } from './CollagePreviewStage';

export interface CollageTabProps {
  assets: ImageAsset[];
  inspectorCollapsed?: boolean;
  initialMode?: CollageMode;
  onRememberMode?: (mode: CollageMode) => void;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onOpenOnlineSearch?: () => void;
  onLoadDemoSample?: () => void;
  onImportGeneratedBytes: (bytes: Uint8Array, name: string, mime: string) => Promise<ImageAsset | null>;
  onSaveBytes: (bytes: Uint8Array, name: string, ext: string, opts?: { successToast?: string }) => Promise<boolean>;
  onCopyBytes: (bytes: Uint8Array, mime: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const MODE_OPTS: ReadonlyArray<{ id: CollageMode; label: string }> = [
  { id: 'vertical', label: '竖向长图' },
  { id: 'horizontal', label: '横向拼图' },
  { id: 'grid', label: '宫格' },
];

const BG_SWATCHES: ReadonlyArray<{ id: string; label: string; cls: string }> = [
  { id: 'transparent', label: '透明底色', cls: 'upm-checker-dot border-line-strong' },
  { id: '#ffffff', label: '纯白底色', cls: 'bg-white border-line-strong' },
  { id: '#f1f5f9', label: '浅灰底色', cls: 'bg-slate-100 border-line-strong' },
  { id: '#0f172a', label: '纯黑底色', cls: 'bg-slate-900 border-line-strong' },
];

type CollageExportAction = 'enqueue' | 'copy' | 'save';

interface CachedCollageOutput {
  signature: string;
  bytes: Uint8Array;
  blobUrl: string;
  width: number;
  height: number;
}

const CollageOrderList: React.FC<{
  orderedAssets: readonly ImageAsset[];
  selectedIds: readonly string[];
  orderIds: string[];
  onReorderIds: (next: string[]) => void;
  onToggleSelect: (id: string) => void;
}> = ({ orderedAssets, selectedIds, orderIds, onReorderIds, onToggleSelect }) => {
  const dnd = useDragReorder({
    ids: orderIds,
    onReorder: onReorderIds,
    mimeType: 'application/x-upm-collage-order',
  });
  const pickedCount = orderedAssets.filter((a) => selectedIds.includes(a.id)).length;

  return (
    <div className="space-y-1.5 rounded-xl border border-line bg-surface/75 p-2.5">
      <div className="flex items-center justify-between gap-1">
        <span className="text-2xs font-semibold text-ink">
          拼图顺序 ({pickedCount}/{orderedAssets.length})
        </span>
        <span className="text-3xs text-ink-subtle">拖拽 / Alt+↑↓</span>
      </div>
      <div {...dnd.containerHandlers} className="nm-scroll-stable max-h-[200px] space-y-1 overflow-y-auto py-0.5">
        {orderedAssets.map((a, idx) => {
          const checked = selectedIds.includes(a.id);
          const dropPos = dnd.getDropIndicator(a.id);
          return (
            <div
              key={a.id}
              tabIndex={0}
              data-testid={`collage-order-item-${a.id}`}
              {...dnd.getDragHandlers(a.id)}
              className={cn(
                'relative flex items-center gap-1.5 rounded-lg border border-line/70 bg-canvas/85 px-1.5 py-1 text-2xs transition focus:outline-none focus-visible:ring-1 focus-visible:ring-accent',
                dnd.draggingId === a.id && 'opacity-45',
                !checked && 'opacity-55'
              )}
            >
              {dropPos === 'before' && <span aria-hidden="true" className="pointer-events-none absolute inset-x-1 -top-[3px] z-10 h-[2px] rounded-full bg-accent" />}
              {dropPos === 'after' && <span aria-hidden="true" className="pointer-events-none absolute inset-x-1 -bottom-[3px] z-10 h-[2px] rounded-full bg-accent" />}
              <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-ink-subtle active:cursor-grabbing" />
              <input
                type="checkbox"
                aria-label={`选择 ${a.name}`}
                checked={checked}
                onChange={() => onToggleSelect(a.id)}
                className="h-3.5 w-3.5 shrink-0 accent-accent"
              />
              <div className="upm-checkerboard-sm h-7 w-7 shrink-0 overflow-hidden rounded border border-line/70">
                {a.originalUrl && <img src={a.thumbUrl || a.originalUrl} alt="" decoding="async" loading="lazy" className="h-full w-full object-cover" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-ink">{a.name}</div>
                <div className="font-mono text-3xs text-ink-subtle">#{idx + 1}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const CollageTab: React.FC<CollageTabProps> = (p) => {
  const [orderIds, setOrderIds] = useState<string[]>(() => p.assets.map((a) => a.id));
  const [selectedIds, setSelectedIds] = useState<string[]>(() => p.assets.map((a) => a.id));
  const [cfg, setCfg] = useState<CollageConfig>({
    mode: p.initialMode ?? 'vertical',
    columns: 2,
    gap: 12,
    padding: 16,
    borderRadius: 10,
    backgroundColor: '#ffffff',
    targetEdge: 1080,
  });
  const modeTouchedRef = useRef(false);
  useEffect(() => {
    if (!modeTouchedRef.current && p.initialMode) setCfg((c) => ({ ...c, mode: p.initialMode! }));
  }, [p.initialMode]);
  const [busyAction, setBusyAction] = useState<CollageExportAction | null>(null);
  const [enqueuedSignature, setEnqueuedSignature] = useState<string | null>(null);
  const importingRef = useRef(false);
  const cacheRef = useRef<CachedCollageOutput | null>(null);

  useEffect(() => {
    return () => {
      if (cacheRef.current?.blobUrl.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(cacheRef.current.blobUrl);
      }
      cacheRef.current = null;
    };
  }, []);

  useEffect(() => {
    const valid = new Set(p.assets.map((a) => a.id));
    setOrderIds((prev) => {
      const kept = prev.filter((id) => valid.has(id));
      const added = p.assets.map((a) => a.id).filter((id) => !kept.includes(id));
      return [...kept, ...added];
    });
    setSelectedIds((prev) => {
      const kept = prev.filter((id) => valid.has(id));
      return kept.length > 0 ? kept : p.assets.map((a) => a.id);
    });
  }, [p.assets]);

  const orderedAssets = useMemo(
    () =>
      orderIds
        .map((id) => p.assets.find((a) => a.id === id))
        .filter((a): a is ImageAsset => Boolean(a)),
    [orderIds, p.assets]
  );
  const pickedAssets = useMemo(
    () => orderedAssets.filter((a) => selectedIds.includes(a.id)),
    [orderedAssets, selectedIds]
  );
  const layout = useMemo(
    () =>
      computeCollageLayout(
        pickedAssets.map((a) => ({ width: a.width || 100, height: a.height || 100 })),
        cfg
      ),
    [pickedAssets, cfg]
  );
  const renderSignature = useMemo(
    () => `${pickedAssets.map((a) => a.id).join(',')}|${JSON.stringify(cfg)}`,
    [pickedAssets, cfg]
  );
  const isAlreadyEnqueued = enqueuedSignature !== null && enqueuedSignature === renderSignature;

  const ensureRendered = async () => {
    if (cacheRef.current && cacheRef.current.signature === renderSignature) {
      return cacheRef.current;
    }
    const rendered = await composeCollagePng(pickedAssets, cfg);
    if (cacheRef.current?.blobUrl.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(cacheRef.current.blobUrl);
    }
    const next: CachedCollageOutput = { signature: renderSignature, ...rendered };
    cacheRef.current = next;
    return next;
  };

  const handleExport = async (action: CollageExportAction) => {
    if (pickedAssets.length < 2 || busyAction) return;
    if (action === 'enqueue' && (importingRef.current || isAlreadyEnqueued)) return;
    if (action === 'enqueue') importingRef.current = true;
    setBusyAction(action);
    try {
      const res = await ensureRendered();
      if (action === 'enqueue') {
        const added = await p.onImportGeneratedBytes(res.bytes, `collage_${res.width}x${res.height}_${Date.now()}.png`, 'image/png');
        if (added) {
          setEnqueuedSignature(renderSignature);
          p.onPushToast(`拼图已入队：${res.width}×${res.height}（${formatBytes(res.bytes.byteLength)}）`, 'success');
        }
      } else if (action === 'copy') {
        await p.onCopyBytes(res.bytes, 'image/png');
      } else {
        await p.onSaveBytes(res.bytes, `collage_${res.width}x${res.height}.png`, 'png');
      }
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, '拼图合成失败'), 'error');
    } finally {
      setBusyAction(null);
      if (action === 'enqueue') importingRef.current = false;
    }
  };

  if (p.assets.length === 0) {
    return (
      <EmptyDropState
        onImportFiles={p.onImportFiles}
        onPasteClipboard={p.onPasteClipboard}
        onOpenOnlineSearch={p.onOpenOnlineSearch}
        onLoadDemoSample={p.onLoadDemoSample}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <CollagePreviewStage pickedAssets={pickedAssets} layout={layout} cfg={cfg} />

      {!p.inspectorCollapsed && (
        <aside className="flex w-[236px] min-[960px]:w-[260px] shrink-0 flex-col overflow-hidden border-l border-line/80 bg-sidebar/45">
          <div className="nm-scroll-stable min-h-0 flex-1 space-y-3 overflow-y-auto p-2.5">
            <div className="space-y-1.5 rounded-xl border border-line bg-surface/75 p-2.5">
              <div className="text-2xs font-semibold text-ink">拼接布局</div>
              <div className="grid grid-cols-3 gap-1">
                {MODE_OPTS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      modeTouchedRef.current = true;
                      setCfg((c) => ({ ...c, mode: m.id }));
                      p.onRememberMode?.(m.id);
                    }}
                    className={cn(
                      'whitespace-nowrap rounded-md border px-1 py-1.5 text-3xs font-medium transition',
                      cfg.mode === m.id
                        ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                        : 'border-line bg-canvas text-ink-muted hover:text-ink'
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              {cfg.mode === 'grid' && (
                <label className="block space-y-1 pt-1 text-3xs text-ink-muted">
                  <div className="flex justify-between"><span>宫格列数</span><span className="font-mono">{cfg.columns} 列</span></div>
                  <input type="range" min={2} max={6} value={cfg.columns} onChange={(e) => setCfg((c) => ({ ...c, columns: Number(e.target.value) }))} className="h-1.5 w-full accent-accent" />
                </label>
              )}
              <div className="grid grid-cols-2 gap-2 pt-1 text-3xs text-ink-muted">
                <label className="space-y-1">
                  <div className="flex justify-between"><span>间距</span><span className="font-mono">{cfg.gap}px</span></div>
                  <input type="range" min={0} max={60} value={cfg.gap} onChange={(e) => setCfg((c) => ({ ...c, gap: Number(e.target.value) }))} className="h-1.5 w-full accent-accent" />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between"><span>外边距</span><span className="font-mono">{cfg.padding}px</span></div>
                  <input type="range" min={0} max={80} value={cfg.padding} onChange={(e) => setCfg((c) => ({ ...c, padding: Number(e.target.value) }))} className="h-1.5 w-full accent-accent" />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between"><span>圆角</span><span className="font-mono">{cfg.borderRadius}px</span></div>
                  <input type="range" min={0} max={40} value={cfg.borderRadius} onChange={(e) => setCfg((c) => ({ ...c, borderRadius: Number(e.target.value) }))} className="h-1.5 w-full accent-accent" />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between"><span>基准边长</span><span className="font-mono">{cfg.targetEdge}</span></div>
                  <input type="range" min={400} max={2400} step={40} value={cfg.targetEdge} onChange={(e) => setCfg((c) => ({ ...c, targetEdge: Number(e.target.value) }))} className="h-1.5 w-full accent-accent" />
                </label>
              </div>
              <div className="flex items-center justify-between pt-1 text-3xs text-ink-muted">
                <span>底色</span>
                <div className="flex items-center gap-1.5">
                  {BG_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      title={sw.label}
                      aria-label={sw.label}
                      onClick={() => setCfg((c) => ({ ...c, backgroundColor: sw.id }))}
                      className={cn(
                        'h-4 w-4 rounded-full border transition',
                        sw.cls,
                        cfg.backgroundColor.toLowerCase() === sw.id && 'scale-110 ring-2 ring-accent'
                      )}
                    />
                  ))}
                  <input
                    type="color"
                    aria-label="自定义拼图背景色"
                    value={cfg.backgroundColor === 'transparent' ? '#ffffff' : cfg.backgroundColor}
                    onChange={(e) => setCfg((c) => ({ ...c, backgroundColor: e.target.value }))}
                    className="h-5 w-6 cursor-pointer rounded border border-line"
                  />
                </div>
              </div>
            </div>

            <CollageOrderList
              orderedAssets={orderedAssets}
              selectedIds={selectedIds}
              orderIds={orderIds}
              onReorderIds={setOrderIds}
              onToggleSelect={(id) =>
                setSelectedIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
              }
            />
          </div>

          <div className="shrink-0 space-y-1.5 border-t border-line/80 bg-sidebar/95 p-3">
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                disabled={pickedAssets.length < 2 || busyAction !== null || isAlreadyEnqueued}
                onClick={() => void handleExport('enqueue')}
                className={cn(
                  'upm-btn-secondary whitespace-nowrap px-1.5 py-1.5 text-3xs',
                  isAlreadyEnqueued && 'border-success/40 bg-success/10 text-success'
                )}
              >
                {busyAction === 'enqueue' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : !isAlreadyEnqueued ? (
                  <FolderPlus className="h-3 w-3" />
                ) : null}
                {isAlreadyEnqueued ? '✓ 已入队' : '入队'}
              </button>
              <button type="button" disabled={pickedAssets.length < 2 || busyAction !== null} onClick={() => void handleExport('copy')} className="upm-btn-secondary whitespace-nowrap px-1.5 py-1.5 text-3xs">
                {busyAction === 'copy' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Copy className="h-3 w-3" />}
                复制
              </button>
              <button type="button" disabled={pickedAssets.length < 2 || busyAction !== null} onClick={() => void handleExport('save')} className="upm-btn-primary whitespace-nowrap px-1.5 py-1.5 text-3xs">
                {busyAction === 'save' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                另存
              </button>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
};
