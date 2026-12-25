import React, { useEffect, useMemo, useState } from 'react';
import { Archive, Copy, Download, FileText, FolderOutput, Inbox, Save, ScanText } from 'lucide-react';
import { buildOutputFileName, dedupeExportFileNames, type ImageAsset } from '../../business';
import { bytesToDataUrl, formatMimeToShortLabel } from '../adapters/imageClipboardIo';
import { usePictureStore } from '../store/usePictureStore';
import { MoteDialogFrame } from '@boundless/workshop-sdk';
import { useMoteVisionExtras, usePlatform, type MoteVisionRelayItem } from '../../shared/platform';
import { cn, formatBytes } from '../../shared/utils';
import { packZipAsync } from '../../shared/wasm';
import { ExportCenterPreviewList, type ExportPreviewItem } from './ExportCenterPreviewList';

type ExportScope = 'selected' | 'all' | 'processed';

interface ExportPayload {
  bytes: Uint8Array;
  format: string;
  mimeType: string;
  width: number;
  height: number;
  processed: boolean;
  previewUrl: string;
}

function getExportPayload(asset: ImageAsset): ExportPayload {
  if (asset.output) {
    return {
      bytes: asset.output.bytes,
      format: asset.output.format,
      mimeType: asset.output.mimeType,
      width: asset.output.width || asset.width,
      height: asset.output.height || asset.height,
      processed: true,
      previewUrl: asset.output.thumbUrl || asset.thumbUrl || asset.output.blobUrl || asset.originalUrl,
    };
  }
  return {
    bytes: asset.originalBytes,
    format: asset.format,
    mimeType: asset.mimeType,
    width: asset.width,
    height: asset.height,
    processed: false,
    previewUrl: asset.thumbUrl || asset.originalUrl,
  };
}

const ExportActionGrid: React.FC<{
  activeAsset: ImageAsset | null;
  activePayload: ExportPayload | null;
  exportCount: number;
  renamePattern: string;
  busy: boolean;
  onSaveSingle: () => void;
  onCopyActive: () => void;
  onBatchDirectory: () => void;
  onExportZip: () => void;
}> = (p) => {
  const cardCls =
    'flex items-center gap-3 rounded-xl border border-line bg-sidebar/55 p-3 text-left transition hover:border-accent/55 hover:bg-surface-hover/70 disabled:opacity-50';
  const iconCls =
    'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-ink';
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <button type="button" disabled={!p.activeAsset || p.busy} onClick={p.onSaveSingle} className={cardCls}>
        <div className={iconCls}><Save className="h-4 w-4" /></div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-xs font-semibold text-ink">另存当前图片</span>
            {p.activePayload && (
              <span className={cn('shrink-0 rounded px-1 py-0.5 text-3xs font-medium', p.activePayload.processed ? 'bg-success/15 text-success' : 'bg-surface-muted text-ink-muted')}>
                {p.activePayload.processed ? '已处理结果' : '原图'}
              </span>
            )}
          </div>
          <div className="mt-0.5 truncate text-2xs text-ink-subtle">
            {p.activeAsset?.name}{p.activePayload ? ` · ${formatBytes(p.activePayload.bytes.byteLength)}` : ''}
          </div>
        </div>
      </button>

      <button type="button" disabled={!p.activeAsset || p.busy} onClick={p.onCopyActive} className={cardCls}>
        <div className={iconCls}><Copy className="h-4 w-4" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-ink">复制当前图片到剪贴板</div>
          <div className="mt-0.5 truncate text-2xs text-ink-subtle">
            {p.activePayload ? `${p.activePayload.processed ? '已处理结果' : '原图'} · ${formatBytes(p.activePayload.bytes.byteLength)}` : '可直接粘贴到微信、飞书、文档与设计稿'}
          </div>
        </div>
      </button>

      <button type="button" disabled={p.exportCount === 0 || p.busy} onClick={p.onBatchDirectory} className={cardCls}>
        <div className={iconCls}><FolderOutput className="h-4 w-4" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-ink">批量导出到文件夹（{p.exportCount} 张）</div>
          <div className="mt-0.5 truncate text-2xs text-ink-subtle">
            按模板 <span className="font-mono">{p.renamePattern}</span> 自动防重名写入
          </div>
        </div>
      </button>

      <button type="button" disabled={p.exportCount === 0 || p.busy} onClick={p.onExportZip} className={cardCls}>
        <div className={iconCls}><Archive className="h-4 w-4" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-ink">打包下载 ZIP（{p.exportCount} 张）</div>
          <div className="mt-0.5 truncate text-2xs text-ink-subtle">本地极速打包为单个压缩包</div>
        </div>
      </button>
    </div>
  );
};

