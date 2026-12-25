import React, { useCallback, useRef, useState } from 'react';
import { AlertTriangle, Eye, FileCode2, Images, Merge } from 'lucide-react';
import {
  FileDropZone,
  formatRejectedFilesNotice,
  useConsumePendingFiles,
  useToolPreferences,
  type OfficeFileItem,
} from '../../../business';
import { reorderArray, useDeferredUnmount } from '../../../shared/hooks';
import { cn } from '../../../shared/utils';
import type { WordStudioWorkspaceProps } from '../contracts';
import { classifyWordError, sortOfficeFilesNaturally } from '../services/wordMarkdownHelpers';
import { extractWordMediaAssets } from '../services/wordStudioEngine';
import type { WordMediaAsset, WordStudioTab, WordStylePreset } from '../types';
import { MdToWordTab } from './MdToWordTab';
import { WordMediaTab } from './WordMediaTab';
import { WordMergeTab } from './WordMergeTab';
import { WordPreviewTab } from './WordPreviewTab';

const TABS: Array<{ id: WordStudioTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'preview', label: '预览转换', icon: Eye },
  { id: 'md-to-word', label: 'MD 转 Word', icon: FileCode2 },
  { id: 'merge', label: '合并文档', icon: Merge },
  { id: 'media', label: '提取原图', icon: Images },
];

const TEXT_EXTS = ['md', 'markdown', 'html', 'htm', 'txt'];

interface WordStudioPersistedPrefs extends Record<string, unknown> {
  activeTab: WordStudioTab;
  mdPreset: WordStylePreset;
  mergePreset: WordStylePreset;
  previewZoom: number;
}

const DEFAULT_WORD_PREFS: WordStudioPersistedPrefs = {
  activeTab: 'preview',
  mdPreset: 'modern',
  mergePreset: 'modern',
  previewZoom: 100,
};

const VALID_WORD_TABS: readonly WordStudioTab[] = ['preview', 'md-to-word', 'merge', 'media'];
const VALID_WORD_PRESETS: readonly WordStylePreset[] = ['modern', 'official', 'academic'];

function sanitizeWordPrefs(
  raw: Record<string, unknown>,
  d: WordStudioPersistedPrefs
): WordStudioPersistedPrefs {
  const previewZoom =
    typeof raw.previewZoom === 'number' && Number.isFinite(raw.previewZoom)
      ? Math.min(150, Math.max(60, Math.round(raw.previewZoom)))
      : d.previewZoom;
  return {
    activeTab: VALID_WORD_TABS.includes(raw.activeTab as WordStudioTab) ? (raw.activeTab as WordStudioTab) : d.activeTab,
    mdPreset: VALID_WORD_PRESETS.includes(raw.mdPreset as WordStylePreset) ? (raw.mdPreset as WordStylePreset) : d.mdPreset,
    mergePreset: VALID_WORD_PRESETS.includes(raw.mergePreset as WordStylePreset) ? (raw.mergePreset as WordStylePreset) : d.mergePreset,
    previewZoom,
  };
}

