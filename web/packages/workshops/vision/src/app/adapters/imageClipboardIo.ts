import { buildOutputFileName, type ImageAsset } from '../../business';
import type { PlatformBridge } from '../../shared/platform';
import { formatBytes } from '../../shared/utils';

type ToastFn = (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;

const FORMAT_LABEL_MAP: Record<string, string> = {
  png: 'PNG',
  jpg: 'JPG',
  jpeg: 'JPG',
  webp: 'WebP',
  avif: 'AVIF',
  gif: 'GIF',
  svg: 'SVG',
  'svg+xml': 'SVG',
  bmp: 'BMP',
  tif: 'TIFF',
  tiff: 'TIFF',
  ico: 'ICO',
  'x-icon': 'ICO',
  'vnd.microsoft.icon': 'ICO',
  jxl: 'JXL',
  heic: 'HEIC',
  heif: 'HEIF',
  qoi: 'QOI',
};

export function formatMimeToShortLabel(mimeType: string, fallbackFormat?: string): string {
  const fromMime = mimeType.toLowerCase().split(';')[0]?.trim().split('/')[1] ?? '';
  if (fromMime && FORMAT_LABEL_MAP[fromMime]) return FORMAT_LABEL_MAP[fromMime];
  const fromFallback = (fallbackFormat ?? '').toLowerCase().replace(/^\./, '').trim();
  if (fromFallback && FORMAT_LABEL_MAP[fromFallback]) return FORMAT_LABEL_MAP[fromFallback];
  return (fromFallback || fromMime || 'PNG').toUpperCase();
}

export function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

export async function saveBytesWithToast(
  bridge: PlatformBridge,
  pushToast: ToastFn,
  params: { bytes: Uint8Array; fileName: string; ext: string; successToast?: string }
): Promise<boolean> {
  let viaBrowserDownload = false;
  const saved = await bridge.saveFileDialog({
    title: '保存导出文件',
    defaultFileName: params.fileName,
    filters: [{ name: `${params.ext.toUpperCase()} 文件`, extensions: [params.ext] }],
    content: params.bytes,
    onDownloadFallback: () => {
      viaBrowserDownload = true;
    },
  });
  if (saved) {
    if (viaBrowserDownload) {
      pushToast(`已通过浏览器下载 ${saved}`, 'info');
    } else {
      pushToast(
        params.successToast ?? `已保存至 ${saved}（${formatBytes(params.bytes.byteLength)}）`,
        'success'
      );
    }
    return true;
  }
  return false;
}

export async function copyBytesWithToast(
  bridge: PlatformBridge,
  pushToast: ToastFn,
  params: { bytes: Uint8Array; mimeType: string; format?: string; successToast?: string }
): Promise<boolean> {
  const payload = bridge.isUtools
    ? bytesToDataUrl(params.bytes, params.mimeType)
    : { bytes: params.bytes, mimeType: params.mimeType };
  const ok = await bridge.copyImage(payload);
  const formatLabel = formatMimeToShortLabel(params.mimeType, params.format);
  pushToast(
    ok
      ? (params.successToast ??
          `已复制 ${formatLabel} (${formatBytes(params.bytes.byteLength)}) 到剪贴板`)
      : '复制图片失败，请检查系统剪贴板权限或改用另存为',
    ok ? 'success' : 'warning'
  );
  return ok;
}

export function resolveActiveAssetExportPayload(asset: ImageAsset) {
  if (asset.output) {
    return {
      bytes: asset.output.bytes,
      mimeType: asset.output.mimeType,
      format: asset.output.format,
      width: asset.output.width || asset.width,
      height: asset.output.height || asset.height,
      isProcessed: true,
    };
  }
  return {
    bytes: asset.originalBytes,
    mimeType: asset.mimeType,
    format: asset.format || 'png',
    width: asset.width,
    height: asset.height,
    isProcessed: false,
  };
}

export async function saveActiveAssetWithToast(
  bridge: PlatformBridge,
  pushToast: ToastFn,
  asset: ImageAsset | null,
  renamePattern: string
): Promise<boolean> {
  if (!asset) {
    pushToast('请先导入图片再保存', 'info');
    return false;
  }
  const payload = resolveActiveAssetExportPayload(asset);
  const fileName = buildOutputFileName(asset.name, payload.format, renamePattern, {
    index: 1,
    width: payload.width,
    height: payload.height,
  });
  return saveBytesWithToast(bridge, pushToast, {
    bytes: payload.bytes,
    fileName,
    ext: payload.format,
  });
}

export async function copyActiveAssetWithToast(
  bridge: PlatformBridge,
  pushToast: ToastFn,
  asset: ImageAsset | null
): Promise<boolean> {
  if (!asset) {
    pushToast('请先导入图片再复制', 'info');
    return false;
  }
  const payload = resolveActiveAssetExportPayload(asset);
  const fmt = formatMimeToShortLabel(payload.mimeType, payload.format);
  const sizeText = formatBytes(payload.bytes.byteLength);
  const successToast = payload.isProcessed
    ? `已复制处理结果 (${fmt} · ${sizeText})`
    : `已复制原图 (${fmt} · ${sizeText})`;
  return copyBytesWithToast(bridge, pushToast, {
    bytes: payload.bytes,
    mimeType: payload.mimeType,
    format: payload.format,
    successToast,
  });
}
