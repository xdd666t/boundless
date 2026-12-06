import React from 'react';
import { AlertTriangle, ArrowRight, FileImage, Lock, ScanLine } from 'lucide-react';
import type { PdfConvertLoadError, ScanDetectionSummary } from '../types';

export const ConvertErrorCard: React.FC<{
  error: PdfConvertLoadError;
  onUnlock?: () => void;
  onRepair?: () => void;
  onClear: () => void;
}> = ({ error, onUnlock, onRepair, onClear }) => (
  <section
    role="alert"
    className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-danger/35 bg-danger/5 px-6 py-7 text-center"
  >
    <AlertTriangle className="h-8 w-8 text-danger" />
    <div className="space-y-1">
      <h2 className="text-sm font-bold text-ink">
        {error.code === 'encrypted' ? '该 PDF 已加密保护' : '无法解析此 PDF 文档'}
      </h2>
      <p className="max-w-md text-xs text-ink-muted">{error.message}</p>
    </div>
    <div className="flex flex-wrap items-center justify-center gap-2">
      {error.code === 'encrypted' && onUnlock && (
        <button type="button" onClick={onUnlock} className="om-btn-primary px-3.5 py-1.5 text-xs">
          <Lock className="h-3.5 w-3.5" />
          前往 PDF 安全锁解密
        </button>
      )}
      {error.code === 'corrupted' && onRepair && (
        <button type="button" onClick={onRepair} className="om-btn-primary px-3.5 py-1.5 text-xs">
          前往 PDF 压缩与修复
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      )}
      <button type="button" onClick={onClear} className="om-btn-secondary px-3.5 py-1.5 text-xs">
        清除并重选 PDF
      </button>
    </div>
  </section>
);

export const ScannedPdfGuideBanner: React.FC<{
  summary: ScanDetectionSummary;
  onSwitchVisualWord: () => void;
  onRelayToImages: () => void;
  onRelayToOcr?: () => void;
}> = ({ summary, onSwitchVisualWord, onRelayToImages, onRelayToOcr }) => (
  <section
    role="status"
    className="flex flex-col gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-950 dark:text-amber-100"
  >
    <div className="flex items-start gap-2.5">
      <ScanLine className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
      <div className="space-y-1">
        <div className="font-bold">
          检测到大部分页面无文字层（{summary.emptyTextPages}/{summary.totalPages} 页疑似纯扫描件/图片版）
        </div>
        <p className="text-2xs text-amber-900/85 dark:text-amber-200/90">
          纯图片扫描 PDF 没有内嵌可编辑文字层：可直接送往 Mote 独家「PaddleOCR 离线识字」逐页提取文本，或改用「高保真原版式 Word」无损保留页面。
        </p>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2 pl-6">
      {onRelayToOcr && (
        <button type="button" onClick={onRelayToOcr} className="om-btn-primary px-3.5 py-1.5 text-xs">
          <ScanLine className="h-3.5 w-3.5" />
          一键直通 PaddleOCR 离线识字
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      )}
      <button type="button" onClick={onSwitchVisualWord} className="om-btn-secondary px-3.5 py-1.5 text-xs">
        改用高保真原版式 Word
      </button>
      <button type="button" onClick={onRelayToImages} className="om-btn-secondary px-3 py-1.5 text-xs">
        <FileImage className="h-3.5 w-3.5 text-accent-ink" />
        直送 PDF 转图片
      </button>
    </div>
  </section>
);
