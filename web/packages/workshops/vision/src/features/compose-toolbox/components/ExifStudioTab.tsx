import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Cpu,
  Loader2,
  MapPin,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { buildOutputFileName, type ImageAsset, type ProcessedOutput } from '../../../business';
import { useMoteVisionExtras } from '../../../shared/platform';
import { EmptyDropState } from '../../../shared/ui';
import { extractErrorMessage, formatBytes } from '../../../shared/utils';
import type { BatchProgress } from '../../../shared/wasm';
import {
  formatShootingParamsSummary,
  inspectExifMetadata,
  stripExifBatch,
  stripExifFromAsset,
} from '../services/exifService';
import type { ExifReport } from '../types';

export interface ExifStudioTabProps {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  selectedAssetIds: string[];
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onOpenOnlineSearch?: () => void;
  onLoadDemoSample?: () => void;
  onApplyOutput: (assetId: string, output: ProcessedOutput) => void;
  onReplaceSource: (
    assetId: string,
    next: { bytes: Uint8Array; format: string; mimeType: string; width: number; height: number }
  ) => void;
  onSaveBytes: (bytes: Uint8Array, name: string, ext: string, opts?: { successToast?: string }) => Promise<boolean>;
  onCopyBytes: (bytes: Uint8Array, mime: string) => Promise<void>;
  onCopyText: (text: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

interface CleanedSnapshot {
  assetId: string;
  output: ProcessedOutput;
  clearedTags: number;
  hadGps: boolean;
  verifiedClean: boolean;
}

const ExifRiskBadge: React.FC<{ report: ExifReport | null; cleaned: boolean }> = ({ report, cleaned }) => {
  if (cleaned || (report && !report.hasExif)) {
    return (
      <span
        data-testid="exif-risk-badge"
        className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-3xs font-semibold text-emerald-600 dark:text-emerald-400"
      >
        <CheckCircle2 className="h-3 w-3" />
        纯净无隐私
      </span>
    );
  }
  if (!report) return null;
  if (report.gps) {
    return (
      <span
        data-testid="exif-risk-badge"
        className="inline-flex items-center gap-1 rounded-full bg-danger/15 px-2 py-0.5 text-3xs font-semibold text-danger"
      >
        <ShieldAlert className="h-3 w-3" />
        高风险 · 含 GPS 定位
      </span>
    );
  }
  return (
    <span
      data-testid="exif-risk-badge"
      className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-3xs font-semibold text-warning"
    >
      <AlertTriangle className="h-3 w-3" />
      中风险 · 含设备与时间
    </span>
  );
};

const ExifCleanedBanner: React.FC<{
  asset: ImageAsset;
  cleaned: CleanedSnapshot;
  onReplace: () => void;
  onSave: () => void;
  onCopy: () => void;
}> = ({ asset, cleaned, onReplace, onSave, onCopy }) => (
  <div
    data-testid="exif-cleaned-banner"
    className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-3 text-xs"
  >
    <div className="flex min-w-0 items-center gap-2 text-emerald-700 dark:text-emerald-300">
      <CheckCircle2 className="h-[18px] w-[18px] shrink-0" />
      <div className="min-w-0">
        <div className="font-semibold">
          ✓ 隐私已洗净：{cleaned.clearedTags > 0 ? `已清除 ${cleaned.clearedTags} 项元数据` : '已重新封装为纯净像素图像'}
          {cleaned.hadGps ? '（含 GPS 定位）' : ''}
        </div>
        <div className="mt-0.5 font-mono text-2xs opacity-90 tabular-nums">
          原图 {formatBytes(asset.originalSize)} → 洗后 {formatBytes(cleaned.output.size)}
          {cleaned.verifiedClean ? ' · 复检确认零残留' : ''}
        </div>
      </div>
    </div>
    <div className="flex shrink-0 items-center gap-1.5">
      <button type="button" onClick={onReplace} className="upm-btn-secondary whitespace-nowrap px-2.5 py-1 text-2xs">
        <RefreshCw className="h-3 w-3" />
        覆盖源图
      </button>
      <button type="button" onClick={onCopy} className="upm-btn-secondary whitespace-nowrap px-2.5 py-1 text-2xs">
        <Copy className="h-3 w-3" />
        复制
      </button>
      <button type="button" onClick={onSave} className="upm-btn-primary whitespace-nowrap px-2.5 py-1 text-2xs">
        <Save className="h-3 w-3" />
        另存为
      </button>
    </div>
  </div>
);

const ExifMetadataBody: React.FC<{
  report: ExifReport | null;
  isCleanedCurrent: boolean;
  onCopyText: (text: string, label: string) => void;
}> = ({ report, isCleanedCurrent, onCopyText }) => {
  if (!report) return null;
  if (!report.hasExif) {
    if (isCleanedCurrent) return null;
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-6 py-10 text-center">
        <ShieldCheck className="mb-2.5 h-8 w-8 text-emerald-500" />
        <div className="text-sm font-semibold text-ink">该图片纯净无敏感 EXIF / GPS 元数据</div>
        <p className="mt-1 text-xs text-ink-muted">
          可放心分享至社交平台；如需彻底重新封装像素，也可点击上方「一键洗净当前图」
        </p>
      </div>
    );
  }
  const shootingSummary = formatShootingParamsSummary(report);
  const fields = [
    { label: '相机机型', value: report.camera },
    { label: '镜头型号', value: report.lens },
    { label: '焦距', value: report.focalLength },
    { label: '光圈', value: report.aperture },
    { label: '快门速度', value: report.shutter },
    { label: '感光度 ISO', value: report.iso },
    { label: '拍摄时间', value: report.dateTime },
    { label: '色彩空间', value: report.colorSpace },
    { label: '方向标记', value: report.orientation },
  ];
  return (
    <div className="space-y-3">
      {report.gps && !isCleanedCurrent && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/35 bg-danger/10 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-ink">
            <MapPin className="h-4 w-4 shrink-0 text-danger" />
            <span className="font-semibold">发现精确 GPS 地理坐标：</span>
            <span className="font-mono">{report.gps.label}</span>
          </div>
          <button type="button" onClick={() => onCopyText(report.gps!.label, 'GPS 坐标')} className="upm-btn-secondary px-2 py-0.5 text-2xs">
            <Copy className="h-3 w-3" />
            复制坐标
          </button>
        </div>
      )}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-ink">拍摄参数与设备信息</span>
          {shootingSummary && (
            <button type="button" onClick={() => onCopyText(shootingSummary, '拍摄参数')} className="upm-btn-secondary px-2.5 py-1 text-2xs">
              <Copy className="h-3 w-3" />
              复制拍摄参数
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {fields.map((f) => (
            <div key={f.label} className="rounded-xl border border-line bg-surface/75 p-3">
              <div className="text-3xs text-ink-subtle">{f.label}</div>
              <div className="mt-1 truncate font-mono text-xs font-semibold text-ink" title={f.value}>
                {f.value}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const ExifStudioTab: React.FC<ExifStudioTabProps> = (p) => {
  const { assets, activeAsset, selectedAssetIds } = p;
  const extras = useMoteVisionExtras();
  const [exifToolReady, setExifToolReady] = useState(false);
  const [report, setReport] = useState<ExifReport | null>(null);
  const [cleaned, setCleaned] = useState<CleanedSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    if (extras) {
      void extras
        .getAvailability()
        .then((avail) => {
          if (!unmountedRef.current) setExifToolReady(Boolean(avail.exifToolReady));
        })
        .catch(() => {});
    }
    return () => {
      unmountedRef.current = true;
      batchAbortRef.current?.abort();
    };
  }, [extras]);

  const hasSelection = selectedAssetIds.length > 0;
  const batchTargets = useMemo(
    () => (hasSelection ? assets.filter((a) => selectedAssetIds.includes(a.id)) : assets),
    [assets, selectedAssetIds, hasSelection]
  );

  useEffect(() => {
    let cancelled = false;
    setReport(null);
    setCleaned(null);
    if (!activeAsset) return;
    void inspectExifMetadata(activeAsset.originalBytes).then((res) => {
      if (!cancelled) setReport(res);
    });
    return () => {
      cancelled = true;
    };
  }, [activeAsset?.id, activeAsset?.originalBytes]);

  const handleStripSingle = async () => {
    if (!activeAsset || busy) return;
    setBusy(true);
    try {
      const prevTags = report?.tagCount ?? 0;
      const hadGps = Boolean(report?.gps);
      const output = await stripExifFromAsset(activeAsset);
      const verified = await inspectExifMetadata(output.bytes);
      p.onApplyOutput(activeAsset.id, output);
      setReport(verified);
      setCleaned({
        assetId: activeAsset.id,
        output,
        clearedTags: prevTags,
        hadGps,
        verifiedClean: !verified.hasExif,
      });
      p.onPushToast(
        `隐私已洗净（${formatBytes(activeAsset.originalSize)} → ${formatBytes(output.size)}）`,
        'success'
      );
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, '隐私洗图失败'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStripLosslessExifTool = async () => {
    if (!activeAsset || !extras || !exifToolReady || busy) return;
    setBusy(true);
    try {
      const prevTags = report?.tagCount ?? 0;
      const hadGps = Boolean(report?.gps);
      const diskPath =
        activeAsset.sourcePath && !activeAsset.pristineOriginal
          ? activeAsset.sourcePath
          : (
              await extras.stageImageToDisk({
                name: activeAsset.name,
                mimeType: activeAsset.mimeType,
                bytes: activeAsset.originalBytes,
              })
            ).path;
      const res = await extras.scrubExifWithExifTool([diskPath]);
      const first = res.items[0];
      if (!first || first.error || !first.outputPath) {
        throw new Error(first?.error || 'ExifTool 无损剥离未返回输出文件');
      }
      const fileData = await extras.readLocalFileBytes(first.outputPath);
      const copy = new Uint8Array(fileData.bytes.byteLength);
      copy.set(fileData.bytes);
      const blobUrl = URL.createObjectURL(new Blob([copy], { type: activeAsset.mimeType }));
      const output: ProcessedOutput = {
        bytes: fileData.bytes,
        blobUrl,
        format: activeAsset.format,
        mimeType: activeAsset.mimeType,
        size: fileData.bytes.byteLength,
        width: activeAsset.width,
        height: activeAsset.height,
        toolId: 'toolbox',
        summary: 'ExifTool 零重编码无损隐私洗净',
        durationMs: 1,
        createdAt: Date.now(),
      };
      const verified = await inspectExifMetadata(output.bytes);
      p.onApplyOutput(activeAsset.id, output);
      setReport(verified);
      setCleaned({
        assetId: activeAsset.id,
        output,
        clearedTags: prevTags,
        hadGps,
        verifiedClean: !verified.hasExif,
      });
      p.onPushToast(
        `ExifTool 零重编码洗净完成（${formatBytes(activeAsset.originalSize)} → ${formatBytes(output.size)}）`,
        'success'
      );
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, 'ExifTool 无损清洗失败'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStripBatch = async () => {
    if (batchTargets.length === 0 || busy) return;
    const ctrl = new AbortController();
    batchAbortRef.current = ctrl;
    setBusy(true);
    setBatchProgress({ completed: 0, total: batchTargets.length, failed: 0 });
    try {
      const settled = await stripExifBatch(
        batchTargets,
        (prog) => {
          if (!unmountedRef.current) setBatchProgress(prog);
        },
        ctrl.signal
      );
      let ok = 0;
      let failed = 0;
      for (const entry of settled) {
        if (entry.result) {
          ok += 1;
          p.onApplyOutput(entry.item.id, entry.result);
        } else if (entry.error) {
          failed += 1;
        }
      }
      if (unmountedRef.current) return;
      if (ctrl.signal.aborted) {
        p.onPushToast(ok > 0 ? `已取消批量洗图，前 ${ok} 张已完成清洗` : '已取消批量隐私洗图', 'info');
      } else if (ok === 0) {
        p.onPushToast(`批量洗图失败（${failed}/${batchTargets.length} 张出错）`, 'error');
      } else if (failed > 0) {
        p.onPushToast(`批量清洗完成：成功 ${ok} 张，失败 ${failed} 张`, 'warning');
      } else {
        p.onPushToast(`批量隐私洗图完成：已安全清洗 ${ok} 张`, 'success');
      }
    } finally {
      batchAbortRef.current = null;
      if (!unmountedRef.current) {
        setBatchProgress(null);
        setBusy(false);
      }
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

  const isCleanedCurrent = Boolean(cleaned && cleaned.assetId === activeAsset.id);

  return (
    <div className="nm-scroll-stable flex min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mx-auto w-full max-w-[820px] space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface/85 p-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="upm-checkerboard-sm h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-line/80">
              {activeAsset.originalUrl && (
                <img src={activeAsset.originalUrl} alt={activeAsset.name} className="h-full w-full object-cover" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-xs font-bold text-ink">{activeAsset.name}</span>
                <ExifRiskBadge report={report} cleaned={isCleanedCurrent} />
              </div>
              <div className="mt-0.5 font-mono text-2xs text-ink-subtle tabular-nums">
                {activeAsset.width}×{activeAsset.height} · 原图 {formatBytes(activeAsset.originalSize)}
                {report?.hasExif ? ` · 检测到 ${report.tagCount} 项元数据` : ' · 未检测到隐私元数据'}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {extras && (
              exifToolReady ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStripLosslessExifTool()}
                  title="调用本机 ExifTool 零重编码原地剥离元数据（100% 像素无损）"
                  className="upm-btn-primary whitespace-nowrap py-1.5 text-xs"
                >
                  {busy && !batchProgress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cpu className="h-3.5 w-3.5" />}
                  ExifTool 零损洗净
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => extras.openEngineHub('exiftool')}
                  title="安装 ExifTool 可解锁零重编码无损元数据剥离"
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-line-strong px-2 py-1 text-3xs font-medium text-ink-muted transition hover:border-accent/50 hover:text-ink"
                >
                  <Cpu className="h-3 w-3" />
                  安装 ExifTool 无损引擎
                </button>
              )
            )}
            <button type="button" disabled={busy} onClick={() => void handleStripSingle()} className={exifToolReady ? 'upm-btn-secondary whitespace-nowrap py-1.5 text-xs' : 'upm-btn-primary whitespace-nowrap py-1.5 text-xs'}>
              {busy && !batchProgress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
              {exifToolReady ? '通用重封装洗净' : '一键洗净当前图'}
            </button>
            <button
              type="button"
              disabled={batchTargets.length < 1 || busy}
              onClick={() => void handleStripBatch()}
              className="upm-btn-secondary whitespace-nowrap py-1.5 text-xs"
            >
              {hasSelection ? `批量清洗已选 (${batchTargets.length})` : `批量清洗全部 (${batchTargets.length})`}
            </button>
          </div>
        </div>

        {batchProgress && (
          <div className="flex items-center gap-3 rounded-xl border border-accent/35 bg-accent-soft/45 px-3.5 py-2.5 text-2xs">
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent-ink" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex justify-between font-mono text-ink tabular-nums">
                <span>正在批量清洗 EXIF 隐私…</span>
                <span>{batchProgress.completed} / {batchProgress.total}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                <div
                  style={{ width: `${Math.round((batchProgress.completed / Math.max(1, batchProgress.total)) * 100)}%` }}
                  className="h-full bg-accent transition-all duration-150"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => batchAbortRef.current?.abort()}
              className="upm-btn-secondary px-2 py-0.5 text-3xs"
            >
              <X className="h-3 w-3" />
              取消
            </button>
          </div>
        )}

        {isCleanedCurrent && cleaned && (
          <ExifCleanedBanner
            asset={activeAsset}
            cleaned={cleaned}
            onReplace={() => {
              p.onReplaceSource(activeAsset.id, {
                bytes: cleaned.output.bytes,
                format: cleaned.output.format,
                mimeType: cleaned.output.mimeType,
                width: cleaned.output.width,
                height: cleaned.output.height,
              });
              p.onPushToast('已用洗净后的纯净图片覆盖源图', 'success');
            }}
            onCopy={() => void p.onCopyBytes(cleaned.output.bytes, cleaned.output.mimeType)}
            onSave={() =>
              void p.onSaveBytes(
                cleaned.output.bytes,
                buildOutputFileName(activeAsset.name, cleaned.output.format, '{name}_clean', 1),
                cleaned.output.format
              )
            }
          />
        )}

        <ExifMetadataBody
          report={report}
          isCleanedCurrent={isCleanedCurrent}
          onCopyText={(txt, label) => void p.onCopyText(txt).then(() => p.onPushToast(`已复制${label}`, 'info'))}
        />
      </div>
    </div>
  );
};
