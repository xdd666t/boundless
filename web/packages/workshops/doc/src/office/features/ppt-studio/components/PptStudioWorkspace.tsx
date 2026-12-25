import React, { useCallback, useRef, useState } from 'react';
import { AlertTriangle, Images, Minimize2, Presentation } from 'lucide-react';
import {
  FileDropZone,
  formatRejectedFilesNotice,
  useConsumePendingFiles,
  useToolPreferences,
  useWorkflowRuntime,
  type OfficeFileItem,
} from '../../../business';
import { reorderArray, useDeferredUnmount } from '../../../shared/hooks';
import { cn, toArrayBufferCopy } from '../../../shared/utils';
import type { PptStudioWorkspaceProps } from '../contracts';
import { inspectPptxPackage } from '../services/pptInspectEngine';
import { classifyPptxError, sortStagedPptImagesNaturally } from '../services/pptOoxmlRewrite';
import { DEFAULT_PPT_PREFS, sanitizePptPrefs } from '../services/pptPrefs';
import type { PptScanReport, PptStudioTab, StagedPptImage } from '../types';
import { PptCompressTab } from './PptCompressTab';
import { PptExtractTab } from './PptExtractTab';
import { PptImagesToPptTab } from './PptImagesToPptTab';

const TABS: Array<{ id: PptStudioTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'compress', label: '压缩瘦身', icon: Minimize2 },
  { id: 'extract', label: '素材讲稿', icon: Images },
  { id: 'images-to-ppt', label: '图生 PPT', icon: Presentation },
];

const IMG_EXTS = ['png', 'jpg', 'jpeg', 'webp'];
let pptImgUid = 0;

