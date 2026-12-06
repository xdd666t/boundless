import { inferImageFormat, type ImageAsset } from '../../business';
import type { ImportedImageFile } from '../../shared/platform';
import { detectMagicImageFormat } from '../../shared/wasm/codecs/binaryContainers';
import { sanitizeSvgMarkup } from './svgSanitizer';
import { generateThumbnailBlobUrl, generateThumbnailFromDisplayUrl } from './thumbnailGenerator';

export { sanitizeSvgMarkup } from './svgSanitizer';

export const SUPPORTED_IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'avif',
  'gif',
  'bmp',
  'tif',
  'tiff',
  'ico',
  'svg',
  'heic',
  'heif',
  'qoi',
  'jxl',
]);

const WASM_PREVIEW_FORMATS = new Set(['heic', 'heif', 'jxl', 'tif', 'tiff', 'qoi']);
const ALPHA_CAPABLE_FORMATS = new Set(['png', 'webp', 'avif', 'gif', 'svg', 'ico', 'jxl', 'qoi']);

export function formatSupportsAlpha(format: string): boolean {
  return ALPHA_CAPABLE_FORMATS.has(format.trim().toLowerCase().replace(/^\./, ''));
}

function createUniqueId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function toBlobPart(bytes: Uint8Array): BlobPart {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function createSafeObjectUrl(bytes: Uint8Array, mimeType: string): string {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
  return URL.createObjectURL(
    new Blob([toBlobPart(bytes)], { type: mimeType || 'application/octet-stream' })
  );
}

export function revokeSafeObjectUrl(url: string | null | undefined): void {
  if (!url || !url.startsWith('blob:')) return;
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore invalid object url
    }
  }
}

export function revokeAssetUrls(asset: ImageAsset): void {
  const urls = new Set<string>();
  if (asset.originalUrl) urls.add(asset.originalUrl);
  if (asset.thumbUrl) urls.add(asset.thumbUrl);
  if (asset.output?.blobUrl) urls.add(asset.output.blobUrl);
  if (asset.output?.thumbUrl) urls.add(asset.output.thumbUrl);
  if (asset.pristineOriginal?.objectUrl) urls.add(asset.pristineOriginal.objectUrl);
  if (asset.pristineOriginal?.thumbUrl) urls.add(asset.pristineOriginal.thumbUrl);
  for (const url of urls) revokeSafeObjectUrl(url);
}

function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
}

function getFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 && dot < fileName.length - 1 ? fileName.slice(dot + 1).toLowerCase() : '';
}

export function probeImageDimensions(
  url: string,
  timeoutMs = 2000
): Promise<{ width: number; height: number; failed: boolean }> {
  if (!url || typeof Image === 'undefined' || typeof window === 'undefined' || isJsdomEnvironment()) {
    return Promise.resolve({ width: 0, height: 0, failed: false });
  }
  return new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => {
      cleanup();
      resolve({ width: 0, height: 0, failed: true });
    }, timeoutMs);
    const cleanup = () => {
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
    };
    img.onload = () => {
      cleanup();
      const width = img.naturalWidth || 0;
      const height = img.naturalHeight || 0;
      resolve({ width, height, failed: width <= 0 || height <= 0 });
    };
    img.onerror = () => {
      cleanup();
      resolve({ width: 0, height: 0, failed: true });
    };
    img.src = url;
  });
}

export type IngestAssetOutcome =
  | { ok: true; asset: ImageAsset }
  | { ok: false; reason: string };

function validateCandidateFile(file: ImportedImageFile): { format: string; mimeType: string } | { error: string } {
  if (!file.bytes || file.bytes.byteLength === 0) {
    return { error: '文件内容为空' };
  }
  const ext = getFileExtension(file.fileName);
  const magicFormat = detectMagicImageFormat(file.bytes);
  if (ext && !SUPPORTED_IMAGE_EXTENSIONS.has(ext)) {
    return { error: `不支持的文件格式 .${ext}` };
  }
  if (!ext && !magicFormat) {
    return { error: '无法识别的图片格式' };
  }
  if (!magicFormat) {
    return { error: '图片文件已损坏或内容非有效图像' };
  }
  const format = ext ? inferImageFormat(file.fileName, file.mimeType) : magicFormat;
  const mimeType =
    file.mimeType && file.mimeType.startsWith('image/')
      ? file.mimeType
      : format === 'svg'
        ? 'image/svg+xml'
        : `image/${format === 'jpg' ? 'jpeg' : format}`;
  return { format, mimeType };
}

