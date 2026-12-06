import React, { useEffect, useState } from 'react';
import { Check, Copy, Table2 } from 'lucide-react';
import { createOfficeFileFromBytes, OutputActionBar, type OfficeFileItem, type ToolId } from '../../../business';
import { usePlatform } from '../../../shared/platform';
import { ToggleSwitch } from '../../../shared/ui';
import { cn, stripFileExtension } from '../../../shared/utils';
import { exportSheetFormatAsync } from '../services/excelTableParser';
import type { ExcelConvertTarget, ParsedTableSheet } from '../types';

const PREVIEW_CHAR_LIMIT = 12_000;

export interface ExcelConvertTabProps {
  sourceName: string;
  activeSheet: ParsedTableSheet;
  target?: ExcelConvertTarget;
  withBom?: boolean;
  onChangeTarget?: (target: ExcelConvertTarget) => void;
  onChangeWithBom?: (next: boolean) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory: (entry: { toolId: ToolId; toolName: string; inputNames: string[]; outputNames: string[]; summary: string; status: 'success' | 'error' }) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const ExcelConvertTab: React.FC<ExcelConvertTabProps> = ({
  sourceName,
  activeSheet,
  target: controlledTarget,
  withBom: controlledWithBom,
  onChangeTarget,
  onChangeWithBom,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const bridge = usePlatform();
  const [localTarget, setLocalTarget] = useState<ExcelConvertTarget>('csv');
  const [localWithBom, setLocalWithBom] = useState(true);
  const target = controlledTarget ?? localTarget;
  const setTarget = onChangeTarget ?? setLocalTarget;
  const withBom = controlledWithBom ?? localWithBom;
  const setWithBom = onChangeWithBom ?? setLocalWithBom;
  const [previewText, setPreviewText] = useState('');
  const [outputFile, setOutputFile] = useState<OfficeFileItem | null>(null);
  const [copiedMode, setCopiedMode] = useState<'text' | 'tsv' | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const base = stripFileExtension(sourceName);
    const ext = target === 'markdown' ? 'md' : target;
    void exportSheetFormatAsync({
      sheet: activeSheet,
      target,
      includeUtf8Bom: withBom,
      signal: controller.signal,
    })
      .then((res) => {
        if (cancelled) return;
        setPreviewText(res.text);
        setOutputFile(
          createOfficeFileFromBytes({
            name: `${base}.${ext}`,
            bytes: res.bytes,
            sourceLabel: target === 'xlsx' ? 'Excel 工坊' : 'Excel 格式转换',
          })
        );
      })
      .catch(() => {
        // Ignore aborted conversion
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeSheet, target, withBom, sourceName]);

  const handleCopyText = async () => {
    try {
      await bridge.copyText(previewText);
      setCopiedMode('text');
      onToast('已复制完整转换文本到剪贴板', 'success');
      setTimeout(() => setCopiedMode((cur) => (cur === 'text' ? null : cur)), 1600);
    } catch {
      onToast('无法访问剪贴板，请直接导出文件', 'warning');
    }
  };

  const handleCopyTsv = async () => {
    try {
      const { text } = await exportSheetFormatAsync({ sheet: activeSheet, target: 'tsv' });
      await bridge.copyText(text);
      setCopiedMode('tsv');
      onToast('已复制制表符表格，可直接粘贴至 Excel / 飞书 / WPS', 'success');
      setTimeout(() => setCopiedMode((cur) => (cur === 'tsv' ? null : cur)), 1600);
    } catch {
      onToast('无法访问剪贴板，请直接导出文件', 'warning');
    }
  };

  const isTruncated = previewText.length > PREVIEW_CHAR_LIMIT;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            { id: 'csv', label: 'CSV 表格' },
            { id: 'xlsx', label: 'Excel (.xlsx)' },
            { id: 'json', label: 'JSON 对象数组' },
            { id: 'markdown', label: 'Markdown 表格' },
          ] as const).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTarget(item.id)}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-2xs font-semibold transition',
                target === item.id ? 'border-accent bg-accent text-accent-contrast' : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="truncate font-mono text-2xs text-ink-subtle" title={activeSheet.name}>
          {activeSheet.name} · {activeSheet.headers.length} 列 × {activeSheet.rows.length} 行
        </span>
      </div>

      {target === 'csv' && (
        <ToggleSwitch
          checked={withBom}
          onChange={setWithBom}
          label="防 Windows Excel 打开中文乱码（自动添加编码标记）"
          description="强烈推荐开启，双击即可用 Excel 正常显示所有中文表头与数据"
        />
      )}

      <div className="space-y-2 rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-2xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-ink">实时输出预览</span>
            {isTruncated && (
              <span className="rounded bg-amber-500/10 px-2 py-0.5 text-3xs font-medium text-amber-700 dark:text-amber-300">
                仅预览前 12,000 字，导出文件含完整数据（共 {previewText.length.toLocaleString()} 字）
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => void handleCopyTsv()} className="om-btn-secondary px-2.5 py-1 text-2xs">
              {copiedMode === 'tsv' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Table2 className="h-3.5 w-3.5 text-accent-ink" />}
              {copiedMode === 'tsv' ? '已复制表格' : '复制为表格（贴 Excel/飞书）'}
            </button>
            {target !== 'xlsx' && (
              <button type="button" onClick={() => void handleCopyText()} className="om-btn-secondary px-2.5 py-1 text-2xs">
                {copiedMode === 'text' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedMode === 'text' ? '已复制' : '一键复制'}
              </button>
            )}
          </div>
        </div>
        <textarea
          readOnly
          value={previewText.slice(0, PREVIEW_CHAR_LIMIT)}
          className="h-52 w-full resize-y rounded-xl border border-line bg-sidebar/40 p-3 font-mono text-2xs text-ink focus:outline-none"
        />
      </div>

      {outputFile && (
        <OutputActionBar
          outputs={[outputFile]}
          passivePreview
          currentToolId="excel-studio"
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => {
            onRecordHistory({
              toolId: 'excel-studio',
              toolName: 'Excel / CSV 数据工坊',
              inputNames: [sourceName],
              outputNames: [outputFile.name],
              summary: `工作表「${activeSheet.name}」转为 ${target.toUpperCase()}（${activeSheet.rows.length} 行）`,
              status: 'success',
            });
            onToast(msg, 'success');
          }}
        />
      )}
    </div>
  );
};