export const PptStudioWorkspace: React.FC<PptStudioWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const { isWorkspaceActive = true } = useWorkflowRuntime();
  const [prefs, updatePrefs] = useToolPreferences('ppt-studio', DEFAULT_PPT_PREFS, sanitizePptPrefs);
  const tab = prefs.activeTab;
  const setTab = useCallback(
    (nextOrFn: PptStudioTab | ((cur: PptStudioTab) => PptStudioTab)) => {
      updatePrefs((prev) => ({
        activeTab: typeof nextOrFn === 'function' ? nextOrFn(prev.activeTab) : nextOrFn,
      }));
    },
    [updatePrefs]
  );
  const [activePptx, setActivePptx] = useState<OfficeFileItem | null>(null);
  const [report, setReport] = useState<PptScanReport | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [stagedImages, setStagedImages] = useState<StagedPptImage[]>([]);
  const reportUrlsRef = useRef<string[]>([]);
  const stagedUrlsRef = useRef<Set<string>>(new Set());
  const loadSeqRef = useRef(0);

  const revokeReportUrls = useCallback(() => {
    reportUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    reportUrlsRef.current = [];
  }, []);

  useDeferredUnmount(() => {
    revokeReportUrls();
    stagedUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    stagedUrlsRef.current.clear();
  });

  const loadPptxFile = useCallback(async (files: readonly OfficeFileItem[]) => {
    if (compressing) return;
    const ppt = files.find((f) => f.extension === 'pptx');
    if (!ppt) return;
    const seq = ++loadSeqRef.current;
    revokeReportUrls();
    setReport(null);
    setLoadError(null);
    setActivePptx(ppt);
    setScanning(true);
    try {
      const scan = await inspectPptxPackage(ppt.bytes, ppt.name);
      if (loadSeqRef.current !== seq) {
        scan.mediaEntries.forEach((m) => { if (m.previewUrl) URL.revokeObjectURL(m.previewUrl); });
        return;
      }
      reportUrlsRef.current = scan.mediaEntries.map((m) => m.previewUrl).filter(Boolean) as string[];
      setReport(scan);
    } catch (err) {
      if (loadSeqRef.current !== seq) return;
      setReport(null);
      setLoadError(classifyPptxError(err, ppt.name, ppt.bytes));
    } finally {
      if (loadSeqRef.current === seq) setScanning(false);
    }
  }, [compressing, revokeReportUrls]);

  const appendImages = useCallback((incoming: readonly OfficeFileItem[]) => {
    const imgs = incoming.filter((f) => IMG_EXTS.includes(f.extension));
    if (imgs.length === 0) return;
    setStagedImages((prev) => {
      const seen = new Set(prev.map((i) => i.file.id));
      const fresh = imgs.filter((f) => !seen.has(f.id)).map((file) => {
        const previewUrl = URL.createObjectURL(new Blob([toArrayBufferCopy(file.bytes)], { type: file.mimeType || 'image/png' }));
        stagedUrlsRef.current.add(previewUrl);
        return { uid: `pimg-${++pptImgUid}`, file, previewUrl };
      });
      return fresh.length > 0 ? [...prev, ...fresh] : prev;
    });
  }, []);

  const handleIncoming = useCallback((files: readonly OfficeFileItem[]) => {
    const ppt = files.find((f) => f.extension === 'pptx');
    if (ppt) {
      setTab((cur) => (cur === 'images-to-ppt' ? 'compress' : cur));
      void loadPptxFile([ppt]);
      return;
    }
    const imgs = files.filter((f) => IMG_EXTS.includes(f.extension));
    if (imgs.length > 0) {
      setTab('images-to-ppt');
      appendImages(imgs);
    }
  }, [loadPptxFile, appendImages]);

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, handleIncoming);

  const clearActivePptx = () => {
    loadSeqRef.current += 1;
    revokeReportUrls();
    setActivePptx(null);
    setReport(null);
    setLoadError(null);
  };

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="PPT 工坊模式" className="inline-flex w-fit flex-wrap items-center gap-1 rounded-xl border border-line bg-sidebar/60 p-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={compressing}
              onClick={() => setTab(t.id)}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition disabled:opacity-50',
                active ? 'bg-accent text-accent-contrast shadow-sm' : 'text-ink-muted hover:text-ink'
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'images-to-ppt' ? (
        <PptImagesToPptTab
          images={stagedImages}
          trayFiles={trayFiles}
          isActiveTab={isWorkspaceActive && tab === 'images-to-ppt'}
          persistedPrefs={prefs}
          onPatchPrefs={updatePrefs}
          onAddImages={appendImages}
          onReorderImages={(fromIdx, toIdx) => setStagedImages((prev) => reorderArray(prev, fromIdx, toIdx))}
          onSortImagesNaturally={() => setStagedImages((prev) => sortStagedPptImagesNaturally(prev))}
          onReverseImages={() => setStagedImages((prev) => [...prev].reverse())}
          onRemoveImage={(uid) =>
            setStagedImages((prev) => {
              const target = prev.find((i) => i.uid === uid);
              if (target) { URL.revokeObjectURL(target.previewUrl); stagedUrlsRef.current.delete(target.previewUrl); }
              return prev.filter((i) => i.uid !== uid);
            })
          }
          onClearImages={() => {
            stagedImages.forEach((i) => { URL.revokeObjectURL(i.previewUrl); stagedUrlsRef.current.delete(i.previewUrl); });
            setStagedImages([]);
          }}
          onAddToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onRecordHistory={onRecordHistory}
          onToast={onToast}
        />
      ) : (
        <>
          <FileDropZone
            compact={Boolean(activePptx)}
            acceptedExtensions={activePptx ? ['pptx'] : ['pptx', 'png', 'jpg', 'jpeg', 'webp']}
            multiple={!activePptx}
            trayFiles={trayFiles}
            onFilesSelected={(f) => (activePptx ? void loadPptxFile(f) : handleIncoming(f))}
            onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('PPTX 或 PNG/JPG/WebP', names), 'warning')}
            title={activePptx ? `当前演示文稿：${activePptx.name}` : '拖入 PowerPoint (.pptx) 压缩提取，或拖入图片一键生成 PPT'}
            subtitle={scanning ? '正在扫描媒体素材与演讲者备注...' : '深度图片瘦身（不透明大 PNG 智能转 JPG）· 无损提取素材与演讲者讲稿'}
          />

          {activePptx && loadError ? (
            <section role="alert" className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-danger/35 bg-danger/5 px-6 py-7 text-center">
              <AlertTriangle className="h-8 w-8 text-danger" />
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-ink">无法解析当前 PPTX 演示文稿</h2>
                <p className="max-w-md text-xs text-ink-muted">{loadError}</p>
              </div>
              <button type="button" onClick={clearActivePptx} className="om-btn-secondary px-3.5 py-1.5 text-xs">
                清除并重选 PPTX
              </button>
            </section>
          ) : (
            <>
              {activePptx && report && tab === 'compress' && (
                <PptCompressTab
                  key={activePptx.id}
                  sourceFile={activePptx}
                  report={report}
                  level={prefs.compressLevel}
                  onChangeLevel={(lvl) => updatePrefs({ compressLevel: lvl })}
                  onCompressingChange={setCompressing}
                  onAddToTray={onAddToTray}
                  onRelayToTool={onRelayToTool}
                  onRecordHistory={onRecordHistory}
                  onToast={onToast}
                />
              )}
              {activePptx && report && tab === 'extract' && (
                <PptExtractTab
                  sourceName={activePptx.name}
                  report={report}
                  subView={prefs.extractView}
                  notesMode={prefs.promptMode}
                  onChangeSubView={(v) => updatePrefs({ extractView: v })}
                  onChangeNotesMode={(m) => updatePrefs({ promptMode: m })}
                  onAddToTray={onAddToTray}
                  onRelayToTool={onRelayToTool}
                  onRecordHistory={onRecordHistory}
                  onToast={onToast}
                />
              )}
            </>
          )}
        </>
      )}
    </div>
  );
};
