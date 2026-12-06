export const TOOL_IDS = [
  'compress',
  'format',
  'crop',
  'color',
  'markup',
  'toolbox',
  'pipeline',
  'upscale',
] as const;

export type ToolId = (typeof TOOL_IDS)[number];

export const DEFAULT_TOOL_NAV_ORDER: readonly ToolId[] = [...TOOL_IDS];

export interface ToolMeta {
  id: ToolId;
  label: string;
  shortLabel: string;
  description: string;
  shortcut: string;
}

export const TOOL_META_MAP: Record<ToolId, ToolMeta> = {
  compress: {
    id: 'compress',
    label: '极致压缩',
    shortLabel: '压缩',
    description: '支持 JPG / PNG / WebP / AVIF 的无损与有损智能体积瘦身',
    shortcut: '1',
  },
  format: {
    id: 'format',
    label: '格式转换',
    shortLabel: '转格式',
    description: '支持 PNG / JPG / WebP / AVIF / JXL / QOI / TIFF / BMP / ICO / SVG 本地互转，支持 HEIC 导入与多图合并 PDF',
    shortcut: '2',
  },
  crop: {
    id: 'crop',
    label: '裁剪缩放',
    shortLabel: '裁剪',
    description: '自由/比例裁剪、证件照尺寸、旋转翻转与高清抗锯齿缩放',
    shortcut: '3',
  },
  color: {
    id: 'color',
    label: '专业调色',
    shortLabel: '调色',
    description: '实时光影调色、大师胶片滤镜预设、直方图与自动光影增强',
    shortcut: '4',
  },
  markup: {
    id: 'markup',
    label: '水印标注',
    shortLabel: '标注',
    description: '平铺防盗水印、马赛克/高斯打码、箭头矩形标注与精美边框阴影',
    shortcut: '5',
  },
  toolbox: {
    id: 'toolbox',
    label: '图像工具箱',
    shortLabel: '工具箱',
    description: 'EXIF 隐私脱敏、像素级差异对比、GIF 动图处理、二维码识别生成、切图拼接与取色',
    shortcut: '6',
  },
  pipeline: {
    id: 'pipeline',
    label: '批量流水线',
    shortLabel: '流水线',
    description: '多步骤组合配方一键批量处理，支持自定义命名模板与 ZIP 打包导出',
    shortcut: '7',
  },
  upscale: {
    id: 'upscale',
    label: 'GPU AI 超分',
    shortLabel: 'AI 超分',
    description: '基于 Upscayl NCNN Vulkan GPU 离线 2×/4×/双重超分，支持场景模型、TTA 抗伪影与像素级对比',
    shortcut: '8',
  },
};

export type QueueFilter = 'all' | 'processed' | 'pending' | 'error';

export type ImageAssetStatus = 'idle' | 'processing' | 'done' | 'error';

export interface ProcessedOutput {
  bytes: Uint8Array;
  blobUrl: string;
  thumbUrl?: string;
  mimeType: string;
  format: string;
  width: number;
  height: number;
  size: number;
  durationMs: number;
  toolId: ToolId;
  summary: string;
  createdAt: number;
  ssim?: number;
}

export interface PristineSourceSnapshot {
  name: string;
  format: string;
  mimeType: string;
  width: number;
  height: number;
  size: number;
  bytes: Uint8Array;
  objectUrl: string;
  thumbUrl?: string;
  hasAlpha: boolean;
}

export interface ImageAsset {
  id: string;
  name: string;
  sourcePath?: string;
  mimeType: string;
  format: string;
  originalBytes: Uint8Array;
  originalSize: number;
  originalUrl: string;
  thumbUrl?: string;
  width: number;
  height: number;
  hasAlpha: boolean;
  status: ImageAssetStatus;
  errorMessage?: string;
  output: ProcessedOutput | null;
  pristineOriginal?: PristineSourceSnapshot;
  addedAt: number;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/tiff': 'tiff',
  'image/x-icon': 'ico',
  'image/svg+xml': 'svg',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/jxl': 'jxl',
  'image/qoi': 'qoi',
};

export function inferImageFormat(fileName: string, mimeType = ''): string {
  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx > 0 && dotIdx < fileName.length - 1) {
    const ext = fileName.slice(dotIdx + 1).toLowerCase();
    if (ext === 'jpeg') return 'jpg';
    if (ext === 'tif') return 'tiff';
    return ext;
  }
  return MIME_TO_EXT[mimeType.toLowerCase()] ?? 'png';
}

