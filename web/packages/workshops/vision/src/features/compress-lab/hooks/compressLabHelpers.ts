import type { ImageAsset, ProcessedOutput } from '../../../business';
import { formatBytes } from '../../../shared/utils';
import { createCompressObjectUrl, revokeCompressResultUrls } from '../services/compressFormatHelpers';
import type { ArenaCandidateResult, CompressRunResult } from '../types';

export function cloneOutputForStore(res: CompressRunResult): ProcessedOutput {
  return {
    bytes: res.bytes,
    blobUrl: createCompressObjectUrl(res.bytes, res.mimeType),
    mimeType: res.mimeType,
    format: res.format,
    width: res.width,
    height: res.height,
    size: res.size,
    durationMs: res.durationMs,
    toolId: 'compress',
    summary: `${res.engineLabel} · ${formatBytes(res.size)}`,
    createdAt: Date.now(),
    ssim: res.ssim,
  };
}

export function revokeArenaList(list: readonly ArenaCandidateResult[]): void {
  for (const item of list) {
    if (item.result) revokeCompressResultUrls(item.result);
  }
}

export function isResultInArena(
  res: CompressRunResult | null,
  arena: readonly ArenaCandidateResult[]
): boolean {
  return Boolean(res && arena.some((c) => c.result === res));
}

export function formatBatchSummaryToast(stats: {
  slimmed: number;
  kept: number;
  failed: number;
  savedBytes: number;
  cancelled: boolean;
}): { text: string; type: 'info' | 'success' | 'warning' | 'error' } {
  const { slimmed, kept, failed, savedBytes, cancelled } = stats;
  if (cancelled) {
    const keptText = kept > 0 ? `，保留原图 ${kept} 张` : '';
    return { text: `已取消批量压缩：已瘦身 ${slimmed} 张${keptText}`, type: 'info' };
  }
  const ok = slimmed + kept;
  if (ok === 0) return { text: `批量压缩失败：${failed} 张图片均未能处理`, type: 'error' };
  const type = failed > 0 ? 'warning' : 'success';
  const keptPart = kept > 0 ? `，${kept} 张已达最优保留原图` : '';
  const failPart = failed > 0 ? `，${failed} 张失败` : '';
  return {
    text: `批量完成：瘦身 ${slimmed} 张${keptPart}${failPart}，共省下 ${formatBytes(savedBytes)}`,
    type,
  };
}

export function applySingleCompressOutcome(params: {
  asset: ImageAsset;
  res: CompressRunResult;
  onSetAssetStatus: (id: string, status: ImageAsset['status'], err?: string) => void;
  onApplyOutput: (id: string, output: ProcessedOutput) => void;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  formatDelta: (orig: number, next: number) => string;
}): void {
  const { asset, res, onSetAssetStatus, onApplyOutput, onPushToast, formatDelta } = params;
  if (res.keptOriginal) {
    onSetAssetStatus(asset.id, 'idle');
    const delta = formatDelta(asset.originalSize, res.rawEncodedSize ?? res.size);
    onPushToast(`已达当前格式极限（重编码 ${delta}），已保留原图，可尝试 6 格式竞技`, 'warning');
    return;
  }
  onApplyOutput(asset.id, cloneOutputForStore(res));
  const isCrossFormatPngBloat =
    res.size > asset.originalSize &&
    res.format === 'png' &&
    asset.format.toLowerCase() !== 'png';
  const hint = isCrossFormatPngBloat
    ? '（照片/有损图转 PNG 易膨胀，建议用智能保持 / JPG / WebP / AVIF）'
    : '';
  onPushToast(
    `${res.engineLabel}完成：${formatBytes(asset.originalSize)} → ${formatBytes(res.size)} (${formatDelta(asset.originalSize, res.size)})${hint}`,
    res.size > asset.originalSize ? 'warning' : 'success'
  );
}