export const WordStudioWorkspace: React.FC<WordStudioWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [prefs, updatePrefs] = useToolPreferences('word-studio', DEFAULT_WORD_PREFS, sanitizeWordPrefs);
  const tab = prefs.activeTab;
  const setTab = useCallback(
    (nextOrFn: WordStudioTab | ((cur: WordStudioTab) => WordStudioTab)) => {
      updatePrefs((prev) => ({
        activeTab: typeof nextOrFn === 'function' ? nextOrFn(prev.activeTab) : nextOrFn,
      }));
    },
    [updatePrefs]
  );
  const [activeDocx, setActiveDocx] = useState<OfficeFileItem | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mergeFiles, setMergeFiles] = useState<OfficeFileItem[]>([]);
  const [mediaAssets, setMediaAssets] = useState<WordMediaAsset[]>([]);
  const [mediaScanned, setMediaScanned] = useState(false);
  const [seedMd, setSeedMd] = useState<{ text: string; name: string; seq: number } | null>(null);
  const mediaUrlsRef = useRef<string[]>([]);
  const loadSeqRef = useRef(0);

  const revokeMedia = useCallback(() => {
    mediaUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    mediaUrlsRef.current = [];
  }, []);

  useDeferredUnmount(revokeMedia);

  const loadSingleDocx = useCallback((files: readonly OfficeFileItem[]) => {
    const docx = files.find((f) => f.extension === 'docx');
    if (!docx) return;
    const seq = ++loadSeqRef.current;
    revokeMedia();
    setMediaAssets([]);
    setMediaScanned(false);
    setLoadError(null);
    setActiveDocx(docx);

    void extractWordMediaAssets(docx.bytes, docx.name)
      .then((assets) => {
        if (loadSeqRef.current !== seq) {
          assets.forEach((a) => URL.revokeObjectURL(a.previewUrl));
          return;
        }
        mediaUrlsRef.current = assets.map((a) => a.previewUrl);
        setMediaAssets(assets);
        setMediaScanned(true);
      })
      .catch((err) => {
        if (loadSeqRef.current !== seq) return;
        setMediaAssets([]);
        setMediaScanned(false);
        setLoadError(classifyWordError(err, docx.name, docx.bytes));
      });
  }, [revokeMedia]);

  const appendMergeDocx = useCallback((incoming: readonly OfficeFileItem[]) => {
    const valid = incoming.filter((f) => f.extension === 'docx');
    if (valid.length === 0) return;
    setMergeFiles((prev) => {
      const seen = new Set(prev.map((f) => f.id));
      const fresh = valid.filter((f) => !seen.has(f.id));
      return fresh.length > 0 ? [...prev, ...fresh] : prev;
    });
  }, []);

  const handlePending = useCallback((files: readonly OfficeFileItem[]) => {
    const docxList = files.filter((f) => f.extension === 'docx');
    if (docxList.length >= 2) {
      setTab('merge');
      appendMergeDocx(docxList);
      return;
    }
    if (docxList.length === 1) {
      setTab((cur) => (cur === 'preview' || cur === 'media' ? cur : 'preview'));
      loadSingleDocx(docxList);
      return;
    }
    const textFile = files.find((f) => TEXT_EXTS.includes(f.extension));
    if (textFile) {
      setSeedMd((prev) => ({
        text: new TextDecoder('utf-8').decode(textFile.bytes),
        name: textFile.name,
        seq: (prev?.seq ?? 0) + 1,
      }));
      setTab('md-to-word');
    }
  }, [appendMergeDocx, loadSingleDocx]);

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, handlePending);

  const clearActiveDocx = () => {
    loadSeqRef.current += 1;
    revokeMedia();
    setActiveDocx(null);
    setMediaAssets([]);
    setMediaScanned(false);
    setLoadError(null);
  };

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Word 工坊模式" className="inline-flex w-fit flex-wrap items-center gap-1 rounded-xl border border-line bg-sidebar/60 p-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          const badge = t.id === 'media' && mediaScanned && mediaAssets.length > 0 ? ` (${mediaAssets.length})` : '';
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition',
                active ? 'bg-accent text-accent-contrast shadow-sm' : 'text-ink-muted hover:text-ink'
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.label}{badge}</span>
            </button>
          );
        })}
      </div>

      {(tab === 'preview' || tab === 'media') && (
        <>
          <FileDropZone
            compact={Boolean(activeDocx)}
            acceptedExtensions={activeDocx ? ['docx'] : ['docx', 'md', 'markdown', 'html', 'htm', 'txt']}
            multiple={!activeDocx}
            trayFiles={trayFiles}
            onFilesSelected={activeDocx ? loadSingleDocx : handlePending}
            onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('DOCX/MD/HTML/TXT', names), 'warning')}
            title={activeDocx ? `当前文档：${activeDocx.name}` : '拖入 Word (.docx) 预览/合并，或 Markdown / HTML 一键转 Word'}
            subtitle="单份 .docx 进预览 · 多份 .docx 自动合并 · .md/.html 自动进规范排版"
          />

          {activeDocx && loadError ? (
            <section role="alert" className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-danger/35 bg-danger/5 px-6 py-7 text-center">
              <AlertTriangle className="h-8 w-8 text-danger" />
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-ink">无法解析当前 Word 文档</h2>
                <p className="max-w-md text-xs text-ink-muted">{loadError}</p>
              </div>
              <button type="button" onClick={clearActiveDocx} className="om-btn-secondary px-3.5 py-1.5 text-xs">
                清除并重选文档
              </button>
            </section>
          ) : (
            <>
              {activeDocx && tab === 'preview' && (
                <WordPreviewTab
                  sourceFile={activeDocx}
                  mediaCount={mediaAssets.length}
                  zoom={prefs.previewZoom}
                  onChangeZoom={(z) => updatePrefs({ previewZoom: z }, { immediate: false })}
                  onJumpToMedia={() => setTab('media')}
                  onLoadError={setLoadError}
                  onAddToTray={onAddToTray}
                  onRelayToTool={onRelayToTool}
                  onRecordHistory={onRecordHistory}
                  onToast={onToast}
                />
              )}
              {activeDocx && tab === 'media' && (
                <WordMediaTab
                  assets={mediaAssets}
                  scanned={mediaScanned}
                  onAddToTray={onAddToTray}
                  onRelayToTool={onRelayToTool}
                  onToast={onToast}
                />
              )}
            </>
          )}
        </>
      )}

      {tab === 'md-to-word' && (
        <MdToWordTab
          key={seedMd ? `${seedMd.name}-${seedMd.seq}` : 'default'}
          initialText={seedMd?.text}
          initialName={seedMd?.name}
          preset={prefs.mdPreset}
          onChangePreset={(p) => updatePrefs({ mdPreset: p })}
          trayFiles={trayFiles}
          onPreviewDocx={(file) => { loadSingleDocx([file]); setTab('preview'); }}
          onAddToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onRecordHistory={onRecordHistory}
          onToast={onToast}
        />
      )}

      {tab === 'merge' && (
        <WordMergeTab
          files={mergeFiles}
          trayFiles={trayFiles}
          preset={prefs.mergePreset}
          onChangePreset={(p) => updatePrefs({ mergePreset: p })}
          onAddFiles={appendMergeDocx}
          onReorderFiles={(fromIdx, toIdx) => setMergeFiles((prev) => reorderArray(prev, fromIdx, toIdx))}
          onSortFilesNaturally={() => setMergeFiles((prev) => sortOfficeFilesNaturally(prev))}
          onRemoveFile={(id) => setMergeFiles((prev) => prev.filter((f) => f.id !== id))}
          onClearFiles={() => setMergeFiles([])}
          onPreviewDocx={(file) => { loadSingleDocx([file]); setTab('preview'); }}
          onAddToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onRecordHistory={onRecordHistory}
          onToast={onToast}
        />
      )}
    </div>
  );
};
