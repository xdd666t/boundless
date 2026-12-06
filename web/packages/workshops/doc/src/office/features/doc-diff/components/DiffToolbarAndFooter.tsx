import React from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  FileCode2,
  Table2,
  X,
} from 'lucide-react';
import { OutputActionBar, type OfficeFileItem, type ToolId } from '../../../business';
import { ToggleSwitch } from '../../../shared/ui';
import { cn } from '../../../shared/utils';
import type { DiffComputationResult, DiffOptions } from '../types';

export const DiffOptionsBar: React.FC<{
  options: DiffOptions;
  onPatch: (patch: Partial<DiffOptions>) => void;
}> = ({ options, onPatch }) => (
  <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface p-2.5">
    <div className="flex items-center gap-1 rounded-lg border border-line bg-sidebar/50 p-0.5">
      {([{ id: 'word-cjk', label: '按词·中文字精准' }, { id: 'line', label: '按行对比' }] as const).map((g) => (
        <button
          key={g.id}
          type="button"
          onClick={() => onPatch({ granularity: g.id })}
          className={cn(
            'rounded-md px-2.5 py-1 text-2xs font-semibold',
            options.granularity === g.id ? 'bg-accent text-accent-contrast' : 'text-ink-muted'
          )}
        >
          {g.label}
        </button>
      ))}
    </div>
    <ToggleSwitch checked={options.ignoreWhitespace} onChange={(ignoreWhitespace) => onPatch({ ignoreWhitespace })} label="忽略空白" className="py-1" />
    <ToggleSwitch checked={options.ignoreCase} onChange={(ignoreCase) => onPatch({ ignoreCase })} label="忽略大小写" className="py-1" />
    <ToggleSwitch checked={options.ignorePunctuation} onChange={(ignorePunctuation) => onPatch({ ignorePunctuation })} label="忽略全半角标点" className="py-1" />
    <ToggleSwitch checked={options.onlyChanged} onChange={(onlyChanged) => onPatch({ onlyChanged })} label="仅看差异段落" className="py-1" />
  </div>
);

export const CollapsedDocPairBar: React.FC<{
  nameA: string;
  nameB: string;
  onSwap: () => void;
  onClearA: () => void;
  onClearB: () => void;
  onExpand: () => void;
}> = ({ nameA, nameB, onSwap, onClearA, onClearB, onExpand }) => (
  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs">
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      <span className="inline-flex max-w-[240px] items-center gap-1 rounded-lg bg-rose-500/10 px-2 py-0.5 text-2xs text-rose-700 dark:text-rose-300">
        <strong className="shrink-0">A:</strong>
        <span className="truncate font-medium" title={nameA}>{nameA}</span>
        <button type="button" onClick={onClearA} aria-label="清除基准文档 A" className="shrink-0 opacity-70 hover:opacity-100">
          <X className="h-3 w-3" />
        </button>
      </span>
      <button type="button" onClick={onSwap} title="一键对调 A / B" aria-label="一键对调 A / B" className="om-icon-btn h-6 w-6 shrink-0">
        <ArrowLeftRight className="h-3.5 w-3.5" />
      </button>
      <span className="inline-flex max-w-[240px] items-center gap-1 rounded-lg bg-emerald-500/10 px-2 py-0.5 text-2xs text-emerald-700 dark:text-emerald-300">
        <strong className="shrink-0">B:</strong>
        <span className="truncate font-medium" title={nameB}>{nameB}</span>
        <button type="button" onClick={onClearB} aria-label="清除对比文档 B" className="shrink-0 opacity-70 hover:opacity-100">
          <X className="h-3 w-3" />
        </button>
      </span>
    </div>
    <button type="button" onClick={onExpand} className="om-btn-secondary shrink-0 px-2.5 py-1 text-2xs">
      <ChevronDown className="h-3.5 w-3.5" />
      展开替换/粘贴
    </button>
  </div>
);

