import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Cpu, Play, Trash2, Zap } from "lucide-react";
import { MoteConfirmDialog, useAppEnvironment } from "@boundless/workshop-sdk";
import {
  createOfficeFileFromBytes,
  FileDropZone,
  formatRejectedFilesNotice,
  OutputActionBar,
  useConsumePendingFiles,
  useWorkflowRuntime,
  type OfficeFileItem,
} from "../../../business";
import { ProgressBar } from "../../../shared/ui";
import { cn, formatFileSize } from "../../../shared/utils";
import type { DocOcrWorkspaceProps, OcrPageResult } from "../contracts";
import { runOfflineOcrPipeline } from "../services/ocrPipeline";
import { OcrPreviewStage } from "./OcrPreviewStage";

const ACCEPTED_EXTS = ["png", "jpg", "jpeg", "webp", "bmp", "pdf"] as const;

export const DocOcrWorkspace: React.FC<DocOcrWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const env = useAppEnvironment();
  const runtime = useWorkflowRuntime();
  const nativeBackend =
    typeof env.backend.isNativeBackendAvailable === "function"
      ? env.backend.isNativeBackendAvailable()
      : true;
  const ready = nativeBackend && Boolean(runtime.docAvailability?.paddleOcrReady);

  const [queue, setQueue] = useState<OfficeFileItem[]>([]);
  const [pdfDpi, setPdfDpi] = useState<144 | 216>(216);
  const [textFormat, setTextFormat] = useState<"plain" | "markdown">("markdown");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number; stage: string } | null>(null);
  const [pages, setPages] = useState<OcrPageResult[]>([]);
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [selectedBlockIdx, setSelectedBlockIdx] = useState<number | null>(null);
  const [editedText, setEditedText] = useState("");
  const [pendingFormat, setPendingFormat] = useState<"plain" | "markdown" | null>(null);
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const urlsRef = useRef<string[]>([]);

  const revokeUrls = useCallback(() => {
    for (const u of urlsRef.current) URL.revokeObjectURL(u);
    urlsRef.current = [];
  }, []);

  useEffect(() => () => { abortRef.current?.abort(); revokeUrls(); }, [revokeUrls]);

  const handleIncoming = useCallback((files: readonly OfficeFileItem[]) => {
    const valid = files.filter((f) => ACCEPTED_EXTS.includes(f.extension as (typeof ACCEPTED_EXTS)[number]));
    if (valid.length === 0) return;
    setQueue((prev) => {
      const seen = new Set(prev.map((x) => x.id));
      return [...prev, ...valid.filter((f) => !seen.has(f.id))];
    });
  }, []);

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, handleIncoming);

  const buildMergedText = useCallback((list: readonly OcrPageResult[], fmt: "plain" | "markdown") => {
    if (list.length === 0) return "";
    if (list.length === 1) return fmt === "markdown" ? list[0]!.markdown : list[0]!.plainText;
    return list
      .map((p) => (fmt === "markdown" ? `## ${p.label}\n\n${p.markdown}` : `--- ${p.label} ---\n${p.plainText}`))
      .join("\n\n");
  }, []);

  const handleRunOcr = async () => {
    if (queue.length === 0 || running) return;
    if (!ready) {
      onToast("请先前往引擎中心一键拉取 PaddleOCR-json 离线引擎", "warning");
      return;
    }
    abortRef.current?.abort();
    revokeUrls();
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setSelectedBlockIdx(null);
    setActivePageIdx(0);
    try {
      const res = await runOfflineOcrPipeline({
        env,
        files: queue,
        pdfDpi,
        signal: controller.signal,
        onProgress: setProgress,
      });
      urlsRef.current = res.map((r) => r.previewUrl);
      setPages(res);
      const merged = buildMergedText(res, textFormat);
      setEditedText(merged);
      const totalBlocks = res.reduce((acc, p) => acc + p.blocks.length, 0);
      onRecordHistory({
        toolId: "doc-ocr",
        toolName: "离线 OCR 识别",
        inputNames: queue.map((f) => f.name),
        outputNames: [`ocr_result.${textFormat === "markdown" ? "md" : "txt"}`],
        summary: `离线识别 ${res.length} 页 · 检出 ${totalBlocks} 行正文`,
        status: "success",
      });
      onToast(`离线 OCR 完成：共识别 ${res.length} 页、${totalBlocks} 行文字`, "success");
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        onToast("已取消离线 OCR 识别", "info");
      } else {
        onToast(err instanceof Error ? err.message : "离线 OCR 识别失败", "error");
      }
    } finally {
      setRunning(false);
      setProgress(null);
    }
  };

  const outputFiles = useMemo<OfficeFileItem[]>(() => {
    if (!editedText.trim()) return [];
    const ext = textFormat === "markdown" ? "md" : "txt";
    const stem = queue[0]?.name.replace(/\.[^.]+$/, "") || "ocr_result";
    return [
      createOfficeFileFromBytes({
        name: `${stem}_ocr.${ext}`,
        bytes: new TextEncoder().encode(editedText),
        sourceToolId: "doc-ocr",
        sourceLabel: "离线 OCR",
      }),
    ];
  }, [editedText, textFormat, queue]);

  const handleCopy = async () => {
    if (!editedText.trim()) return;
    let copiedOk = false;
    try {
      await env.backend.call("host.writeClipboard", { text: editedText });
      copiedOk = true;
    } catch {
      if (typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function") {
        try {
          await navigator.clipboard.writeText(editedText);
          copiedOk = true;
        } catch {
          copiedOk = false;
        }
      }
    }
    if (!copiedOk) {
      onToast("复制剪贴板失败，请手动选中文本复制", "error");
      return;
    }
    setCopied(true);
    onToast("已复制全部 OCR 识别文本", "success");
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleRequestFormatChange = useCallback(
    (nextFmt: "plain" | "markdown") => {
      if (nextFmt === textFormat) return;
      const baseline = buildMergedText(pages, textFormat);
      if (editedText !== baseline) {
        setPendingFormat(nextFmt);
        return;
      }
      setTextFormat(nextFmt);
      setEditedText(buildMergedText(pages, nextFmt));
    },
    [textFormat, pages, editedText, buildMergedText],
  );

  const activeBlockText =
    selectedBlockIdx !== null ? pages[activePageIdx]?.blocks[selectedBlockIdx]?.text ?? null : null;

  return (
    <div className="space-y-3">
      {!ready && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
            <div>
              <div className="font-semibold text-ink">
                {nativeBackend
                  ? "尚未安装本地 PaddleOCR-json 离线引擎（约 38 MB）"
                  : "未连接本地引擎"}
              </div>
              <div className="text-2xs text-ink-muted">
                {nativeBackend
                  ? "一次拉取永久 100% 离线高精度中英日韩识字，支持扫描件 PDF 逐页识别"
                  : "当前为纯 Web 模式，离线 OCR 需先在宿主中连接本地引擎后使用"}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!nativeBackend) {
                onToast(
                  "当前为纯 Web 模式：请在桌面端宿主或壳层顶部点击「连接本地引擎 / 填写令牌」挂载本地引擎后使用离线 OCR。",
                  "info",
                );
                return;
              }
              runtime.onOpenEngines?.("paddleocr-json");
            }}
            className="om-btn-primary px-3.5 py-1.5 text-xs"
          >
            {nativeBackend ? "前往引擎中心一键拉取" : "连接本地引擎"}
          </button>
        </div>
      )}

      <FileDropZone
        compact={queue.length > 0}
        acceptedExtensions={ACCEPTED_EXTS}
        multiple
        trayFiles={trayFiles}
        onFilesSelected={handleIncoming}
        onRejectedFiles={(names) => onToast(formatRejectedFilesNotice("PNG/JPG/WebP/BMP/PDF", names), "warning")}
        title={queue.length > 0 ? `已加入 ${queue.length} 份待识字素材（支持图片与扫描件 PDF）` : "拖入图片、扫描件 PDF，或直接 Ctrl+V 粘贴截图"}
        subtitle="100% 本地 PaddleOCR-json 高精度离线识别 · 扫描件 PDF 自动逐页渲染提取 Markdown / 纯文本"
      />

      {queue.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {queue.map((f) => (
              <span
                key={f.id}
                className="inline-flex max-w-[200px] items-center gap-1.5 rounded-lg border border-line bg-sidebar/65 px-2 py-1 text-2xs"
              >
                <span className="rounded bg-accent-soft px-1 font-mono text-3xs font-semibold uppercase text-accent-ink">
                  {f.extension}
                </span>
                <span className="truncate text-ink" title={f.name}>{f.name}</span>
                <span className="font-mono text-3xs text-ink-subtle">{formatFileSize(f.size)}</span>
                <button
                  type="button"
                  onClick={() => setQueue((prev) => prev.filter((x) => x.id !== f.id))}
                  className="text-ink-subtle hover:text-danger"
                  aria-label={`移除 ${f.name}`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {queue.some((f) => f.extension === "pdf") && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-line bg-sidebar/50 p-0.5 text-2xs">
                {([144, 216] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setPdfDpi(d)}
                    className={cn(
                      "rounded-md px-2 py-0.5 font-medium transition",
                      pdfDpi === d ? "bg-accent text-accent-contrast" : "text-ink-muted hover:text-ink",
                    )}
                  >
                    PDF {d} DPI
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              disabled={running}
              onClick={() => { setQueue([]); setPages([]); setEditedText(""); revokeUrls(); }}
              className="om-btn-secondary px-2.5 py-1.5 text-xs"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清空
            </button>
            <button
              type="button"
              disabled={running || !ready}
              onClick={() => void handleRunOcr()}
              className="om-btn-primary px-4 py-1.5 text-xs"
            >
              {running ? <Zap className="h-3.5 w-3.5 animate-pulse" /> : <Play className="h-3.5 w-3.5" />}
              {running ? "离线识别中..." : `开始离线 OCR (${queue.length})`}
            </button>
          </div>
        </div>
      )}

      {running && progress && (
        <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
          <ProgressBar
            value={Math.round((progress.current / Math.max(1, progress.total)) * 100)}
            label={progress.stage}
            detail={
              progress.total === 100
                ? `${progress.current}%`
                : `${progress.current}/${progress.total}`
            }
            className="flex-1"
          />
          <button type="button" onClick={() => abortRef.current?.abort()} className="om-btn-secondary px-2.5 py-1 text-xs">
            取消
          </button>
        </div>
      )}

      {(pages.length > 0 || editedText) && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <OcrPreviewStage
              pages={pages}
              activeIndex={activePageIdx}
              selectedBlockIdx={selectedBlockIdx}
              onChangeIndex={(i) => { setActivePageIdx(i); setSelectedBlockIdx(null); }}
              onSelectBlock={setSelectedBlockIdx}
            />
          </div>

          <div className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-sidebar/50 px-3.5 py-2">
              <div className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface p-0.5 text-2xs">
                {(["markdown", "plain"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => handleRequestFormatChange(fmt)}
                    className={cn(
                      "rounded-md px-2.5 py-0.5 font-semibold transition",
                      textFormat === fmt ? "bg-accent text-accent-contrast" : "text-ink-muted hover:text-ink",
                    )}
                  >
                    {fmt === "markdown" ? "Markdown 段落" : "紧凑纯文本"}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => void handleCopy()} className="om-btn-secondary px-2.5 py-1 text-2xs">
                {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "已复制" : "复制全文"}
              </button>
            </div>

            {activeBlockText && (
              <div className="border-b border-accent/25 bg-accent-soft/45 px-3.5 py-1.5 text-2xs text-ink">
                <span className="font-semibold text-accent-ink">选中检测框：</span>
                <span className="select-text">{activeBlockText}</span>
              </div>
            )}

            <textarea
              value={editedText}
              onChange={(e) => setEditedText(e.target.value)}
              placeholder="离线 OCR 识别正文将显示于此，支持直接校对编辑..."
              className="om-scroll-stable min-h-[340px] flex-1 resize-none bg-transparent p-3.5 font-mono text-xs leading-6 text-ink outline-none"
            />
          </div>
        </div>
      )}

      {outputFiles.length > 0 && (
        <OutputActionBar
          outputs={outputFiles}
          currentToolId="doc-ocr"
          recommendedToolIds={["word-studio", "doc-diff"]}
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, "success")}
        />
      )}

      <MoteConfirmDialog
        open={pendingFormat !== null}
        title="切换识别文本格式"
        description="切换格式将用原始识别结果覆盖当前手工修改，是否继续？"
        confirmLabel="覆盖并切换"
        cancelLabel="保留当前修改"
        danger
        onCancel={() => setPendingFormat(null)}
        onConfirm={() => {
          if (pendingFormat) {
            setTextFormat(pendingFormat);
            setEditedText(buildMergedText(pages, pendingFormat));
          }
          setPendingFormat(null);
        }}
      />
    </div>
  );
};
