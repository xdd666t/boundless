import type { OfficeFileItem } from '../../business';

export type SplitMode = 'selected' | 'ranges' | 'chunk' | 'odd-even' | 'single';

export interface LoadedPdfSource {
  sourceId: string;
  file: OfficeFileItem;
  pageCount: number;
  colorIndex: number;
}

export interface PageCardItem {
  uid: string;
  kind: 'source' | 'blank';
  sourceId: string | null;
  sourcePageIndex: number; // 0-based page index inside source PDF
  rotation: 0 | 90 | 180 | 270;
  selected: boolean;
  thumbUrl: string | null;
}

export interface SplitExportConfig {
  mode: SplitMode;
  rangeText: string;
  chunkSize: number;
}

export interface SplitPreviewGroup {
  index: number;
  label: string;
  pageNumbers: number[];
  colorIndex: number;
}

export interface SplitPreviewPageTag {
  groupIndex: number;
  label: string;
  colorIndex: number;
}

export interface SplitPreviewResult {
  groups: SplitPreviewGroup[];
  pageGroupMap: Map<number, SplitPreviewPageTag>;
  includedCount: number;
  excludedCount: number;
  error: string | null;
  summaryText: string;
}

export const SOURCE_BADGE_STYLES: readonly string[] = [
  'bg-blue-500/15 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200 border-blue-500/35',
  'bg-emerald-500/15 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200 border-emerald-500/35',
  'bg-amber-500/15 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200 border-amber-500/35',
  'bg-rose-500/15 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200 border-rose-500/35',
  'bg-purple-500/15 text-purple-800 dark:bg-purple-500/20 dark:text-purple-200 border-purple-500/35',
  'bg-cyan-500/15 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-200 border-cyan-500/35',
] as const;

export const SPLIT_GROUP_BADGE_STYLES: readonly string[] = [
  'bg-indigo-500/15 text-indigo-800 dark:bg-indigo-500/25 dark:text-indigo-200 border-indigo-500/35',
  'bg-teal-500/15 text-teal-800 dark:bg-teal-500/25 dark:text-teal-200 border-teal-500/35',
  'bg-orange-500/15 text-orange-800 dark:bg-orange-500/25 dark:text-orange-200 border-orange-500/35',
  'bg-fuchsia-500/15 text-fuchsia-800 dark:bg-fuchsia-500/25 dark:text-fuchsia-200 border-fuchsia-500/35',
  'bg-sky-500/15 text-sky-800 dark:bg-sky-500/25 dark:text-sky-200 border-sky-500/35',
  'bg-lime-500/15 text-lime-800 dark:bg-lime-500/25 dark:text-lime-200 border-lime-500/35',
] as const;
