import exifr from 'exifr';
import type { ImageAsset, ProcessedOutput } from '../../../business';
import {
  decodeImageToImageData,
  encodeImageData,
  sharedTaskPool,
  type BatchProgress,
} from '../../../shared/wasm';
import type { ExifReport } from '../types';

function formatExposureTime(val: unknown): string {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1) return `${val.toFixed(1)}s`;
  return `1/${Math.max(1, Math.round(1 / val))}s`;
}

function formatExifDate(val: unknown): string {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toLocaleString('zh-CN', { hour12: false });
  }
  return typeof val === 'string' && val.trim() ? val.trim() : '—';
}

const NON_PRIVACY_STRUCTURAL_KEYS = new Set([
  'ImageWidth',
  'ImageHeight',
  'BitDepth',
  'ColorType',
  'Compression',
  'Filter',
  'Interlace',
  'PixelUnits',
  'PixelsPerUnitX',
  'PixelsPerUnitY',
  'Gamma',
]);

function buildExifReportFromData(data: Record<string, unknown>, tagCount: number): ExifReport {
  const make = typeof data.Make === 'string' ? data.Make.trim() : '';
  const model = typeof data.Model === 'string' ? data.Model.trim() : '';
  const camera = [make, model.startsWith(make) ? model.slice(make.length).trim() : model]
    .filter(Boolean)
    .join(' ') || '—';
  const lat = typeof data.latitude === 'number' && Number.isFinite(data.latitude) ? data.latitude : null;
  const lng = typeof data.longitude === 'number' && Number.isFinite(data.longitude) ? data.longitude : null;
  const gps =
    lat !== null && lng !== null
      ? { latitude: lat, longitude: lng, label: `${lat.toFixed(5)}, ${lng.toFixed(5)}` }
      : null;

  return {
    hasExif: true,
    camera,
    lens: typeof data.LensModel === 'string' ? data.LensModel : '—',
    focalLength: typeof data.FocalLength === 'number' ? `${data.FocalLength} mm` : '—',
    aperture: typeof data.FNumber === 'number' ? `f/${data.FNumber}` : '—',
    shutter: formatExposureTime(data.ExposureTime),
    iso: typeof data.ISO === 'number' ? `ISO ${data.ISO}` : '—',
    dateTime: formatExifDate(data.DateTimeOriginal ?? data.CreateDate ?? data.ModifyDate),
    colorSpace: data.ColorSpace === 1 ? 'sRGB' : data.ColorSpace ? String(data.ColorSpace) : '—',
    orientation: data.Orientation ? String(data.Orientation) : '正常 (1)',
    gps,
    tagCount,
  };
}

export async function inspectExifMetadata(bytes: Uint8Array): Promise<ExifReport> {
  const empty: ExifReport = {
    hasExif: false, camera: '—', lens: '—', focalLength: '—', aperture: '—',
    shutter: '—', iso: '—', dateTime: '—', colorSpace: '—', orientation: '—',
    gps: null, tagCount: 0,
  };
  try {
    const data = (await exifr.parse(bytes, {
      gps: true,
      tiff: true,
      exif: true,
      ihdr: false,
      icc: false,
      iptc: false,
    })) as Record<string, unknown> | undefined;
    if (!data || typeof data !== 'object') return empty;
    const meaningfulKeys = Object.keys(data).filter((k) => !NON_PRIVACY_STRUCTURAL_KEYS.has(k));
    if (meaningfulKeys.length === 0) return empty;
    return buildExifReportFromData(data, meaningfulKeys.length);
  } catch {
    return empty;
  }
}

export async function stripExifFromAsset(asset: ImageAsset): Promise<ProcessedOutput> {
  const start = performance.now();
  const decoded = await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType);
  const fmt = asset.format.toLowerCase();
  const targetFormat = fmt === 'jpg' || fmt === 'jpeg' ? 'jpg' : fmt === 'webp' ? 'webp' : 'png';
  const encoded = await encodeImageData(decoded.imageData, {
    format: targetFormat,
    quality: 92,
    pngLossy: false,
    oxipngLevel: 2,
  });
  const copy = new Uint8Array(encoded.bytes.byteLength);
  copy.set(encoded.bytes);
  const blobUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(new Blob([copy.buffer], { type: encoded.mimeType }))
      : '';
  return {
    bytes: encoded.bytes,
    blobUrl,
    mimeType: encoded.mimeType,
    format: encoded.format,
    width: encoded.width,
    height: encoded.height,
    size: encoded.bytes.byteLength,
    durationMs: Math.max(1, Math.round(performance.now() - start)),
    toolId: 'toolbox',
    summary: '已洗净 EXIF/GPS 隐私',
    createdAt: Date.now(),
  };
}

export function formatShootingParamsSummary(report: ExifReport): string {
  const rows: Array<[string, string]> = [
    ['相机', report.camera],
    ['镜头', report.lens],
    ['焦距', report.focalLength],
    ['光圈', report.aperture],
    ['快门', report.shutter],
    ['感光度', report.iso],
    ['拍摄时间', report.dateTime],
    ['色彩空间', report.colorSpace],
  ];
  const valid = rows.filter(([, val]) => val && val !== '—');
  if (valid.length === 0) return '';
  return valid.map(([label, val]) => `${label}: ${val}`).join(' · ');
}

export async function stripExifBatch(
  assets: readonly ImageAsset[],
  onProgress?: (progress: BatchProgress) => void,
  signal?: AbortSignal
): Promise<Array<{ item: ImageAsset; result?: ProcessedOutput; error?: Error; cancelled?: boolean }>> {
  const total = assets.length;
  let completed = 0;
  let failed = 0;
  const settled: Array<{ item: ImageAsset; result?: ProcessedOutput; error?: Error; cancelled?: boolean }> = [];

  for (const asset of assets) {
    if (signal?.aborted) {
      settled.push({ item: asset, cancelled: true });
      continue;
    }
    try {
      const result = await sharedTaskPool.run(() => stripExifFromAsset(asset));
      if (signal?.aborted) {
        if (result.blobUrl?.startsWith('blob:')) URL.revokeObjectURL(result.blobUrl);
        settled.push({ item: asset, cancelled: true });
        continue;
      }
      completed += 1;
      onProgress?.({ completed, total, failed });
      settled.push({ item: asset, result });
    } catch (err) {
      completed += 1;
      failed += 1;
      onProgress?.({ completed, total, failed });
      settled.push({ item: asset, error: err instanceof Error ? err : new Error(String(err)) });
    }
  }
  return settled;
}
