import { getFileExtension, getMimeTypeByExtension } from "../../shared/utils";
import { normalizeSpaceIcon } from "../../shared/ui";
import type { ImageExportDpi, OfficeFileItem, ToolId, ToolSpace } from "./types";

export const ALL_TOOL_IDS: readonly ToolId[] = [
  "pdf-pages",
  "pdf-to-image",
  "image-to-pdf",
  "pdf-watermark-stamp",
  "pdf-compress",
  "pdf-security",
  "pdf-imposition",
  "pdf-convert",
  "word-studio",
  "excel-studio",
  "ppt-studio",
  "doc-diff",
  "privacy-scrub",
  "doc-ocr",
  "doc-engine-convert",
] as const;

const TOOL_ID_SET = new Set<string>(ALL_TOOL_IDS);

export const DEFAULT_PINNED_TOOL_IDS: readonly ToolId[] = [
  "pdf-pages",
  "pdf-watermark-stamp",
  "pdf-compress",
  "excel-studio",
  "doc-ocr",
];

export const DEFAULT_SPACE_ALL_ID = "space-all";

export function isValidToolId(value: unknown): value is ToolId {
  return typeof value === "string" && TOOL_ID_SET.has(value);
}

const DEFAULT_SPACES_SEED: readonly ToolSpace[] = [
  {
    id: "space-all",
    name: "全部工坊",
    description: "全套 15 大本地离线文档、Office 与原生引擎工坊",
    icon: "layers",
    order: 0,
    isSystem: true,
    toolIds: [],
    createdAt: 1700000000000,
  },
  {
    id: "space-pdf",
    name: "PDF 工坊",
    description: "PDF 渲染、拆合重排、无损压缩、加解密、水印骑缝章与拼版转换",
    icon: "file-text",
    order: 1,
    isSystem: true,
    toolIds: [],
    createdAt: 1700000000001,
  },
  {
    id: "space-word",
    name: "Word 工坊",
    description: "Word 高保真预览、Markdown/HTML 双向转换与保图合并",
    icon: "book",
    order: 2,
    isSystem: true,
    toolIds: [],
    createdAt: 1700000000002,
  },
  {
    id: "space-excel",
    name: "表格工坊",
    description: "Excel/CSV 多表合并、按列拆表、去重清洗脱敏与解锁保护",
    icon: "file-spreadsheet",
    order: 3,
    isSystem: true,
    toolIds: [],
    createdAt: 1700000000003,
  },
  {
    id: "space-ppt-sec",
    name: "PPT 与安全",
    description: "PPT 瘦身与素材提取、合同差异比对与文档隐私复检抹除",
    icon: "shield-check",
    order: 4,
    isSystem: true,
    toolIds: [],
    createdAt: 1700000000004,
  },
  {
    id: "space-native",
    name: "本地引擎",
    description: "Mote 独家高权限引擎：PaddleOCR 离线识字、LibreOffice / Pandoc 批转与 Typst 实时排版",
    icon: "cpu",
    order: 5,
    isSystem: true,
    toolIds: [],
    createdAt: 1700000000005,
  },
];

export function createDefaultSpaces(): ToolSpace[] {
  return DEFAULT_SPACES_SEED.map((space) => ({ ...space, toolIds: [...space.toolIds] }));
}

export function normalizeImageDpi(raw: unknown): ImageExportDpi {
  if (raw === 144 || raw === 150) return 144;
  if (raw === 216 || raw === 200) return 216;
  if (raw === 300) return 300;
  return 144;
}

export function normalizeToolIdList(raw: unknown, fallback: readonly ToolId[] = []): ToolId[] {
  if (!Array.isArray(raw)) return [...fallback];
  const seen = new Set<ToolId>();
  const out: ToolId[] = [];
  for (const item of raw) {
    if (isValidToolId(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

export function normalizeSpaces(raw: unknown): ToolSpace[] {
  const defaults = createDefaultSpaces();
  if (!Array.isArray(raw) || raw.length === 0) return defaults;
  const normalized: ToolSpace[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Partial<ToolSpace>;
    if (typeof candidate.id !== "string" || !candidate.id.trim() || seenIds.has(candidate.id)) continue;
    seenIds.add(candidate.id);
    normalized.push({
      id: candidate.id,
      name: typeof candidate.name === "string" && candidate.name.trim() ? candidate.name.trim() : "自定义工具箱",
      description: typeof candidate.description === "string" ? candidate.description.trim() : "",
      icon: normalizeSpaceIcon(candidate.icon, "layers"),
      order: typeof candidate.order === "number" && Number.isFinite(candidate.order) ? candidate.order : normalized.length,
      isSystem: Boolean(candidate.isSystem),
      toolIds: normalizeToolIdList(candidate.toolIds, []),
      createdAt: typeof candidate.createdAt === "number" ? candidate.createdAt : Date.now(),
    });
  }
  for (const sys of defaults) {
    if (!seenIds.has(sys.id)) normalized.push(sys);
  }
  return normalized.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

let fileIdCounter = 0;

export function generateFileItemId(prefix = "mdoc"): string {
  fileIdCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${fileIdCounter.toString(36)}`;
}

export function createOfficeFileFromBytes(params: {
  name: string;
  bytes: Uint8Array;
  localPath?: string;
  sourceToolId?: ToolId | "local" | "launch";
  sourceLabel?: string;
  meta?: OfficeFileItem["meta"];
}): OfficeFileItem {
  const extension = getFileExtension(params.name);
  return {
    id: generateFileItemId(),
    name: params.name,
    extension,
    mimeType: getMimeTypeByExtension(extension),
    size: params.bytes.byteLength,
    bytes: params.bytes,
    localPath: params.localPath,
    sourceToolId: params.sourceToolId ?? "local",
    sourceLabel: params.sourceLabel,
    createdAt: Date.now(),
    meta: params.meta,
  };
}

export async function createOfficeFileFromNativeFile(
  file: File,
  sourceToolId: ToolId | "local" | "launch" = "local",
): Promise<OfficeFileItem> {
  const buf = await file.arrayBuffer();
  return createOfficeFileFromBytes({
    name: file.name,
    bytes: new Uint8Array(buf),
    sourceToolId,
  });
}
