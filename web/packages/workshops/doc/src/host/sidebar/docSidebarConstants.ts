import { ALL_TOOL_IDS, getToolById, isValidToolId, OFFICE_TOOLS, type ToolId } from "../../office/business";

export const MIN_DOC_SIDEBAR_WIDTH = 168;
export const MAX_DOC_SIDEBAR_WIDTH = 280;
export const DEFAULT_DOC_SIDEBAR_WIDTH = 192;
export const DOC_NARROW_VIEWPORT_PX = 1040;

export const ULTRA_COMPACT_BRAND_THRESHOLD_PX = 180;
export const COMPACT_SIDEBAR_THRESHOLD_PX = 184;
export const BRAND_COMPACT_THRESHOLD_PX = 204;

export type DocSidebarSpaceKey = "all" | "pdf" | "office" | "native";

export const DOC_SIDEBAR_SPACES: ReadonlyArray<{
  readonly key: DocSidebarSpaceKey;
  readonly label: string;
  readonly compactLabel: string;
  readonly title: string;
}> = [
  { key: "all", label: "全部", compactLabel: "全", title: "全部 15 大文档与 Office 工坊" },
  { key: "pdf", label: "PDF", compactLabel: "PDF", title: "PDF 页面、转换、压缩、加解密与拼版" },
  { key: "office", label: "办公", compactLabel: "办", title: "Word / Excel / PPT、差异比对与隐私体检" },
  { key: "native", label: "引擎", compactLabel: "引", title: "PaddleOCR 识字、万能互转与 Typst 排版" },
];

export const ALL_DOC_IMPORT_EXTENSIONS: readonly string[] = Array.from(
  new Set(OFFICE_TOOLS.flatMap((t) => t.acceptedExtensions)),
);

export function normalizeDocSidebarWidth(raw: unknown): number {
  const num = typeof raw === "number" ? raw : typeof raw === "string" ? Number.parseInt(raw, 10) : Number.NaN;
  if (!Number.isFinite(num)) return DEFAULT_DOC_SIDEBAR_WIDTH;
  return Math.min(MAX_DOC_SIDEBAR_WIDTH, Math.max(MIN_DOC_SIDEBAR_WIDTH, Math.round(num)));
}

export function normalizeDocSidebarSpace(raw: unknown): DocSidebarSpaceKey {
  if (raw === "pdf" || raw === "office" || raw === "native") return raw;
  return "all";
}

export function normalizeDocNavOrder(raw: unknown): ToolId[] {
  if (!Array.isArray(raw)) return [...ALL_TOOL_IDS];
  const seen = new Set<ToolId>();
  const out: ToolId[] = [];
  for (const item of raw) {
    if (isValidToolId(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  for (const id of ALL_TOOL_IDS) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}

export function filterDocToolIdsBySpace(
  orderedToolIds: readonly ToolId[],
  space: DocSidebarSpaceKey,
): ToolId[] {
  if (space === "all") return [...orderedToolIds];
  return orderedToolIds.filter((id) => {
    const tool = getToolById(id);
    if (space === "pdf") return tool.defaultSpaceId === "space-pdf";
    if (space === "native") return tool.defaultSpaceId === "space-native";
    return (
      tool.defaultSpaceId === "space-word" ||
      tool.defaultSpaceId === "space-excel" ||
      tool.defaultSpaceId === "space-ppt-sec"
    );
  });
}

export function reorderDocToolIdList(
  list: readonly ToolId[],
  draggedId: ToolId,
  targetId: ToolId,
  position: "before" | "after",
): ToolId[] {
  if (draggedId === targetId) return [...list];
  const next = list.filter((id) => id !== draggedId);
  const targetIdx = next.indexOf(targetId);
  if (targetIdx === -1) return [...list];
  const insertAt = position === "after" ? targetIdx + 1 : targetIdx;
  next.splice(insertAt, 0, draggedId);
  return next;
}
