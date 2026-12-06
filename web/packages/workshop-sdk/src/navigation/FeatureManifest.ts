import type React from "react";
import {
  classifyFileExt,
  registerSmartSniffRules,
  type LocalFileKind,
  type LocalFileRef,
  type SmartSniffRule,
} from "../foundation";

export type MainRouteId = string;

export const MainRouteIds = {
  toolbox: "toolbox",
  settings: "settings",
  engines: "engines",
} as const;

export interface RouteMeta {
  readonly id: MainRouteId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly phaseStatus: "live" | "roadmap";
  readonly engineCategory?: string;
  readonly keywords: readonly string[];
  readonly pinEligible: boolean;
  readonly fixedSelectable: boolean;
  readonly visibleInToolbox: boolean;
}

export interface DropActionSuggestion {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly targetRoute: MainRouteId;
  readonly subTab?: string;
  readonly engineId?: string;
  readonly badge: string;
}

export interface FileTrayTargetSuggestion {
  readonly route: MainRouteId;
  readonly subTab?: string;
  readonly label: string;
}

export interface FileKindCounts {
  readonly image: number;
  readonly doc: number;
  readonly media: number;
  readonly archive: number;
  readonly total: number;
}

export interface FeatureCommandEntry {
  readonly id: string;
  readonly label: string;
  readonly shortLabel?: string;
  readonly description: string;
  readonly category: string;
  readonly keywords: readonly string[];
  readonly targetRoute: MainRouteId;
  readonly subTab?: string;
}

export interface FeatureManifest {
  readonly id: MainRouteId;
  readonly route: RouteMeta;
  readonly defaultPinned?: boolean;
  readonly order?: number;
  readonly icon: React.ComponentType<{ readonly size?: number; readonly strokeWidth?: number }>;
  readonly renderPage: () => React.ReactNode;
  readonly extraViews?: Readonly<Record<string, () => React.ReactNode>>;
  readonly commandEntries?: readonly FeatureCommandEntry[];
  readonly matchDroppedFiles?: (
    fileNames: readonly string[],
    counts: FileKindCounts,
  ) => readonly DropActionSuggestion[];
  readonly matchFileTrayTargets?: (
    files: readonly LocalFileRef[],
    kinds: ReadonlySet<LocalFileKind>,
  ) => readonly FileTrayTargetSuggestion[];
  readonly smartSniffRules?: readonly SmartSniffRule[];
}

export const BuiltInToolboxRouteMeta: RouteMeta = {
  id: MainRouteIds.toolbox,
  label: "百宝箱",
  shortLabel: "百宝箱",
  description: "浏览、搜索全部本地工坊并自定义固定到侧边栏",
  phaseStatus: "live",
  keywords: ["toolbox", "all", "workshop", "pin", "百宝箱", "全部工坊", "侧边栏", "固定"],
  pinEligible: false,
  fixedSelectable: true,
  visibleInToolbox: false,
};

const manifestMap = new Map<MainRouteId, FeatureManifest>();
let orderedManifests: FeatureManifest[] = [];

/**
 * 在应用装配根（desktop-app）或单测中注册全部功能模块清单。
 * 重复注册同 ID 清单时原地替换，按 order 升序保持稳定展示顺序。
 */
export function registerFeatureManifests(manifests: readonly FeatureManifest[]): void {
  for (const manifest of manifests) {
    manifestMap.set(manifest.id, manifest);
    if (manifest.smartSniffRules && manifest.smartSniffRules.length > 0) {
      registerSmartSniffRules(manifest.smartSniffRules);
    }
  }
  orderedManifests = Array.from(manifestMap.values()).sort(
    (a, b) => (a.order ?? 100) - (b.order ?? 100),
  );
}

export function clearFeatureManifests(): void {
  manifestMap.clear();
  orderedManifests = [];
}

export function getRegisteredFeatureManifests(): readonly FeatureManifest[] {
  return orderedManifests;
}

