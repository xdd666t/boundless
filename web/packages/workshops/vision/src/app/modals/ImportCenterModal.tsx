import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Code2,
  Eraser,
  FileCode,
  FolderOpen,
  Loader2,
} from 'lucide-react';
import {
  buildImportedFileFromSvg,
  createSafeObjectUrl,
  decodeDataUrlToImportedFile,
  revokeSafeObjectUrl,
} from '../store/image-ingest';
import { MoteDialogFrame } from '@boundless/workshop-sdk';
import { usePictureStore } from '../store/usePictureStore';
import { formatBytes } from '../../shared/utils';

export interface ImportCenterModalProps {
  onImportFiles: () => void;
  onPasteClipboard: () => void;
}

type CodePreviewState =
  | { kind: 'empty' }
  | { kind: 'valid'; badge: string; mimeType: string; bytes: Uint8Array }
  | { kind: 'invalid'; message: string };

function inspectCodeInput(raw: string): CodePreviewState {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'empty' };
  if (/^data:image\//i.test(trimmed)) {
    const parsed = decodeDataUrlToImportedFile(trimmed);
    if (!parsed) {
      return { kind: 'invalid', message: 'Base64 编码格式有误，请检查是否完整' };
    }
    const fmt = parsed.fileName.split('.').pop()?.toUpperCase() || 'IMG';
    return {
      kind: 'valid',
      badge: `✓ Base64 ${fmt} · ${formatBytes(parsed.bytes.byteLength)}`,
      mimeType: parsed.mimeType,
      bytes: parsed.bytes,
    };
  }
  if (/<svg[\s>]/i.test(trimmed)) {
    const parsed = buildImportedFileFromSvg(trimmed);
    if (!parsed) {
      return { kind: 'invalid', message: 'SVG 代码结构不完整，请检查 <svg> 标签' };
    }
    return {
      kind: 'valid',
      badge: `✓ SVG 矢量图 · ${formatBytes(parsed.bytes.byteLength)}`,
      mimeType: parsed.mimeType,
      bytes: parsed.bytes,
    };
  }
  return { kind: 'invalid', message: '未识别为 data:image/...;base64,... 或 <svg> 源码' };
}