async function resolveDisplayUrlAndDims(
  bytes: Uint8Array,
  format: string,
  mimeType: string
): Promise<{ url: string; width: number; height: number; hasAlpha: boolean } | { error: string }> {
  if (WASM_PREVIEW_FORMATS.has(format)) {
    if (isJsdomEnvironment()) {
      return { url: createSafeObjectUrl(bytes, mimeType), width: 0, height: 0, hasAlpha: ALPHA_CAPABLE_FORMATS.has(format) };
    }
    try {
      const { decodeImageToImageData, imageDataToPreviewPngBlob } = await import('../../shared/wasm');
      const decoded = await decodeImageToImageData(bytes, format, mimeType);
      const blob = await imageDataToPreviewPngBlob(decoded.imageData);
      const url = URL.createObjectURL(blob);
      return { url, width: decoded.width, height: decoded.height, hasAlpha: decoded.hasAlpha };
    } catch (err) {
      return { error: err instanceof Error ? err.message : `${format.toUpperCase()} 解码失败` };
    }
  }

  const originalUrl = createSafeObjectUrl(bytes, mimeType);
  const probed = await probeImageDimensions(originalUrl);
  if (probed.failed) {
    revokeSafeObjectUrl(originalUrl);
    if (format === 'avif') {
      try {
        const { decodeImageToImageData, imageDataToPreviewPngBlob } = await import('../../shared/wasm');
        const decoded = await decodeImageToImageData(bytes, 'avif', 'image/avif');
        const blob = await imageDataToPreviewPngBlob(decoded.imageData);
        return { url: URL.createObjectURL(blob), width: decoded.width, height: decoded.height, hasAlpha: decoded.hasAlpha };
      } catch {
        return { error: 'AVIF 解码失败或文件已损坏' };
      }
    }
    return { error: '图片文件损坏或浏览器无法解码' };
  }
  return {
    url: originalUrl,
    width: probed.width,
    height: probed.height,
    hasAlpha: ALPHA_CAPABLE_FORMATS.has(format),
  };
}

export async function ingestImageAsset(file: ImportedImageFile): Promise<IngestAssetOutcome> {
  const checked = validateCandidateFile(file);
  if ('error' in checked) return { ok: false, reason: checked.error };

  let normalizedBytes = file.bytes;
  if (checked.format === 'svg') {
    const rawSvg = new TextDecoder('utf-8').decode(file.bytes);
    const cleaned = sanitizeSvgMarkup(rawSvg);
    if (!/<svg[\s>]/i.test(cleaned)) {
      return { ok: false, reason: 'SVG 文件内容无效或已损坏' };
    }
    normalizedBytes = new TextEncoder().encode(cleaned);
  }

  const resolved = await resolveDisplayUrlAndDims(normalizedBytes, checked.format, checked.mimeType);
  if ('error' in resolved) return { ok: false, reason: resolved.error };
  const thumbUrl =
    (await generateThumbnailBlobUrl(normalizedBytes, checked.mimeType)) ??
    (checked.format !== 'svg' ? await generateThumbnailFromDisplayUrl(resolved.url) : undefined);

  return {
    ok: true,
    asset: {
      id: createUniqueId('img'),
      name: file.fileName,
      sourcePath: file.filePath,
      mimeType: checked.mimeType,
      format: checked.format,
      originalBytes: normalizedBytes,
      originalSize: normalizedBytes.byteLength,
      originalUrl: resolved.url,
      thumbUrl,
      width: resolved.width,
      height: resolved.height,
      hasAlpha: resolved.hasAlpha,
      status: 'idle',
      output: null,
      addedAt: Date.now(),
    },
  };
}

export function decodeDataUrlToImportedFile(
  dataUrl: string,
  fallbackName?: string
): ImportedImageFile | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    dataUrl.trim()
  );
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const payload = match[2].replace(/\s+/g, '');
  if (!payload || payload.length % 4 === 1) return null;
  try {
    const binary = atob(payload);
    if (!binary.length) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    if (!detectMagicImageFormat(bytes)) return null;
    const ext = inferImageFormat('', mimeType);
    return {
      fileName: fallbackName?.trim() || `clipboard-${Date.now()}.${ext}`,
      mimeType,
      bytes,
    };
  } catch {
    return null;
  }
}

export function buildImportedFileFromSvg(svgText: string, fileName?: string): ImportedImageFile | null {
  const trimmed = svgText.trim();
  if (!/<svg[\s>]/i.test(trimmed)) return null;
  const sanitized = sanitizeSvgMarkup(trimmed);
  if (!/<svg[\s>]/i.test(sanitized)) return null;
  const bytes = new TextEncoder().encode(sanitized);
  const safeName = fileName?.trim() || `vector-${Date.now()}.svg`;
  return {
    fileName: safeName.toLowerCase().endsWith('.svg') ? safeName : `${safeName}.svg`,
    mimeType: 'image/svg+xml',
    bytes,
  };
}
