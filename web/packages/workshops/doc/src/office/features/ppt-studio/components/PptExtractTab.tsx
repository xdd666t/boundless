import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Download,
  Eye,
  FileAudio,
  FileText,
  FileVideo,
  Film,
  ImageOff,
} from 'lucide-react';
import {
  applyExportNamingRule,
  createOfficeFileFromBytes,
  OutputActionBar,
  useWorkflowRuntime,
  type OfficeFileItem,
  type ToolId,
} from '../../../business';
import { usePlatform } from '../../../shared/platform';
import { cn, formatFileSize, stripFileExtension } from '../../../shared/utils';
import { estimateSpeechDuration, formatSlidesNotesByMode } from '../services/pptInspectEngine';
import type { PptMediaEntry, PptNotesViewMode, PptScanReport } from '../types';
import { PptMediaLightbox } from './PptMediaLightbox';

export interface PptExtractTabProps {
  sourceName: string;
  report: PptScanReport;
  subView?: 'notes' | 'media';
  notesMode?: PptNotesViewMode;
  onChangeSubView?: (next: 'notes' | 'media') => void;
  onChangeNotesMode?: (next: PptNotesViewMode) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory?: (entry: { toolId: ToolId; toolName: string; inputNames: string[]; outputNames: string[]; summary: string; status: 'success' | 'error' }) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

const NOTES_MODES: Array<{ id: PptNotesViewMode; label: string }> = [
  { id: 'notes-only', label: '仅演讲备注（纯净提词）' },
  { id: 'full', label: '完整讲稿（正文+备注）' },
  { id: 'outline-only', label: '仅幻灯片大纲' },
];

const PptExtractMediaPane: React.FC<{
  media: readonly PptMediaEntry[];
  lightboxImages: readonly PptMediaEntry[];
  baseName: string;
  sourceName: string;
  copiedPath: string | null;
  onOpenLightbox: (idx: number) => void;
  onCopyImage: (item: PptMediaEntry) => void;
  onSaveOne: (item: PptMediaEntry) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory?: PptExtractTabProps['onRecordHistory'];
  onToast: PptExtractTabProps['onToast'];
}> = ({
  media,
  lightboxImages,
  baseName,
  sourceName,
  copiedPath,
  onOpenLightbox,
  onCopyImage,
  onSaveOne,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => (
  <div className="space-y-2.5 rounded-2xl border border-line bg-surface p-3.5">
    {media.length === 0 ? (
      <div className="flex flex-col items-center justify-center gap-1.5 py-8 text-center">
        <ImageOff className="h-7 w-7 text-ink-subtle" />
        <div className="text-xs text-ink-subtle">当前分类下暂无内嵌媒体素材</div>
      </div>
    ) : (
      <>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-2.5">
          {media.map((item) => {
            const lbIdx = item.previewUrl ? lightboxImages.findIndex((x) => x.path === item.path) : -1;
            return (
              <div key={item.path} className="group overflow-hidden rounded-xl border border-line bg-sidebar/30">
                {item.previewUrl ? (
                  <button
                    type="button"
                    onClick={() => { if (lbIdx >= 0) onOpenLightbox(lbIdx); }}
                    className="relative flex aspect-[4/3] w-full items-center justify-center bg-sidebar/60 p-2"
                  >
                    <img src={item.previewUrl} alt={item.name} className="max-h-full max-w-full object-contain" />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100">
                      <Eye className="h-5 w-5 text-white" />
                    </span>
                  </button>
                ) : (
                  <div className="flex aspect-[4/3] items-center justify-center bg-sidebar/60 p-2">
                    {item.kind === 'audio' ? (
                      <FileAudio className="h-8 w-8 text-accent-ink" />
                    ) : item.kind === 'video' ? (
                      <FileVideo className="h-8 w-8 text-accent-ink" />
                    ) : (
                      <Film className="h-8 w-8 text-ink-subtle" />
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between gap-1 px-2.5 py-1.5">
                  <div className="min-w-0">
                    <div className="truncate text-3xs font-medium text-ink" title={item.name}>{item.name}</div>
                    <div className="font-mono text-3xs text-ink-subtle tabular-nums">{formatFileSize(item.size)}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {item.kind === 'image' && (
                      <button type="button" onClick={() => onCopyImage(item)} className="om-icon-btn h-6 w-6" title="复制图片" aria-label={`复制 ${item.name}`}>
                        {copiedPath === item.path ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                    )}
                    <button type="button" onClick={() => onSaveOne(item)} className="om-icon-btn h-6 w-6" title="保存素材" aria-label={`保存 ${item.name}`}>
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <OutputActionBar
          outputs={media.map((m) => m.file)}
          currentToolId="ppt-studio"
          zipFileName={`${baseName}_媒体素材.zip`}
          passivePreview
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => {
            onRecordHistory?.({
              toolId: 'ppt-studio', toolName: 'PPT 演示工坊',
              inputNames: [sourceName], outputNames: [`${baseName}_媒体素材.zip`], summary: `导出 ${media.length} 个 PPT 媒体素材`, status: 'success',
            });
            onToast(msg, 'success');
          }}
        />
      </>
    )}
  </div>
);

export const PptExtractTab: React.FC<PptExtractTabProps> = ({
  sourceName,
  report,
  subView: controlledSubView,
  notesMode: controlledNotesMode,
  onChangeSubView,
  onChangeNotesMode,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const bridge = usePlatform();
  const { workflowPrefs } = useWorkflowRuntime();
  const namingMode = workflowPrefs?.defaultExportNaming ?? 'suffix';
  const [localSubView, setLocalSubView] = useState<'notes' | 'media'>('notes');
  const [localNotesMode, setLocalNotesMode] = useState<PptNotesViewMode>('full');
  const subView = controlledSubView ?? localSubView;
  const setSubView = onChangeSubView ?? setLocalSubView;
  const notesMode = controlledNotesMode ?? localNotesMode;
  const setNotesMode = onChangeNotesMode ?? setLocalNotesMode;
  const [mediaFilter, setMediaFilter] = useState<'all' | 'image' | 'av'>('all');
  const [copiedNotes, setCopiedNotes] = useState(false);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const baseName = stripFileExtension(sourceName);
  const notesResult = useMemo(
    () => formatSlidesNotesByMode(report.slides, baseName, notesMode),
    [report.slides, baseName, notesMode]
  );
  const speech = useMemo(() => estimateSpeechDuration(notesResult.text), [notesResult.text]);
  const hasAnySlideContent = useMemo(
    () => report.slides.some((s) => s.slideText.trim() || s.speakerNotes.trim()),
    [report.slides]
  );

  const notesFile = useMemo(
    () =>
      createOfficeFileFromBytes({
        name: `${baseName}_${notesMode === 'notes-only' ? '演讲提词稿' : notesMode === 'outline-only' ? '幻灯片大纲' : '演讲讲稿'}.md`,
        bytes: new TextEncoder().encode(notesResult.text),
        sourceLabel: 'PPT 讲稿提取',
      }),
    [baseName, notesMode, notesResult.text]
  );

  const filteredMedia = useMemo(() => {
    if (mediaFilter === 'image') return report.mediaEntries.filter((m) => m.kind === 'image');
    if (mediaFilter === 'av') return report.mediaEntries.filter((m) => m.kind === 'audio' || m.kind === 'video');
    return report.mediaEntries;
  }, [report.mediaEntries, mediaFilter]);

  const lightboxImages = useMemo(
    () => filteredMedia.filter((m) => m.kind === 'image' && Boolean(m.previewUrl)),
    [filteredMedia]
  );

  const handleSaveOne = async (item: PptMediaEntry) => {
    const exportName = applyExportNamingRule(item.file.name, namingMode);
    const ok = await bridge.saveFileDialog({
      title: `保存 ${exportName}`,
      defaultFileName: exportName,
      filters: [{ name: `${item.extension.toUpperCase()} 素材`, extensions: [item.extension] }],
      content: item.file.bytes,
    });
    if (ok) {
      onRecordHistory?.({
        toolId: 'ppt-studio', toolName: 'PPT 演示工坊',
        inputNames: [sourceName], outputNames: [exportName], summary: `提取 PPT 素材 ${item.name}`, status: 'success',
      });
      onToast(`已保存 ${exportName}`, 'success');
    }
  };

  const handleCopyImage = async (item: PptMediaEntry) => {
    const ok = await bridge.copyImage(item.file.bytes, item.file.mimeType || 'image/png');
    if (ok) {
      setCopiedPath(item.path);
      window.setTimeout(() => setCopiedPath((cur) => (cur === item.path ? null : cur)), 1600);
      onToast('已复制图片，可直接 Ctrl+V 粘贴到 PPT / 微信', 'success');
    } else {
      onToast('当前环境不支持直接写入图片剪贴板，请点击保存素材', 'warning');
    }
  };

  const handleCopyNotes = async () => {
    if (!notesResult.text) return;
    try {
      await bridge.copyText(notesResult.text);
      setCopiedNotes(true);
      onToast('已复制讲稿内容到剪贴板', 'success');
      window.setTimeout(() => setCopiedNotes(false), 1600);
    } catch {
      onToast('剪贴板不可用，请直接导出 .md 文件', 'warning');
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2">
        <div className="inline-flex rounded-lg border border-line bg-sidebar/60 p-0.5 text-2xs">
          {([
            { id: 'notes', label: `演讲讲稿 (${report.slideCount}页)` },
            { id: 'media', label: `媒体素材 (${report.mediaEntries.length}个)` },
          ] as const).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubView(item.id)}
              className={cn(
                'whitespace-nowrap rounded-md px-3 py-1 font-semibold transition',
                subView === item.id ? 'bg-accent text-accent-contrast shadow-sm' : 'text-ink-muted hover:text-ink'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {subView === 'notes' ? (
          <div className="inline-flex items-center gap-1.5 font-mono text-3xs text-ink-muted tabular-nums">
            <Clock className="h-3.5 w-3.5 text-accent-ink" />
            <span>共 {speech.charCount} 字 · 预计演讲 {speech.minutes} 分 {speech.seconds} 秒</span>
          </div>
        ) : (
          <div className="flex items-center gap-1 text-3xs">
            {([
              { id: 'all', label: '全部' },
              { id: 'image', label: '图片' },
              { id: 'av', label: '音视频' },
            ] as const).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => { setMediaFilter(f.id); setLightboxIdx(null); }}
                className={cn(
                  'whitespace-nowrap rounded-md border px-2 py-0.5 font-medium transition',
                  mediaFilter === f.id ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-sidebar/40 text-ink-muted hover:text-ink'
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {subView === 'notes' ? (
        <div className="space-y-2.5 rounded-2xl border border-line bg-surface p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {NOTES_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setNotesMode(m.id)}
                  className={cn(
                    'whitespace-nowrap rounded-lg border px-2.5 py-1 text-2xs font-semibold transition',
                    notesMode === m.id ? 'border-accent bg-accent text-accent-contrast' : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" disabled={!notesResult.text} onClick={() => void handleCopyNotes()} className="om-btn-secondary px-2.5 py-1 text-2xs">
                {copiedNotes ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5 text-accent-ink" />}
                {copiedNotes ? '已复制' : '复制讲稿'}
              </button>
              <button type="button" disabled={!notesResult.text} onClick={() => onRelayToTool('word-studio', [notesFile])} className="om-btn-primary px-2.5 py-1 text-2xs">
                <FileText className="h-3.5 w-3.5" />
                转排版 Word 讲稿
              </button>
            </div>
          </div>

          {!notesResult.text ? (
            <div className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line bg-sidebar/35 px-4 py-10 text-center">
              <FileText className="h-7 w-7 text-ink-subtle" />
              <div className="text-xs font-semibold text-ink">
                {!hasAnySlideContent
                  ? '该演示文稿暂未检测到可提取的正文文字或演讲者备注'
                  : notesMode === 'notes-only'
                    ? '该演示文稿各页均未填写演讲者备注'
                    : '当前筛选模式下暂无可提取文本'}
              </div>
              <p className="text-2xs text-ink-subtle">
                {!hasAnySlideContent ? '可能由纯图片页面构成，可切至「媒体素材」查看与提取原图。' : '可切换上方「完整讲稿」或「仅幻灯片大纲」查看页面内容。'}
              </p>
            </div>
          ) : (
            <>
              <textarea readOnly value={notesResult.text} className="h-64 w-full resize-y rounded-xl border border-line bg-sidebar/40 p-3 font-mono text-2xs leading-relaxed text-ink focus:outline-none" />
              <OutputActionBar
                outputs={[notesFile]}
                currentToolId="ppt-studio"
                recommendedToolIds={['word-studio']}
                passivePreview
                onSaveToTray={onAddToTray}
                onRelayToTool={onRelayToTool}
                onSaved={(msg) => {
                  onRecordHistory?.({
                    toolId: 'ppt-studio', toolName: 'PPT 演示工坊',
                    inputNames: [sourceName], outputNames: [notesFile.name], summary: `导出 PPT 讲稿（${notesResult.activeSlideCount} 页）`, status: 'success',
                  });
                  onToast(msg, 'success');
                }}
              />
            </>
          )}
        </div>
      ) : (
        <PptExtractMediaPane
          media={filteredMedia}
          lightboxImages={lightboxImages}
          baseName={baseName}
          sourceName={sourceName}
          copiedPath={copiedPath}
          onOpenLightbox={setLightboxIdx}
          onCopyImage={(item) => void handleCopyImage(item)}
          onSaveOne={(item) => void handleSaveOne(item)}
          onAddToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onRecordHistory={onRecordHistory}
          onToast={onToast}
        />
      )}

      <PptMediaLightbox
        images={lightboxImages}
        activeIndex={lightboxIdx}
        copiedPath={copiedPath}
        namingMode={namingMode}
        onChangeIndex={setLightboxIdx}
        onCopyImage={(item) => void handleCopyImage(item)}
        onSaveOne={(item) => void handleSaveOne(item)}
      />
    </div>
  );
};
