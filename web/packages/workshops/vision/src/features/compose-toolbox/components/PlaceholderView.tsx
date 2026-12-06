import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, FolderPlus, Loader2, Save } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { cn, extractErrorMessage, formatBytes } from '../../../shared/utils';
import {
  generatePlaceholderPng,
  PLACEHOLDER_MAX_DIM,
  PLACEHOLDER_MIN_DIM,
  renderPlaceholderToCanvas,
  validatePlaceholderDimension,
} from '../services/diffPlaceholderService';
import type { PlaceholderConfig, PlaceholderPattern } from '../types';

export interface PlaceholderViewProps {
  inspectorCollapsed?: boolean;
  onImportGeneratedBytes: (bytes: Uint8Array, name: string, mime: string) => Promise<ImageAsset | null>;
  onSaveBytes: (bytes: Uint8Array, name: string, ext: string, opts?: { successToast?: string }) => Promise<boolean>;
  onCopyBytes: (bytes: Uint8Array, mime: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const PLACEHOLDER_PRESETS: ReadonlyArray<{ label: string; w: number; h: number }> = [
  { label: '1920×1080', w: 1920, h: 1080 },
  { label: '1280×720', w: 1280, h: 720 },
  { label: '800×600', w: 800, h: 600 },
  { label: '512×512', w: 512, h: 512 },
];

const PATTERNS: ReadonlyArray<{ id: PlaceholderPattern; label: string }> = [
  { id: 'solid', label: '纯色' },
  { id: 'gradient', label: '渐变' },
  { id: 'grid', label: '网格底纹' },
];

type ExportAction = 'enqueue' | 'copy' | 'save';

export const PlaceholderView: React.FC<PlaceholderViewProps> = (p) => {
  const [widthDraft, setWidthDraft] = useState('800');
  const [heightDraft, setHeightDraft] = useState('600');
  const [pattern, setPattern] = useState<PlaceholderPattern>('gradient');
  const [bgColor, setBgColor] = useState('#4f6bf6');
  const [bgColorEnd, setBgColorEnd] = useState('#06b6d4');
  const [textColor, setTextColor] = useState('#ffffff');
  const [label, setLabel] = useState('');
  const [busyAction, setBusyAction] = useState<ExportAction | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const importingRef = useRef(false);
  const [stageBox, setStageBox] = useState({ w: 520, h: 380 });

  const widthCheck = useMemo(() => validatePlaceholderDimension(widthDraft, '宽度'), [widthDraft]);
  const heightCheck = useMemo(() => validatePlaceholderDimension(heightDraft, '高度'), [heightDraft]);
  const isValid = widthCheck.valid && heightCheck.valid;

  const safeW = widthCheck.valid
    ? widthCheck.value
    : Math.max(PLACEHOLDER_MIN_DIM, Math.min(PLACEHOLDER_MAX_DIM, widthCheck.value || 800));
  const safeH = heightCheck.valid
    ? heightCheck.value
    : Math.max(PLACEHOLDER_MIN_DIM, Math.min(PLACEHOLDER_MAX_DIM, heightCheck.value || 600));

  const liveCfg: PlaceholderConfig = useMemo(
    () => ({ width: safeW, height: safeH, pattern, bgColor, bgColorEnd, textColor, label }),
    [safeW, safeH, pattern, bgColor, bgColorEnd, textColor, label]
  );

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const sync = () => {
      const w = Math.max(160, el.clientWidth - 40);
      const h = Math.max(160, el.clientHeight - 60);
      setStageBox((prev) => (Math.abs(prev.w - w) >= 2 || Math.abs(prev.h - h) >= 2 ? { w, h } : prev));
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(sync);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const previewScale = Math.min(stageBox.w / safeW, stageBox.h / safeH, 1);
  const previewW = Math.max(24, Math.round(safeW * previewScale));
  const previewH = Math.max(24, Math.round(safeH * previewScale));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = previewW;
    canvas.height = previewH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderPlaceholderToCanvas(ctx, liveCfg, previewW, previewH);
  }, [liveCfg, previewW, previewH]);

  const handleExport = async (action: ExportAction) => {
    if (!isValid || busyAction) return;
    if (action === 'enqueue' && importingRef.current) return;
    if (action === 'enqueue') importingRef.current = true;
    setBusyAction(action);
    try {
      const res = await generatePlaceholderPng(liveCfg);
      if (res.blobUrl.startsWith('blob:')) URL.revokeObjectURL(res.blobUrl);
      const fileName = `placeholder_${res.width}x${res.height}.png`;
      if (action === 'enqueue') {
        const added = await p.onImportGeneratedBytes(res.bytes, fileName, 'image/png');
        if (added) {
          p.onPushToast(`占位图已入队：${res.width}×${res.height}（${formatBytes(res.bytes.byteLength)}）`, 'success');
        }
      } else if (action === 'copy') {
        await p.onCopyBytes(res.bytes, 'image/png');
      } else {
        await p.onSaveBytes(res.bytes, fileName, 'png');
      }
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, '生成占位图失败'), 'error');
    } finally {
      setBusyAction(null);
      if (action === 'enqueue') importingRef.current = false;
    }
  };

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Live WYSIWYG Canvas */}
      <div
        ref={stageRef}
        data-testid="placeholder-live-stage"
        className="upm-checkerboard flex min-w-0 flex-1 flex-col items-center justify-center overflow-hidden p-4"
      >
        <div className="mb-2.5 rounded-full border border-line/85 bg-surface/90 px-3 py-1 font-mono text-2xs text-ink shadow-soft tabular-nums">
          实时预览 · 输出 {safeW} × {safeH} px
        </div>
        <canvas
          ref={canvasRef}
          aria-label="占位图实时预览"
          className="rounded-lg border border-line/80 shadow-soft"
          style={{ width: previewW, height: previewH }}
        />
      </div>

      {/* Right parameter sidebar */}
      {!p.inspectorCollapsed && (
      <aside className="flex w-[236px] min-[960px]:w-[264px] shrink-0 flex-col overflow-hidden border-l border-line/80 bg-sidebar/45">
        <div className="nm-scroll-stable min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <div className="space-y-2 rounded-xl border border-line bg-surface/80 p-2.5">
            <div className="text-2xs font-bold text-ink">尺寸预设 (px)</div>
            <div className="grid grid-cols-2 gap-1.5">
              {PLACEHOLDER_PRESETS.map((pr) => (
                <button
                  key={pr.label}
                  type="button"
                  onClick={() => {
                    setWidthDraft(String(pr.w));
                    setHeightDraft(String(pr.h));
                  }}
                  className={cn(
                    'rounded-md border py-1 font-mono text-3xs transition',
                    widthCheck.valid && heightCheck.valid && widthCheck.value === pr.w && heightCheck.value === pr.h
                      ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                      : 'border-line bg-canvas text-ink-muted hover:border-accent hover:text-accent-ink'
                  )}
                >
                  {pr.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-2xs">
              <label className="space-y-1">
                <span className="text-3xs text-ink-muted">宽度 (16–4096)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="占位图宽度"
                  value={widthDraft}
                  onChange={(e) => setWidthDraft(e.target.value)}
                  className={cn(
                    'w-full rounded-lg border bg-canvas px-2 py-1 text-right font-mono text-ink outline-none',
                    widthCheck.valid ? 'border-line focus:border-accent' : 'border-danger text-danger'
                  )}
                />
              </label>
              <label className="space-y-1">
                <span className="text-3xs text-ink-muted">高度 (16–4096)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="占位图高度"
                  value={heightDraft}
                  onChange={(e) => setHeightDraft(e.target.value)}
                  className={cn(
                    'w-full rounded-lg border bg-canvas px-2 py-1 text-right font-mono text-ink outline-none',
                    heightCheck.valid ? 'border-line focus:border-accent' : 'border-danger text-danger'
                  )}
                />
              </label>
            </div>

            {(!widthCheck.valid || !heightCheck.valid) && (
              <div data-testid="placeholder-dim-error" className="space-y-0.5 text-3xs font-medium text-danger">
                {widthCheck.error && <div>{widthCheck.error}</div>}
                {heightCheck.error && <div>{heightCheck.error}</div>}
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-surface/80 p-2.5">
            <div className="text-2xs font-bold text-ink">样式与配色</div>
            <div className="grid grid-cols-3 gap-1">
              {PATTERNS.map((pt) => (
                <button
                  key={pt.id}
                  type="button"
                  onClick={() => setPattern(pt.id)}
                  className={cn(
                    'rounded-md border py-1 text-3xs font-medium transition',
                    pattern === pt.id
                      ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                      : 'border-line bg-canvas text-ink-muted'
                  )}
                >
                  {pt.label}
                </button>
              ))}
            </div>
            <div className={cn('grid gap-1.5 text-3xs text-ink-muted', pattern === 'gradient' ? 'grid-cols-3' : 'grid-cols-2')}>
              <label className="flex items-center justify-between rounded-lg border border-line bg-canvas px-2 py-1">
                <span>主色</span>
                <input type="color" aria-label="占位图主色" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="h-5 w-6 cursor-pointer" />
              </label>
              {pattern === 'gradient' && (
                <label className="flex items-center justify-between rounded-lg border border-line bg-canvas px-2 py-1">
                  <span>副色</span>
                  <input type="color" aria-label="占位图副色" value={bgColorEnd} onChange={(e) => setBgColorEnd(e.target.value)} className="h-5 w-6 cursor-pointer" />
                </label>
              )}
              <label className="flex items-center justify-between rounded-lg border border-line bg-canvas px-2 py-1">
                <span>字色</span>
                <input type="color" aria-label="占位图字色" value={textColor} onChange={(e) => setTextColor(e.target.value)} className="h-5 w-6 cursor-pointer" />
              </label>
            </div>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={`居中文字（默认 ${safeW} × ${safeH}）`}
              className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-2xs text-ink outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="shrink-0 border-t border-line/80 bg-sidebar/95 p-3">
          <div className="grid grid-cols-3 gap-1">
            <button type="button" disabled={!isValid || busyAction !== null} onClick={() => void handleExport('enqueue')} className="upm-btn-secondary whitespace-nowrap px-1.5 py-1.5 text-3xs">
              {busyAction === 'enqueue' ? <Loader2 className="h-3 w-3 animate-spin" /> : <FolderPlus className="h-3 w-3" />}
              入队
            </button>
            <button type="button" disabled={!isValid || busyAction !== null} onClick={() => void handleExport('copy')} className="upm-btn-secondary whitespace-nowrap px-1.5 py-1.5 text-3xs">
              {busyAction === 'copy' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Copy className="h-3 w-3" />}
              复制
            </button>
            <button type="button" disabled={!isValid || busyAction !== null} onClick={() => void handleExport('save')} className="upm-btn-primary whitespace-nowrap px-1.5 py-1.5 text-3xs">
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
