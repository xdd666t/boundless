import React, { useMemo, useState } from 'react';
import { Archive, Check, Copy, Loader2 } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { EmptyDropState } from '../../../shared/ui';
import { cn } from '../../../shared/utils';
import {
  buildIconHtmlSnippet,
  buildIconKitPackage,
} from '../services/formatConvertService';
import {
  DEFAULT_ICON_KIT_OPTIONS,
  ICON_KIT_ALL_SIZES,
  type IconFitMode,
} from '../types';
import { IconScenePreviewBar } from './IconScenePreviewBar';

const WEB_FAVICON_SIZES = [16, 32, 48, 64];
const MOBILE_APP_SIZES = [128, 180, 192, 512];

const IconMultiSizeGrid: React.FC<{
  imageUrl: string;
  selectedSizes: readonly number[];
  fitMode: IconFitMode;
  backgroundColor: string;
  paddingPercent: number;
  onToggleSize: (size: number) => void;
}> = ({ imageUrl, selectedSizes, fitMode, backgroundColor, paddingPercent, onToggleSize }) => {
  const isTransparentBg = !backgroundColor || backgroundColor === 'transparent';
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2.5">
      {ICON_KIT_ALL_SIZES.map((size) => {
        const checked = selectedSizes.includes(size);
        const displayPx = Math.min(60, Math.max(20, Math.round(size * 0.22 + 16)));
        return (
          <button
            key={size}
            type="button"
            onClick={() => onToggleSize(size)}
            className={cn(
              'relative flex flex-col items-center justify-between rounded-xl border p-2.5 transition',
              checked
                ? 'border-accent bg-accent-soft/45'
                : 'border-line bg-sidebar/40 opacity-55 hover:opacity-90'
            )}
          >
            <span
              className={cn(
                'absolute right-2 top-2 flex h-4 w-4 items-center justify-center rounded border',
                checked ? 'border-accent bg-accent text-accent-contrast' : 'border-line bg-surface'
              )}
            >
              {checked && <Check className="h-3 w-3" strokeWidth={2.5} />}
            </span>
            <div className="upm-checkerboard-sm flex h-16 w-16 items-center justify-center overflow-hidden rounded-lg border border-line/70">
              <div
                style={{
                  width: displayPx,
                  height: displayPx,
                  backgroundColor: isTransparentBg ? undefined : backgroundColor,
                  padding: `${paddingPercent}%`,
                }}
                className="flex items-center justify-center overflow-hidden rounded-sm"
              >
                <img
                  src={imageUrl}
                  alt={`${size}x${size}`}
                  className={cn('h-full w-full', fitMode === 'cover' ? 'object-cover' : 'object-contain')}
                />
              </div>
            </div>
            <span className="mt-1.5 font-mono text-2xs font-semibold text-ink">
              {size}×{size}
            </span>
          </button>
        );
      })}
    </div>
  );
};

