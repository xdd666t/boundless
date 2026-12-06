export type DiffGranularity = 'line' | 'word-cjk';

export type DiffViewMode = 'split' | 'unified';

export interface DiffOptions {
  granularity: DiffGranularity;
  ignoreWhitespace: boolean;
  ignoreCase: boolean;
  ignorePunctuation: boolean;
  onlyChanged: boolean;
}

export interface DiffSegment {
  kind: 'equal' | 'add' | 'remove';
  text: string;
  changeIndex?: number;
}

export interface DiffInlineSpan {
  kind: 'equal' | 'add' | 'remove';
  text: string;
}

export interface DiffRowPair {
  id: string;
  leftLineNo?: number;
  rightLineNo?: number;
  leftText: string;
  rightText: string;
  leftSpans?: DiffInlineSpan[];
  rightSpans?: DiffInlineSpan[];
  kind: 'equal' | 'add' | 'remove' | 'modify';
  changeIndex?: number;
  hasNumericChange?: boolean;
}

export interface DiffComputationResult {
  segments: DiffSegment[];
  rows: DiffRowPair[];
  addedCount: number;
  removedCount: number;
  rowChangeCount: number;
  segmentChangeCount: number;
  numericChangeIndices: number[];
  totalChanges: number;
  similarityPct: number;
}

export type FoldedDiffRowItem =
  | { type: 'row'; row: DiffRowPair }
  | { type: 'fold'; id: string; count: number };

export type FoldedUnifiedItem =
  | { type: 'segment'; segment: DiffSegment; key: string }
  | { type: 'fold'; id: string; charCount: number; fullText: string };

export const DEFAULT_DIFF_OPTIONS: DiffOptions = {
  granularity: 'word-cjk',
  ignoreWhitespace: false,
  ignoreCase: false,
  ignorePunctuation: false,
  onlyChanged: false,
};