export function getRegisteredFeatureManifest(id: string | null | undefined): FeatureManifest | undefined {
  if (!id) return undefined;
  return manifestMap.get(id.trim());
}

export function getRegisteredRoutes(): readonly RouteMeta[] {
  const routes: RouteMeta[] = [];
  let toolboxInserted = false;
  for (const m of orderedManifests) {
    if (m.id === MainRouteIds.settings && !toolboxInserted) {
      routes.push(BuiltInToolboxRouteMeta);
      toolboxInserted = true;
    }
    routes.push(m.route);
  }
  if (!toolboxInserted) {
    routes.push(BuiltInToolboxRouteMeta);
  }
  return routes;
}

export function getDefaultPinnedRouteIds(): readonly MainRouteId[] {
  return orderedManifests
    .filter((m) => m.route.pinEligible && m.defaultPinned !== false)
    .map((m) => m.id);
}

export function getDefaultHomeRouteId(): MainRouteId {
  const firstPinned = getDefaultPinnedRouteIds()[0];
  return firstPinned ?? MainRouteIds.toolbox;
}

export function getRegisteredCommandEntries(): readonly FeatureCommandEntry[] {
  const out: FeatureCommandEntry[] = [];
  for (const m of orderedManifests) {
    if (m.commandEntries && m.commandEntries.length > 0) {
      out.push(...m.commandEntries);
    }
  }
  return out;
}

export function getRegisteredRouteRenderers(): Record<MainRouteId, () => React.ReactNode> {
  const map: Record<MainRouteId, () => React.ReactNode> = {};
  for (const m of orderedManifests) {
    map[m.id] = m.renderPage;
  }
  return map;
}

export function getRegisteredExtraView(viewKey: string | null | undefined): (() => React.ReactNode) | null {
  if (!viewKey) return null;
  for (const m of orderedManifests) {
    const renderer = m.extraViews?.[viewKey];
    if (renderer) return renderer;
  }
  return null;
}

/**
 * 汇总已注册工坊的拖拽投递规则，零硬编码分析拖入的任意文件组合。
 */
export function analyzeDroppedFiles(fileNames: readonly string[]): {
  readonly total: number;
  readonly summary: string;
  readonly suggestions: readonly DropActionSuggestion[];
} {
  let image = 0;
  let doc = 0;
  let media = 0;
  let archive = 0;

  for (const name of fileNames) {
    const kind = classifyFileExt(name);
    if (kind === "image") image += 1;
    else if (kind === "pdf" || kind === "office") doc += 1;
    else if (kind === "video" || kind === "audio") media += 1;
    else if (kind === "archive") archive += 1;
  }

  const counts: FileKindCounts = { image, doc, media, archive, total: fileNames.length };
  const suggestions: DropActionSuggestion[] = [];
  for (const m of orderedManifests) {
    if (m.matchDroppedFiles) {
      suggestions.push(...m.matchDroppedFiles(fileNames, counts));
    }
  }

  const parts: string[] = [];
  if (image > 0) parts.push(`${image} 张图片`);
  if (doc > 0) parts.push(`${doc} 份文档`);
  if (media > 0) parts.push(`${media} 个音视频`);
  if (archive > 0) parts.push(`${archive} 个归档`);
  const summary = parts.length > 0 ? parts.join(" · ") : `${fileNames.length} 个本地文件`;

  return { total: fileNames.length, summary, suggestions };
}

/**
 * 汇总已注册工坊的文件暂存箱接力目标。
 */
export function getFileTrayTargets(files: readonly LocalFileRef[]): readonly FileTrayTargetSuggestion[] {
  const kinds = new Set<LocalFileKind>(files.map((f) => classifyFileExt(f.ext || f.name)));
  const out: FileTrayTargetSuggestion[] = [];
  for (const m of orderedManifests) {
    if (m.matchFileTrayTargets) {
      out.push(...m.matchFileTrayTargets(files, kinds));
    }
  }
  return out;
}