export interface IconKitTabProps {
  activeAsset: ImageAsset | null;
  inspectorCollapsed?: boolean;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onOpenOnlineSearch?: () => void;
  onLoadDemoSample?: () => void;
  onSaveBytes: (
    bytes: Uint8Array,
    fileName: string,
    ext: string,
    opts?: { successToast?: string }
  ) => Promise<boolean>;
  onCopyText: (text: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const IconKitTab: React.FC<IconKitTabProps> = ({
  activeAsset,
  inspectorCollapsed = false,
  onImportFiles,
  onPasteClipboard,
  onOpenOnlineSearch,
  onLoadDemoSample,
  onSaveBytes,
  onCopyText,
  onPushToast,
}) => {
  const [selectedSizes, setSelectedSizes] = useState<number[]>([...ICON_KIT_ALL_SIZES]);
  const [appName, setAppName] = useState('My App');
  const [fitMode, setFitMode] = useState<IconFitMode>(DEFAULT_ICON_KIT_OPTIONS.fitMode);
  const [backgroundColor, setBackgroundColor] = useState<string>(DEFAULT_ICON_KIT_OPTIONS.backgroundColor);
  const [paddingPercent, setPaddingPercent] = useState<number>(DEFAULT_ICON_KIT_OPTIONS.paddingPercent);
  const [busy, setBusy] = useState(false);

  const toggleSize = (size: number) => {
    setSelectedSizes((prev) =>
      prev.includes(size) ? prev.filter((s) => s !== size) : [...prev, size].sort((a, b) => a - b)
    );
  };

  const htmlSnippet = useMemo(() => buildIconHtmlSnippet(selectedSizes), [selectedSizes]);

  const handleGenerateZip = async () => {
    if (!activeAsset || busy) return;
    if (selectedSizes.length === 0) {
      onPushToast('请至少勾选一个图标尺寸', 'warning');
      return;
    }
    setBusy(true);
    try {
      const pkg = await buildIconKitPackage(activeAsset, selectedSizes, appName, {
        fitMode,
        backgroundColor,
        paddingPercent,
      });
      await onSaveBytes(pkg.zipBytes, `${appName.trim() || 'favicon'}-icon-kit.zip`, 'zip', {
        successToast: `已打包多帧 favicon.ico + ${pkg.fileCount} 个图标套件文件`,
      });
    } catch (err) {
      onPushToast(err instanceof Error ? err.message : '生成图标套件失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!activeAsset) {
    return (
      <EmptyDropState
        title="导入 Logo 或图标原图，一键生成多端图标套件"
        description="支持任意比例自动等比居中/裁满，零拉伸畸变，导出多帧 favicon.ico + PNG + manifest"
        onImportFiles={onImportFiles}
        onPasteClipboard={onPasteClipboard}
        onOpenOnlineSearch={onOpenOnlineSearch}
        onLoadDemoSample={onLoadDemoSample}
      />
    );
  }

  const isTransparentBg = !backgroundColor || backgroundColor === 'transparent';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3.5 md:flex-row">
      {/* Left: Real-world scene bar + Multi-size grid preview */}
      <div className="nm-scroll-stable flex min-w-0 flex-1 flex-col space-y-3 overflow-y-auto pr-0.5">
        <IconScenePreviewBar
          imageUrl={activeAsset.originalUrl}
          appName={appName}
          fitMode={fitMode}
          backgroundColor={backgroundColor}
          paddingPercent={paddingPercent}
        />

        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-ink">多尺寸实时预览网格（高清抗锯齿等比无畸变）</h2>
          <span className="font-mono text-2xs text-ink-subtle">已选 {selectedSizes.length} 种规格</span>
        </div>

        <IconMultiSizeGrid
          imageUrl={activeAsset.originalUrl}
          selectedSizes={selectedSizes}
          fitMode={fitMode}
          backgroundColor={backgroundColor}
          paddingPercent={paddingPercent}
          onToggleSize={toggleSize}
        />
      </div>

      {/* Right: Config & HTML snippet */}
      {!inspectorCollapsed && (
        <aside className="nm-scroll-stable flex w-full shrink-0 flex-col space-y-2.5 overflow-y-auto md:w-[236px] min-[960px]:w-[256px]">
          <div className="space-y-2.5 rounded-xl border border-line bg-sidebar/55 p-3">
            <div className="space-y-1">
              <span className="text-2xs font-semibold text-ink">非方图适应模式</span>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: 'contain' as const, label: '等比居中' },
                    { id: 'cover' as const, label: '居中裁满' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setFitMode(mode.id)}
                    className={cn(
                      'rounded-md border py-1 text-2xs font-medium transition',
                      fitMode === mode.id
                        ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                        : 'border-line bg-surface text-ink-muted hover:text-ink'
                    )}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-2xs">
                <span className="text-ink-muted">安全内边距（防 iOS 切角）</span>
                <span className="font-mono font-semibold text-accent-ink">{paddingPercent}%</span>
              </div>
              <input
                type="range"
                aria-label="图标安全内边距"
                min={0}
                max={20}
                value={paddingPercent}
                onChange={(e) => setPaddingPercent(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-accent"
              />
            </div>

            <div className="flex items-center justify-between text-2xs">
              <span className="text-ink-muted">图标底板色</span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { val: 'transparent', label: '透明' },
                    { val: '#ffffff', label: '纯白' },
                    { val: '#0f172a', label: '深黑' },
                  ] as const
                ).map((bg) => (
                  <button
                    key={bg.val}
                    type="button"
                    onClick={() => setBackgroundColor(bg.val)}
                    className={cn(
                      'rounded border px-1.5 py-0.5 text-3xs transition',
                      backgroundColor === bg.val
                        ? 'border-accent bg-accent-soft text-accent-ink'
                        : 'border-line bg-surface text-ink-muted'
                    )}
                  >
                    {bg.label}
                  </button>
                ))}
                <input
                  type="color"
                  aria-label="自定义图标底板色"
                  value={isTransparentBg ? '#ffffff' : backgroundColor}
                  onChange={(e) => setBackgroundColor(e.target.value)}
                  className="h-5 w-6 cursor-pointer rounded border border-line"
                />
              </div>
            </div>

            <div className="space-y-1">
              <span className="text-2xs font-semibold text-ink">快捷尺寸组合</span>
              <div className="flex flex-wrap gap-1">
                <button type="button" onClick={() => setSelectedSizes([...ICON_KIT_ALL_SIZES])} className="rounded-md border border-line bg-surface px-2 py-0.5 text-3xs text-ink-muted hover:border-accent hover:text-accent-ink">全选</button>
                <button type="button" onClick={() => setSelectedSizes([...WEB_FAVICON_SIZES])} className="rounded-md border border-line bg-surface px-2 py-0.5 text-3xs text-ink-muted hover:border-accent hover:text-accent-ink">Web Favicon</button>
                <button type="button" onClick={() => setSelectedSizes([...MOBILE_APP_SIZES])} className="rounded-md border border-line bg-surface px-2 py-0.5 text-3xs text-ink-muted hover:border-accent hover:text-accent-ink">移动端</button>
                <button type="button" onClick={() => setSelectedSizes([])} className="rounded-md border border-line bg-surface px-2 py-0.5 text-3xs text-ink-muted hover:border-danger/60 hover:text-danger">清空</button>
              </div>
            </div>

            <label className="block space-y-1 text-2xs font-semibold text-ink" htmlFor="upm-icon-app-name">
              <span>Manifest 应用名称</span>
              <input
                id="upm-icon-app-name"
                type="text"
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                className="upm-input py-1 text-xs font-normal"
              />
            </label>

            <button
              type="button"
              disabled={busy || selectedSizes.length === 0}
              onClick={() => void handleGenerateZip()}
              className="upm-btn-primary w-full py-1.5 text-xs"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
              {busy ? '打包多帧 ICO + PNG 中...' : '一键打包图标套件 ZIP'}
            </button>
          </div>

          <div className="space-y-1.5 rounded-xl border border-line bg-sidebar/55 p-3">
            <div className="flex items-center justify-between">
              <span className="text-2xs font-semibold text-ink">HTML &lt;head&gt; 引入片段</span>
              <button
                type="button"
                onClick={() => {
                  void onCopyText(htmlSnippet);
                  onPushToast('已复制 HTML <link> 片段', 'success');
                }}
                className="upm-btn-secondary px-2 py-0.5 text-3xs"
              >
                <Copy className="h-3 w-3" />
                复制
              </button>
            </div>
            <pre className="max-h-[150px] overflow-auto rounded-lg border border-line bg-surface p-2 font-mono text-3xs leading-relaxed text-ink-muted">
              {htmlSnippet}
            </pre>
          </div>
        </aside>
      )}
    </div>
  );
};