const ImportCodePreviewBar: React.FC<{ preview: CodePreviewState; previewUrl: string }> = ({
  preview,
  previewUrl,
}) => {
  if (preview.kind === 'empty') return null;
  if (preview.kind === 'invalid') {
    return (
      <div
        data-testid="import-code-preview-error"
        className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-2xs text-warning"
      >
        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{preview.message}</span>
      </div>
    );
  }
  return (
    <div
      data-testid="import-code-preview"
      className="flex items-center gap-2.5 rounded-lg border border-success/35 bg-success/10 px-2.5 py-1.5"
    >
      <div className="upm-checkerboard-sm h-9 w-9 shrink-0 overflow-hidden rounded-md border border-line/70">
        {previewUrl && <img src={previewUrl} alt="代码即时预览" className="h-full w-full object-contain" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-2xs font-semibold text-success">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{preview.badge}</span>
        </div>
        <div className="mt-0.5 text-3xs text-ink-subtle">已自动净化并校验，按 Ctrl+Enter 快速加入队列</div>
      </div>
    </div>
  );
};

export const ImportCenterModal: React.FC<ImportCenterModalProps> = ({
  onImportFiles,
  onPasteClipboard,
}) => {
  const open = usePictureStore((s) => s.importModalOpen);
  const setOpen = usePictureStore((s) => s.setImportModalOpen);
  const importDataUrl = usePictureStore((s) => s.importDataUrl);
  const importSvgCode = usePictureStore((s) => s.importSvgCode);
  const pushToast = usePictureStore((s) => s.pushToast);

  const [codeInput, setCodeInput] = useState('');
  const [customName, setCustomName] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const preview = useMemo(() => inspectCodeInput(codeInput), [codeInput]);
  const [previewUrl, setPreviewUrl] = useState('');

  useEffect(() => {
    if (!open || preview.kind !== 'valid') {
      setPreviewUrl('');
      return;
    }
    const url = createSafeObjectUrl(preview.bytes, preview.mimeType);
    setPreviewUrl(url);
    return () => revokeSafeObjectUrl(url);
  }, [open, preview]);

  const handleImportCode = async () => {
    if (busyRef.current || busy) return;
    const trimmed = codeInput.trim();
    if (!trimmed) {
      pushToast('请输入 Base64 Data URL 或 SVG 代码', 'warning');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      if (/^data:image\//i.test(trimmed)) {
        const added = await importDataUrl(trimmed, customName.trim() || undefined);
        if (added) {
          pushToast(`已导入 Base64 图片「${added.name}」`, 'success');
          setCodeInput('');
          setCustomName('');
          setOpen(false);
          return;
        }
        pushToast('Base64 编码格式有误，请检查是否完整', 'error');
        return;
      }
      if (/<svg[\s>]/i.test(trimmed)) {
        const added = await importSvgCode(trimmed, customName.trim() || undefined);
        if (added) {
          pushToast(`已导入 SVG 矢量图「${added.name}」`, 'success');
          setCodeInput('');
          setCustomName('');
          setOpen(false);
          return;
        }
      }
      pushToast('未能识别为有效的 Base64 图片或 SVG 标签代码', 'error');
    } catch {
      pushToast('Base64 编码格式有误，请检查是否完整', 'error');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <MoteDialogFrame
      open={open}
      onClose={() => setOpen(false)}
      title="导入中心"
      subtitle="支持本地批量选图、剪贴板粘贴、Base64 Data URL 与 SVG 代码直导"
      icon={<FolderOpen className="h-4 w-4" />}
      size="lg"
      fixedHeight="min(540px, 86vh)"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => { setOpen(false); onImportFiles(); }}
            className="flex items-center gap-3 rounded-xl border border-line bg-sidebar/60 p-3.5 text-left transition hover:border-accent/55 hover:bg-surface-hover/70"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-ink">
              <FolderOpen className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-ink">选择本地图片</div>
              <div className="mt-0.5 text-2xs text-ink-subtle">支持多选，15+ 主流及专业格式</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => { setOpen(false); onPasteClipboard(); }}
            className="flex items-center gap-3 rounded-xl border border-line bg-sidebar/60 p-3.5 text-left transition hover:border-accent/55 hover:bg-surface-hover/70"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-ink">
              <ClipboardPaste className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-ink">读取剪贴板图片</div>
              <div className="mt-0.5 text-2xs text-ink-subtle">快捷粘贴截图或复制的图片</div>
            </div>
          </button>
        </div>

        <div className="space-y-2 rounded-xl border border-line p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Code2 className="h-3.5 w-3.5 text-accent-ink" />
              <span>Base64 Data URL / SVG 代码导入</span>
            </div>
            <span className="inline-flex items-center gap-1 text-2xs text-ink-subtle">
              <FileCode className="h-3 w-3" />
              自动识别格式
            </span>
          </div>

          <input
            type="text"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="可选文件名（例如 icon.svg 或 banner.png）"
            className="upm-input py-1.5 text-xs"
          />

          <textarea
            rows={5}
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleImportCode();
              }
            }}
            placeholder="粘贴 data:image/png;base64,... 或 <svg xmlns='...'>...</svg>"
            className="upm-input resize-none font-mono text-2xs"
          />

          <ImportCodePreviewBar preview={preview} previewUrl={previewUrl} />

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-3xs text-ink-subtle">提示：在输入框内按 Ctrl+Enter 可直接提交</span>
            <div className="flex items-center gap-1.5">
              {codeInput.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setCodeInput('')}
                  className="upm-btn-secondary py-1.5 text-xs"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  清空
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleImportCode()}
                className="upm-btn-primary py-1.5 text-xs"
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {busy ? '解析导入中...' : '解析并加入队列'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </MoteDialogFrame>
  );
};
