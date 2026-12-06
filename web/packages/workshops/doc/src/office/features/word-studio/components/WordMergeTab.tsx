import React, { useState } from 'react';
import { ArrowDownAZ, Eye, FileText, GripVertical, Merge, Trash2 } from 'lucide-react';
import { FileDropZone, formatRejectedFilesNotice, OutputActionBar, type OfficeFileItem, type ToolId } from '../../../business';
import { getDropIndicatorClass, useListDragReorder, useTwoStepConfirm } from '../../../shared/hooks';
import { ToggleSwitch } from '../../../shared/ui';
import { cn, formatFileSize } from '../../../shared/utils';
import { mergeDocxFilesWithReport } from '../services/wordStudioEngine';
import type { WordStylePreset } from '../types';

const MERGE_PRESETS: Array<{ id: WordStylePreset; label: string }> = [
  { id: 'modern', label: '现代简约' },
  { id: 'official', label: '公文标准' },
  { id: 'academic', label: '学术报告' },
];

export interface WordMergeTabProps {
  files: readonly OfficeFileItem[];
  trayFiles: readonly OfficeFileItem[];
  preset?: WordStylePreset;
  onChangePreset?: (next: WordStylePreset) => void;
  onAddFiles: (files: readonly OfficeFileItem[]) => void;
  onReorderFiles: (fromIdx: number, toIdx: number) => void;
  onSortFilesNaturally: () => void;
  onRemoveFile: (id: string) => void;
  onClearFiles: () => void;
  onPreviewDocx?: (file: OfficeFileItem) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory: (entry: { toolId: ToolId; toolName: string; inputNames: string[]; outputNames: string[]; summary: string; status: 'success' | 'error' }) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const WordMergeTab: React.FC<WordMergeTabProps> = ({
  files,
  trayFiles,
  preset: controlledPreset,
  onChangePreset,
  onAddFiles,
  onReorderFiles,
  onSortFilesNaturally,
  onRemoveFile,
  onClearFiles,
  onPreviewDocx,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [localPreset, setLocalPreset] = useState<WordStylePreset>('modern');
  const preset = controlledPreset ?? localPreset;
  const setPreset = onChangePreset ?? setLocalPreset;
  const [outputName, setOutputName] = useState('');
  const [insertPageBreak, setInsertPageBreak] = useState(true);
  const [insertFileHeading, setInsertFileHeading] = useState(true);
  const [merging, setMerging] = useState(false);
  const [outputFile, setOutputFile] = useState<OfficeFileItem | null>(null);
  const clearConfirm = useTwoStepConfirm(files.length);

  const dnd = useListDragReorder({
    itemCount: files.length,
    axis: 'vertical',
    disabled: merging,
    mimeType: 'application/x-om-word-merge-idx',
    onReorder: (from, to) => {
      onReorderFiles(from, to);
      setOutputFile(null);
    },
  });

  const handleMerge = async () => {
    if (files.length < 2 || merging) return;
    setMerging(true);
    setOutputFile(null);
    try {
      const outcome = await mergeDocxFilesWithReport({
        files,
        insertPageBreak,
        insertFileHeading,
        preset,
        outputFileName: outputName,
      });
      setOutputFile(outcome.file);
      onRecordHistory({
        toolId: 'word-studio',
        toolName: 'Word 文档工坊',
        inputNames: files.map((f) => f.name),
        outputNames: [outcome.file.name],
        summary: `合并 ${outcome.mergedCount} 份 Word 文档（${MERGE_PRESETS.find((p) => p.id === preset)?.label}）`,
        status: 'success',
      });
      if (outcome.skippedFiles.length > 0) {
        const names = outcome.skippedFiles.map((s) => s.fileName).join('、');
        onToast(`已合并 ${outcome.mergedCount} 份有效文档，自动跳过损坏文件：${names}`, 'warning');
      } else {
        onToast(`已将 ${outcome.mergedCount} 份 Word 合并为 ${outcome.file.name}`, 'success');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Word 合并失败', 'error');
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="space-y-3">
      <FileDropZone
        compact={files.length > 0}
        acceptedExtensions={['docx']}
        multiple
        trayFiles={trayFiles}
        onFilesSelected={(incoming) => {
          if (merging) return;
          onAddFiles(incoming);
          setOutputFile(null);
        }}
        onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('.docx', names), 'warning')}
        title="批量拖入 2 份及以上 .docx 文档进行一键合并"
        subtitle="支持拖拽调序 · 统一版式消除样式冲突 · 自动识别隔离损坏文档"
      />

      {files.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
            <span className="text-xs font-semibold text-ink">
              合并顺序（共 {files.length} 份 · 拖拽行调序）
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={merging || files.length <= 1}
                onClick={() => { onSortFilesNaturally(); setOutputFile(null); }}
                className="om-btn-secondary px-2 py-1 text-3xs"
              >
                <ArrowDownAZ className="h-3 w-3 text-accent-ink" />
                自然排序
              </button>
              <button
                type="button"
                disabled={merging}
                onClick={() => clearConfirm.trigger(() => { onClearFiles(); setOutputFile(null); })}
                className={cn(
                  'rounded-md px-2 py-1 text-2xs font-medium transition disabled:opacity-45',
                  clearConfirm.confirming ? 'bg-danger text-white' : 'text-ink-subtle hover:text-rose-500'
                )}
              >
                {clearConfirm.confirming ? '确认清空?' : '清空队列'}
              </button>
            </div>
          </div>
          <div className="divide-y divide-line">
            {files.map((file, idx) => (
              <div
                key={file.id}
                tabIndex={0}
                title="拖拽调整合并顺序，或聚焦后按 Alt+↑/↓ 微调"
                {...dnd.getItemProps(idx)}
                className={cn(
                  'relative flex items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-surface-hover/40 focus:outline-none focus-visible:bg-accent-soft/40',
                  files.length > 1 && !merging && 'cursor-grab active:cursor-grabbing',
                  dnd.draggingIndex === idx && 'opacity-45',
                  getDropIndicatorClass('vertical', dnd.getDropPosition(idx))
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <GripVertical className="h-3.5 w-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />
                  <span className="w-5 font-mono text-3xs text-ink-subtle tabular-nums">{idx + 1}.</span>
                  <FileText className="h-4 w-4 shrink-0 text-accent-ink" />
                  <span className="truncate text-xs font-medium text-ink" title={file.name}>
                    {file.name}
                  </span>
                  <span className="shrink-0 font-mono text-3xs text-ink-subtle tabular-nums">
                    {formatFileSize(file.size)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={merging}
                  onClick={() => { onRemoveFile(file.id); setOutputFile(null); }}
                  className="om-icon-btn h-6 w-6 text-ink-subtle hover:text-rose-500 disabled:opacity-40"
                  aria-label={`移除 ${file.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2.5 rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-2xs font-semibold text-ink">统一排版预设：</span>
            {MERGE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={merging}
                onClick={() => { setPreset(p.id); setOutputFile(null); }}
                className={cn(
                  'whitespace-nowrap rounded-lg border px-2.5 py-1 text-2xs font-semibold transition disabled:opacity-50',
                  preset === p.id ? 'border-accent bg-accent text-accent-contrast' : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
                )}
              >
                {p.label}
              </button>
            ))}
            <span className="text-3xs text-ink-subtle">自动消除多文档样式冲突并统一版式</span>
          </div>
          <input
            type="text"
            aria-label="合并输出文件名"
            disabled={merging}
            value={outputName}
            onChange={(e) => { setOutputName(e.target.value); setOutputFile(null); }}
            placeholder="输出文件名（默认：合并文档_N份）"
            className="om-input max-w-[220px] py-1 text-xs"
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <ToggleSwitch checked={insertPageBreak} disabled={merging} onChange={(v) => { setInsertPageBreak(v); setOutputFile(null); }} label="文档间自动插入分页符" description="每份原文档另起新页" />
          <ToggleSwitch checked={insertFileHeading} disabled={merging} onChange={(v) => { setInsertFileHeading(v); setOutputFile(null); }} label="插入原文件名标题分隔" description="自动将文件名设为一级标题" />
        </div>
      </div>

      <div className="flex justify-end">
        <button type="button" disabled={files.length < 2 || merging} onClick={() => void handleMerge()} className="om-btn-primary px-5 py-2 text-xs">
          <Merge className="h-3.5 w-3.5" />
          {merging ? '正在合并 Word...' : `开始合并（${files.length} 份）`}
        </button>
      </div>

      {outputFile && (
        <div className="flex flex-wrap items-center gap-2">
          <OutputActionBar
            outputs={[outputFile]}
            currentToolId="word-studio"
            onSaveToTray={onAddToTray}
            onRelayToTool={onRelayToTool}
            onSaved={(msg) => onToast(msg, 'success')}
            className="flex-1"
          />
          {onPreviewDocx && (
            <button type="button" onClick={() => onPreviewDocx(outputFile)} className="om-btn-secondary shrink-0 px-3 py-2 text-xs">
              <Eye className="h-3.5 w-3.5 text-accent-ink" />
              立即预览
            </button>
          )}
        </div>
      )}
    </div>
  );
};