export const ExportCenterModal: React.FC = () => {
  const bridge = usePlatform();
  const extras = useMoteVisionExtras();
  const open = usePictureStore((s) => s.exportModalOpen);
  const setOpen = usePictureStore((s) => s.setExportModalOpen);
  const assets = usePictureStore((s) => s.assets);
  const activeAssetId = usePictureStore((s) => s.activeAssetId);
  const selectedAssetIds = usePictureStore((s) => s.selectedAssetIds);
  const renamePattern = usePictureStore((s) => s.preferences.defaultRenamePattern);
  const markAssetsExported = usePictureStore((s) => s.markAssetsExported);
  const pushToast = usePictureStore((s) => s.pushToast);

  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<ExportScope>('all');

  const processedAssets = useMemo(() => assets.filter((a) => Boolean(a.output)), [assets]);
  const selectedAssets = useMemo(() => assets.filter((a) => selectedAssetIds.includes(a.id)), [assets, selectedAssetIds]);
  const processedCount = processedAssets.length;
  const unprocessedCount = assets.length - processedCount;

  useEffect(() => {
    if (open) setScope(selectedAssetIds.length > 0 ? 'selected' : 'all');
  }, [open, selectedAssetIds.length]);

  const effectiveScope: ExportScope =
    scope === 'selected' && selectedAssets.length === 0
      ? 'all'
      : scope === 'processed' && processedAssets.length === 0
        ? 'all'
        : scope;

  const targetAssets = useMemo(() => {
    if (effectiveScope === 'selected') return selectedAssets;
    if (effectiveScope === 'processed') return processedAssets;
    return assets;
  }, [assets, effectiveScope, processedAssets, selectedAssets]);

  const activeAsset = assets.find((a) => a.id === activeAssetId) ?? assets[0] ?? null;
  const activePayload = activeAsset ? getExportPayload(activeAsset) : null;

  const exportPlan = useMemo(() => {
    const raw = targetAssets.map((asset, index) => {
      const payload = getExportPayload(asset);
      return {
        asset,
        content: payload.bytes,
        mimeType: payload.mimeType,
        fileName: buildOutputFileName(asset.name, payload.format, renamePattern, {
          index: index + 1,
          width: payload.width,
          height: payload.height,
        }),
        processed: payload.processed,
        size: payload.bytes.byteLength,
        previewUrl: payload.previewUrl,
      };
    });
    return dedupeExportFileNames(raw);
  }, [targetAssets, renamePattern]);

  const previewItems: ExportPreviewItem[] = useMemo(
    () => exportPlan.map(({ asset, fileName, processed, size, previewUrl }) => ({ asset, fileName, processed, size, previewUrl })),
    [exportPlan]
  );

  const runGuarded = async (task: () => Promise<void>, fallbackErr: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : fallbackErr, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSingle = () => runGuarded(async () => {
    if (!activeAsset || !activePayload) return;
    const defaultFileName = buildOutputFileName(activeAsset.name, activePayload.format, renamePattern, {
      index: 1, width: activePayload.width, height: activePayload.height,
    });
    let viaBrowserDownload = false;
    const saved = await bridge.saveFileDialog({
      title: '另存当前图片',
      defaultFileName,
      filters: [{ name: `${activePayload.format.toUpperCase()} 图片`, extensions: [activePayload.format] }],
      content: activePayload.bytes,
      onDownloadFallback: () => {
        viaBrowserDownload = true;
      },
    });
    if (saved) {
      markAssetsExported([activeAsset.id]);
      if (viaBrowserDownload) {
        pushToast(`已通过浏览器下载 ${saved}`, 'info');
      } else {
        pushToast(`已保存至 ${saved}`, 'success', extras && /[\\/]/.test(saved) ? {
          action: { label: '打开目录', onClick: () => void extras.showInFolder(saved) },
        } : undefined);
      }
    }
  }, '保存失败');

  const handleBatchDirectory = () => runGuarded(async () => {
    if (exportPlan.length === 0) return;
    const items = exportPlan.map((i) => ({ fileName: i.fileName, content: i.content }));
    const res = await bridge.exportBatchToDirectory(items, '选择批量导出目录');
    if (!res) return;

    const failedItems = res.failedItems ?? [];
    const savedNames =
      res.savedFileNames ??
      (failedItems.length === 0 && res.savedCount === exportPlan.length
        ? exportPlan.map((i) => i.fileName)
        : []);
    const remainingSavedByName = new Map<string, number>();
    for (const name of savedNames) {
      remainingSavedByName.set(name, (remainingSavedByName.get(name) ?? 0) + 1);
    }

    const succeededAssetIds: string[] = [];
    if (res.savedCount > 0) {
      for (const planItem of exportPlan) {
        const left = remainingSavedByName.get(planItem.fileName) ?? 0;
        if (left > 0) {
          succeededAssetIds.push(planItem.asset.id);
          remainingSavedByName.set(planItem.fileName, left - 1);
        }
      }
      if (succeededAssetIds.length > 0) {
        markAssetsExported(succeededAssetIds);
      }
    }

    const openDirAction =
      extras && res.directory
        ? { action: { label: '打开目录', onClick: () => void extras.showInFolder(res.directory) } }
        : undefined;

    if (failedItems.length === 0 && res.savedCount > 0) {
      pushToast(`已导出 ${res.savedCount} 张图片到 ${res.directory}`, 'success', openDirAction);
    } else if (res.savedCount > 0 && failedItems.length > 0) {
      const firstErr = failedItems[0]!;
      pushToast(
        `已导出 ${res.savedCount} 张，失败 ${failedItems.length} 张：${firstErr.fileName}（${firstErr.reason}）`,
        'warning',
        openDirAction,
      );
    } else if (res.savedCount === 0 && failedItems.length > 0) {
      const firstErr = failedItems[0]!;
      pushToast(
        `导出失败（共 ${failedItems.length} 张）：${firstErr.fileName}（${firstErr.reason}）`,
        'error',
      );
    } else if (res.savedCount === 0) {
      pushToast('未导出任何图片，请检查目标目录权限后重试', 'error');
    }
  }, '批量导出失败');

  const buildRelayBatch = (): MoteVisionRelayItem[] =>
    exportPlan.map((item) => ({
      name: item.fileName,
      mimeType: item.mimeType,
      bytes: item.content,
      sourcePath: item.processed ? undefined : item.asset.sourcePath,
    }));

  const handlePinBatchToTray = () => runGuarded(async () => {
    if (!extras || extras.canOpenFileTray === false || exportPlan.length === 0) return;
    const count = await extras.pinToFileTray(buildRelayBatch());
    if (count > 0) {
      pushToast(`已将 ${count} 张图片存入全局暂存箱`, 'success');
      setOpen(false);
    }
  }, '存入暂存箱失败');

  const handleRelayBatchToDoc = (subTab: 'image-to-pdf' | 'doc-ocr') => runGuarded(async () => {
    if (!extras || exportPlan.length === 0) return;
    const count = await extras.relayToDocWorkshop(buildRelayBatch(), subTab);
    if (count > 0) {
      setOpen(false);
    }
  }, '跨工坊投递失败');

  const handleExportZip = () => runGuarded(async () => {
    if (exportPlan.length === 0) return;
    const entries: Record<string, Uint8Array> = {};
    for (const item of exportPlan) entries[item.fileName] = item.content;
    const zipped = await packZipAsync(entries, 6);
    let viaBrowserDownload = false;
    const saved = await bridge.saveFileDialog({
      title: '导出 ZIP 压缩包',
      defaultFileName: `picture-master-${Date.now()}.zip`,
      filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
      content: zipped,
      onDownloadFallback: () => {
        viaBrowserDownload = true;
      },
    });
    if (saved) {
      markAssetsExported(exportPlan.map((i) => i.asset.id));
      if (viaBrowserDownload) {
        pushToast(`已通过浏览器下载 ZIP（${exportPlan.length} 张）`, 'info');
      } else {
        pushToast(`已打包导出 ${exportPlan.length} 张图片`, 'success');
      }
    }
  }, 'ZIP 打包失败');

  const handleCopyActiveImage = () => runGuarded(async () => {
    if (!activeAsset || !activePayload) return;
    const ok = await bridge.copyImage(
      bridge.isUtools
        ? bytesToDataUrl(activePayload.bytes, activePayload.mimeType)
        : { bytes: activePayload.bytes, mimeType: activePayload.mimeType }
    );
    const fmt = formatMimeToShortLabel(activePayload.mimeType, activePayload.format);
    pushToast(
      ok
        ? `已复制 ${fmt} (${formatBytes(activePayload.bytes.byteLength)}) 到剪贴板`
        : '复制图片失败，请检查剪贴板权限',
      ok ? 'success' : 'warning'
    );
    if (ok) setOpen(false);
  }, '复制失败');

  const totalBytes = exportPlan.reduce((sum, item) => sum + item.size, 0);
  const showScopeBar = selectedAssets.length > 0 || (processedCount > 0 && unprocessedCount > 0);
  const scopeTabs: Array<{ id: ExportScope; label: string }> = [
    ...(selectedAssets.length > 0 ? [{ id: 'selected' as const, label: `已勾选 (${selectedAssets.length})` }] : []),
    { id: 'all', label: `全部队列 (${assets.length})` },
    ...(processedCount > 0 && unprocessedCount > 0 ? [{ id: 'processed' as const, label: `仅已处理 (${processedCount})` }] : []),
  ];

  return (
    <MoteDialogFrame
      open={open}
      onClose={() => setOpen(false)}
      title="导出中心"
      subtitle={`已处理 ${processedCount} 张 · 未处理原图 ${unprocessedCount} 张 · 本次待导出 ${exportPlan.length} 张 (${formatBytes(totalBytes)})`}
      icon={<Download className="h-4 w-4" />}
      size="lg"
      fixedHeight="min(540px, 86vh)"
    >
      {assets.length === 0 ? (
        <div className="py-12 text-center text-xs text-ink-subtle">
          队列暂无图片，请先导入或处理图片后再导出
        </div>
      ) : (
        <div className="space-y-3">
          {showScopeBar && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-sidebar/50 px-3 py-2">
              <span className="text-2xs font-medium text-ink-muted">批量导出范围</span>
              <div className="inline-flex rounded-lg bg-surface-muted/85 p-0.5">
                {scopeTabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setScope(t.id)}
                    className={cn(
                      'whitespace-nowrap rounded-md px-2.5 py-1 text-2xs font-medium transition',
                      effectiveScope === t.id ? 'bg-surface font-semibold text-accent-ink shadow-soft' : 'text-ink-muted hover:text-ink'
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <ExportCenterPreviewList items={previewItems} />
          <ExportActionGrid
            activeAsset={activeAsset}
            activePayload={activePayload}
            exportCount={exportPlan.length}
            renamePattern={renamePattern}
            busy={busy}
            onSaveSingle={() => void handleSaveSingle()}
            onCopyActive={() => void handleCopyActiveImage()}
            onBatchDirectory={() => void handleBatchDirectory()}
            onExportZip={() => void handleExportZip()}
          />

          {extras && exportPlan.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-sidebar/45 px-3 py-2">
              <span className="text-2xs font-medium text-ink-muted">跨工坊无缝接力</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {extras.canOpenFileTray !== false && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePinBatchToTray()}
                    className="upm-btn-secondary py-1 text-2xs"
                  >
                    <Inbox className="h-3.5 w-3.5 text-accent-ink" />
                    存入暂存箱 ({exportPlan.length})
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRelayBatchToDoc('image-to-pdf')}
                  className="upm-btn-secondary py-1 text-2xs"
                >
                  <FileText className="h-3.5 w-3.5 text-ink-muted" />
                  送往图片转 PDF
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRelayBatchToDoc('doc-ocr')}
                  className="upm-btn-secondary py-1 text-2xs"
                >
                  <ScanText className="h-3.5 w-3.5 text-ink-muted" />
                  送往离线 OCR
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </MoteDialogFrame>
  );
};