export function syncFileNameExtension(fileName: string, nextFormat: string): string {
  const cleanExt = nextFormat.trim().toLowerCase().replace(/^\./, '').replace(/[^a-z0-9]/g, '');
  if (!cleanExt) return fileName;
  const normalizedExt = cleanExt === 'jpeg' ? 'jpg' : cleanExt;
  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx >= fileName.length - 1) return fileName;
  const currentExt = fileName.slice(dotIdx + 1).toLowerCase();
  if (currentExt === normalizedExt) return fileName;
  return `${fileName.slice(0, dotIdx)}.${normalizedExt}`;
}

export function resolveCrossToolOutputLabel(
  currentTool: ToolId,
  output: ProcessedOutput | null | undefined,
  sizeText: string
): string | null {
  if (!output || output.toolId === currentTool) return null;
  const sourceLabel = TOOL_META_MAP[output.toolId]?.label ?? '其他工坊';
  return `${sourceLabel}结果 · ${sizeText}`;
}

export interface OutputFileNameOptions {
  index?: number;
  width?: number;
  height?: number;
  date?: Date;
}

export const RENAME_PATTERN_TOKENS = [
  { token: '{name}', label: '原名' },
  { token: '{index02}', label: '两位序号' },
  { token: '{index}', label: '序号' },
  { token: '{w}', label: '宽' },
  { token: '{h}', label: '高' },
  { token: '{ext}', label: '扩展名' },
  { token: '{date}', label: '日期' },
] as const;

export function formatFileNameDateStamp(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function sanitizeFileBase(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\.{2,}/g, '_')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  return cleaned || fallback;
}

export function buildOutputFileName(
  originalName: string,
  targetExt: string,
  pattern = '{name}',
  indexOrOptions: number | OutputFileNameOptions = 1
): string {
  const opts: OutputFileNameOptions =
    typeof indexOrOptions === 'number' ? { index: indexOrOptions } : indexOrOptions ?? {};
  const dotIdx = originalName.lastIndexOf('.');
  const rawBase = dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName;
  const baseName = sanitizeFileBase(rawBase, 'image');
  const cleanExt = targetExt.replace(/^\./, '').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png';
  const idx = Math.max(1, Math.round(opts.index ?? 1));
  const width =
    typeof opts.width === 'number' && Number.isFinite(opts.width) && opts.width > 0
      ? Math.round(opts.width)
      : 0;
  const height =
    typeof opts.height === 'number' && Number.isFinite(opts.height) && opts.height > 0
      ? Math.round(opts.height)
      : 0;
  const template = pattern.trim() || '{name}';

  const rendered = template
    .replace(/\{name\}/g, baseName)
    .replace(/\{index02\}/g, String(idx).padStart(2, '0'))
    .replace(/\{index\}/g, String(idx))
    .replace(/\{w\}/g, width > 0 ? String(width) : '')
    .replace(/\{h\}/g, height > 0 ? String(height) : '')
    .replace(/\{ext\}/g, cleanExt)
    .replace(/\{date\}/g, formatFileNameDateStamp(opts.date));

  const stem = sanitizeFileBase(rendered, baseName);
  return stem.toLowerCase().endsWith(`.${cleanExt}`) ? stem : `${stem}.${cleanExt}`;
}

export function dedupeExportFileNames<T extends { fileName: string }>(items: readonly T[]): T[] {
  const used = new Set<string>();
  return items.map((item) => {
    const cleanName = item.fileName.trim() || 'image.png';
    const lower = cleanName.toLowerCase();
    if (!used.has(lower)) {
      used.add(lower);
      return { ...item, fileName: cleanName };
    }
    const dot = cleanName.lastIndexOf('.');
    const stem = dot > 0 ? cleanName.slice(0, dot) : cleanName;
    const ext = dot > 0 ? cleanName.slice(dot) : '';
    let suffix = 1;
    let candidate = `${stem}_${suffix}${ext}`;
    while (used.has(candidate.toLowerCase())) {
      suffix += 1;
      candidate = `${stem}_${suffix}${ext}`;
    }
    used.add(candidate.toLowerCase());
    return { ...item, fileName: candidate };
  });
}
