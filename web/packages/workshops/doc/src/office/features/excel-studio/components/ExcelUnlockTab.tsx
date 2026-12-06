import React, { useEffect, useState } from 'react';
import { AlertTriangle, Lock, ShieldCheck, Unlock } from 'lucide-react';
import { OutputActionBar, type OfficeFileItem, type ToolId } from '../../../business';
import { classifyExcelError } from '../services/excelTableParser';
import { inspectXlsxProtections, unlockXlsxProtections } from '../services/excelUnlockEngine';
import type { SheetProtectionReport } from '../types';

export interface ExcelUnlockTabProps {
  sourceFile: OfficeFileItem;
  onClearFile?: () => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory: (entry: { toolId: ToolId; toolName: string; inputNames: string[]; outputNames: string[]; summary: string; status: 'success' | 'error' }) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const ExcelUnlockTab: React.FC<ExcelUnlockTabProps> = ({
  sourceFile,
  onClearFile,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [scanning, setScanning] = useState(sourceFile.extension === 'xlsx');
  const [scanError, setScanError] = useState<string | null>(null);
  const [report, setReport] = useState<SheetProtectionReport | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [outputFile, setOutputFile] = useState<OfficeFileItem | null>(null);

  useEffect(() => {
    setOutputFile(null);
    setScanError(null);
    setReport(null);
    if (sourceFile.extension !== 'xlsx') {
      setScanning(false);
      return;
    }
    let cancelled = false;
    setScanning(true);
    void inspectXlsxProtections(sourceFile.bytes, sourceFile.name)
      .then((rep) => {
        if (!cancelled) {
          setReport(rep);
          setScanning(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const msg = classifyExcelError(err, sourceFile.name, sourceFile.bytes);
          setScanError(msg);
          setScanning(false);
          onToast(msg, 'error');
        }
      });
    return () => { cancelled = true; };
  }, [sourceFile, onToast]);

  if (sourceFile.extension !== 'xlsx') {
    return (
      <div className="rounded-2xl border border-line bg-sidebar/50 p-6 text-center text-xs text-ink-muted">
        当前载入文件为 .{sourceFile.extension.toUpperCase()}，解除工作表只读保护仅适用于 .xlsx 工作簿。
      </div>
    );
  }

  if (scanError) {
    return (
      <section role="alert" className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-danger/35 bg-danger/5 px-6 py-7 text-center">
        <AlertTriangle className="h-8 w-8 text-danger" />
        <div className="space-y-1">
          <h2 className="text-sm font-bold text-ink">无法扫描当前工作簿保护信息</h2>
          <p className="max-w-md text-xs text-ink-muted">{scanError}</p>
        </div>
        {onClearFile && (
          <button type="button" onClick={onClearFile} className="om-btn-secondary px-3.5 py-1.5 text-xs">
            清除并重选表格
          </button>
        )}
      </section>
    );
  }

  const totalLocks = (report?.workbookProtected ? 1 : 0) + (report?.protectedSheets.length ?? 0);

  const handleUnlock = async () => {
    if (unlocking) return;
    setUnlocking(true);
    try {
      const res = await unlockXlsxProtections(sourceFile.bytes, sourceFile.name);
      setOutputFile(res.outputFile);
      onRecordHistory({
        toolId: 'excel-studio',
        toolName: 'Excel / CSV 数据工坊',
        inputNames: [sourceFile.name],
        outputNames: [res.outputFile.name],
        summary: `已移除 ${res.removedCount} 处工作簿/工作表编辑保护`,
        status: 'success',
      });
      onToast(`成功移除 ${res.removedCount} 处只读保护，原有公式与样式 100% 保留！`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '解除保护失败', 'error');
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="space-y-3.5">
      <div className="rounded-2xl border border-line bg-surface p-4">
        {scanning ? (
          <div className="text-xs text-ink-subtle">正在检测工作簿与工作表编辑保护...</div>
        ) : totalLocks === 0 ? (
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="h-4 w-4" />
            未检测到工作簿或工作表只读编辑保护，可直接编辑！
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-300">
              <Lock className="h-4 w-4" />
              检测到 {totalLocks} 处只读编辑保护
            </div>
            <div className="flex flex-wrap gap-1.5">
              {report?.workbookProtected && (
                <span className="rounded-lg bg-amber-500/10 px-2.5 py-1 text-2xs font-medium text-amber-700 dark:text-amber-300">
                  工作簿结构保护（禁止增删或重命名工作表）
                </span>
              )}
              {report?.protectedSheets.map((s) => (
                <span
                  key={s.xmlPath}
                  title={`锁定工作表：${s.sheetName}`}
                  className="max-w-[220px] truncate rounded-lg bg-amber-500/10 px-2.5 py-1 text-2xs font-medium text-amber-700 dark:text-amber-300"
                >
                  锁定工作表：{s.sheetName}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={scanning || unlocking || totalLocks === 0}
          onClick={() => void handleUnlock()}
          className="om-btn-primary px-5 py-2 text-xs"
        >
          <Unlock className="h-3.5 w-3.5" />
          {unlocking ? '正在精准移除保护...' : '一键解除全部工作表只读保护'}
        </button>
      </div>

      {outputFile && (
        <OutputActionBar
          outputs={[outputFile]}
          currentToolId="excel-studio"
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, 'success')}
        />
      )}
    </div>
  );
};