export const DiffStatsNavBar: React.FC<{
  result: DiffComputationResult;
  onlyNumeric: boolean;
  displayNavPosition: number;
  navigableCount: number;
  onJumpNumeric: () => void;
  onToggleOnlyNumeric: () => void;
  onStep: (delta: -1 | 1) => void;
}> = ({
  result,
  onlyNumeric,
  displayNavPosition,
  navigableCount,
  onJumpNumeric,
  onToggleOnlyNumeric,
  onStep,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-sidebar/50 px-3.5 py-2 text-xs">
    <div className="flex flex-wrap items-center gap-1.5 font-mono text-2xs">
      <span className="rounded bg-accent-soft px-2 py-0.5 font-bold text-accent-ink">相似度 {result.similarityPct}%</span>
      <span className="rounded bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">新增 +{result.addedCount}</span>
      <span className="rounded bg-rose-500/10 px-2 py-0.5 font-semibold text-rose-700 dark:text-rose-300">删除 -{result.removedCount}</span>
      {result.numericChangeIndices.length > 0 && (
        <div className="inline-flex items-center gap-1 font-sans">
          <button
            type="button"
            onClick={onJumpNumeric}
            title="点击循环直跳金额/数字/日期变动条款"
            className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-2xs font-bold text-amber-800 transition hover:bg-amber-500/25 dark:text-amber-200"
          >
            <AlertTriangle className="h-3 w-3 shrink-0" />
            含 {result.numericChangeIndices.length} 处金额/数字/日期变动
          </button>
          <button
            type="button"
            aria-pressed={onlyNumeric}
            onClick={onToggleOnlyNumeric}
            className={cn(
              'rounded border px-1.5 py-0.5 text-3xs font-semibold transition',
              onlyNumeric
                ? 'border-amber-500 bg-amber-500 text-white'
                : 'border-amber-500/35 text-amber-800 hover:bg-amber-500/10 dark:text-amber-200'
            )}
          >
            仅看高危
          </button>
        </div>
      )}
    </div>
    <div className="flex items-center gap-1.5">
      <span className="font-mono text-2xs text-ink-subtle tabular-nums">
        第 {displayNavPosition} / {navigableCount} 处
      </span>
      <button type="button" disabled={navigableCount === 0} onClick={() => onStep(-1)} className="om-btn-secondary px-2 py-1 text-2xs disabled:opacity-40">
        <ArrowUp className="h-3 w-3" />上一处
      </button>
      <button type="button" disabled={navigableCount === 0} onClick={() => onStep(1)} className="om-btn-secondary px-2 py-1 text-2xs disabled:opacity-40">
        <ArrowDown className="h-3 w-3" />下一处
      </button>
    </div>
  </div>
);

export const DiffBottomActionBar: React.FC<{
  htmlFile: OfficeFileItem;
  mdFile: OfficeFileItem;
  copiedKey: 'table' | 'md' | null;
  onDownloadHtml: () => void;
  onCopyTable: () => void;
  onCopyMd: () => void;
  onSaveToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onSaved: (msg: string) => void;
}> = ({
  htmlFile,
  mdFile,
  copiedKey,
  onDownloadHtml,
  onCopyTable,
  onCopyMd,
  onSaveToTray,
  onRelayToTool,
  onSaved,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2 shadow-soft">
    <div className="flex flex-wrap items-center gap-1.5">
      <button type="button" onClick={onDownloadHtml} className="om-btn-primary px-3 py-1.5 text-xs">
        <FileCode2 className="h-3.5 w-3.5" />
        下载 HTML 报告
      </button>
      <button type="button" onClick={onCopyTable} className="om-btn-secondary px-2.5 py-1.5 text-xs">
        {copiedKey === 'table' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Table2 className="h-3.5 w-3.5 text-accent-ink" />}
        {copiedKey === 'table' ? '已复制对照表' : '复制变更对照表'}
      </button>
      <button type="button" onClick={onCopyMd} className="om-btn-secondary px-2.5 py-1.5 text-xs">
        {copiedKey === 'md' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
        {copiedKey === 'md' ? '已复制 Markdown' : '复制 Markdown'}
      </button>
    </div>
    <OutputActionBar
      outputs={[htmlFile, mdFile]}
      passivePreview
      currentToolId="doc-diff"
      recommendedToolIds={['word-studio']}
      zipFileName="doc-diff-reports.zip"
      onSaveToTray={onSaveToTray}
      onRelayToTool={onRelayToTool}
      onSaved={onSaved}
      className="border-0 bg-transparent p-0 shadow-none"
    />
  </div>
);
