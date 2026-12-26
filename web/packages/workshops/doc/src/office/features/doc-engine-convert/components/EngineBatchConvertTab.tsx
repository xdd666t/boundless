import React, { useEffect, useRef, useState } from "react";
import { ArrowRightLeft, CheckCircle2, Cpu, Play, Trash2 } from "lucide-react";
import { MoteSelect, useAppEnvironment } from "@boundless/workshop-sdk";
import {
  createOfficeFileFromBytes,
  FileDropZone,
  formatRejectedFilesNotice,
  OutputActionBar,
  useWorkflowRuntime,
  type OfficeFileItem,
} from "../../../business";
import { readLocalFileRefToBytes } from "../../../shared/platform";
import { ProgressBar } from "../../../shared/ui";
import { cn, formatFileSize } from "../../../shared/utils";
import type { DocEngineConvertWorkspaceProps } from "../contracts";

const ACCEPTED_EXTS = [
  "docx", "doc", "xlsx", "xls", "pptx", "ppt", "md", "markdown", "html", "htm", "epub", "tex", "rtf", "typ",
] as const;

type TargetFmt = "pdf" | "docx" | "markdown" | "html" | "epub";
type EngineHint = "auto" | "libreoffice" | "pandoc" | "typst";

export const EngineBatchConvertTab: React.FC<{
  queue: readonly OfficeFileItem[];
  onAddFiles: (files: readonly OfficeFileItem[]) => void;
  onRemoveFile: (id: string) => void;
  onClearQueue: () => void;
  trayFiles: DocEngineConvertWorkspaceProps["trayFiles"];
  onAddToTray: DocEngineConvertWorkspaceProps["onAddToTray"];
  onRelayToTool: DocEngineConvertWorkspaceProps["onRelayToTool"];
  onRecordHistory: DocEngineConvertWorkspaceProps["onRecordHistory"];
  onToast: DocEngineConvertWorkspaceProps["onToast"];
}> = ({
  queue,
  onAddFiles,
  onRemoveFile,
  onClearQueue,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const env = useAppEnvironment();
  const runtime = useWorkflowRuntime();
  const avail = runtime.docAvailability;

  const [targetFormat, setTargetFormat] = useState<TargetFmt>("pdf");
  const [engineHint, setEngineHint] = useState<EngineHint>("auto");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number; stage: string } | null>(null);
  const [outputs, setOutputs] = useState<OfficeFileItem[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => {
    abortRef.current?.abort();
  }, []);

  const allMissing = !avail?.libreOfficeReady && !avail?.pandocReady && !avail?.typstReady;

  const handleBatchConvert = async () => {
    if (queue.length === 0 || running || allMissing) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setOutputs([]);
    const produced: OfficeFileItem[] = [];
    const enginesUsed = new Set<string>();
    let failedCount = 0;
    let firstError = "";
    let cancelled = false;
    try {
      for (let i = 0; i < queue.length; i += 1) {
        if (controller.signal.aborted) {
          cancelled = true;
          break;
        }
        const item = queue[i]!;
        setProgress({ current: i, total: queue.length, stage: `正在转换 ${item.name} → ${targetFormat.toUpperCase()}...` });
        try {
          let inputPath = item.localPath;
          if (!inputPath) {
            const copy = new ArrayBuffer(item.bytes.byteLength);
            new Uint8Array(copy).set(item.bytes);
            const staged = await env.backend.stageFile(new File([copy], item.name, { type: item.mimeType }));
            inputPath = staged.path;
          }
          if (controller.signal.aborted) {
            cancelled = true;
            break;
          }
          const res = (await env.backend.call("doc.convertDocument", {
            inputPath,
            targetFormat,
            engineHint,
          })) as { outputPath: string; engineUsed: string };
          if (controller.signal.aborted) {
            cancelled = true;
            break;
          }
          enginesUsed.add(res.engineUsed);
          const refs = await env.backend.registerLocalFiles([res.outputPath]);
          if (refs[0]) {
            const outBytes = await readLocalFileRefToBytes(env, refs[0]);
            produced.push(
              createOfficeFileFromBytes({
                name: refs[0].name,
                bytes: outBytes,
                localPath: refs[0].path,
                sourceToolId: "doc-engine-convert",
                sourceLabel: `${res.engineUsed} 转换`,
              }),
            );
          }
        } catch (itemErr) {
          if (controller.signal.aborted) {
            cancelled = true;
            break;
          }
          failedCount += 1;
          if (!firstError) {
            firstError = itemErr instanceof Error ? itemErr.message : String(itemErr || "转换失败");
          }
        }
      }
      setOutputs(produced);
      if (cancelled) {
        if (produced.length > 0) {
          onRecordHistory({
            toolId: "doc-engine-convert",
            toolName: "格式转换与排版",
            inputNames: queue.map((q) => q.name),
            outputNames: produced.map((o) => o.name),
            summary: `已取消：保留 ${produced.length} 份已转换产物 → ${targetFormat.toUpperCase()}`,
            status: "success",
          });
          onToast(`已取消后续转换，保留已完成的 ${produced.length} 份产物`, "info");
        } else {
          onToast("已取消批量转换", "info");
        }
      } else if (failedCount > 0) {
        const suffix = firstError ? `：${firstError}` : "";
        onRecordHistory({
          toolId: "doc-engine-convert",
          toolName: "格式转换与排版",
          inputNames: queue.map((q) => q.name),
          outputNames: produced.map((o) => o.name),
          summary: `成功 ${produced.length} / 失败 ${failedCount} → ${targetFormat.toUpperCase()}`,
          status: produced.length > 0 ? "success" : "error",
        });
        onToast(
          `转换完成：成功 ${produced.length} / 失败 ${failedCount}${suffix}`,
          produced.length > 0 ? "warning" : "error",
        );
      } else if (produced.length > 0) {
        onRecordHistory({
          toolId: "doc-engine-convert",
          toolName: "格式转换与排版",
          inputNames: queue.map((q) => q.name),
          outputNames: produced.map((o) => o.name),
          summary: `${Array.from(enginesUsed).join("/")} 转换 ${produced.length} 份 → ${targetFormat.toUpperCase()}`,
          status: "success",
        });
        onToast(`已完成 ${produced.length} 份本地引擎无损转换`, "success");
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
      setProgress(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink-muted">本机引擎状态：</span>
          {[
            { id: "libreoffice", label: "LibreOffice（Office 转 PDF）", ready: avail?.libreOfficeReady },
            { id: "pandoc", label: "Pandoc（多格式互转）", ready: avail?.pandocReady },
            { id: "typst", label: "Typst（.typ 编译）", ready: avail?.typstReady },
          ].map((eng) => (
            <span
              key={eng.id}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-sidebar/60 px-2 py-1 font-medium text-ink"
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", eng.ready ? "bg-emerald-500" : "bg-ink-subtle/60")} />
              <span>{eng.label}</span>
            </span>
          ))}
        </div>
        {allMissing && (
          <button
            type="button"
            onClick={() => runtime.onOpenEngines?.("pandoc")}
            className="om-btn-primary shrink-0 px-3 py-1 text-2xs"
          >
            <Cpu className="h-3.5 w-3.5" />
            前往引擎中心
          </button>
        )}
      </div>

      <FileDropZone
        compact={queue.length > 0}
        primaryActionVariant={allMissing ? "secondary" : "primary"}
        acceptedExtensions={ACCEPTED_EXTS}
        multiple
        trayFiles={trayFiles}
        onFilesSelected={onAddFiles}
        onRejectedFiles={(names) => onToast(formatRejectedFilesNotice("Office/MD/HTML/EPUB/LaTeX/Typst", names), "warning")}
        title={queue.length > 0 ? `已载入 ${queue.length} 份待转换文档` : "拖入 Word / Excel / PPT / Markdown / EPUB / LaTeX / Typst"}
        subtitle="按格式自动调用本机 LibreOffice、Pandoc 或 Typst 进行离线批量转换"
      />

      {queue.length > 0 && (
        <div className="space-y-2.5 rounded-2xl border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-ink-muted">目标格式</span>
              {(["pdf", "docx", "markdown", "html", "epub"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setTargetFormat(fmt)}
                  className={cn(
                    "rounded-lg border px-2.5 py-1 text-2xs font-semibold uppercase transition",
                    targetFormat === fmt
                      ? "border-accent bg-accent text-accent-contrast"
                      : "border-line bg-sidebar/60 text-ink-muted hover:text-ink",
                  )}
                >
                  {fmt}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 text-2xs">
              <span className="text-ink-muted">引擎：</span>
              <MoteSelect
                compact
                aria-label="文档转换引擎"
                value={engineHint}
                onValueChange={(v) => setEngineHint(v as EngineHint)}
                options={[
                  { value: "auto", label: "智能自动路由" },
                  { value: "libreoffice", label: "强制 LibreOffice" },
                  { value: "pandoc", label: "强制 Pandoc" },
                  { value: "typst", label: "强制 Typst" },
                ]}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {queue.map((f) => (
              <span key={f.id} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-sidebar/55 px-2.5 py-1 text-2xs">
                <ArrowRightLeft className="h-3 w-3 text-accent-ink" />
                <span className="max-w-[180px] truncate text-ink" title={f.name}>{f.name}</span>
                <span className="font-mono text-3xs text-ink-subtle">{formatFileSize(f.size)}</span>
                <button type="button" onClick={() => onRemoveFile(f.id)} className="text-ink-subtle hover:text-danger">×</button>
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button type="button" disabled={running} onClick={onClearQueue} className="om-btn-secondary px-3 py-1.5 text-xs">
              <Trash2 className="h-3.5 w-3.5" />
              清空队列
            </button>
            <div className="flex items-center gap-2">
              {allMissing && (
                <button
                  type="button"
                  onClick={() => runtime.onOpenEngines?.("pandoc")}
                  className="text-2xs font-semibold text-accent-ink hover:underline"
                >
                  前往引擎中心
                </button>
              )}
              <button
                type="button"
                disabled={running || allMissing}
                onClick={() => void handleBatchConvert()}
                className="om-btn-primary px-4 py-1.5 text-xs"
              >
                <Play className="h-3.5 w-3.5" />
                {running ? "引擎转换中..." : `开始批量转换 (${queue.length} 份)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {running && progress && (
        <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
          <ProgressBar
            value={Math.round(((progress.current + 0.5) / Math.max(1, progress.total)) * 100)}
            label={progress.stage}
            detail={`${progress.current + 1}/${progress.total}`}
            className="flex-1"
          />
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="om-btn-secondary px-2.5 py-1 text-xs"
          >
            取消
          </button>
        </div>
      )}

      {outputs.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-2xs font-medium text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            已生成 {outputs.length} 份离线转换产物，可直接另存、打包或送往其他工坊继续加工
          </div>
          <OutputActionBar
            outputs={outputs}
            currentToolId="doc-engine-convert"
            zipFileName={`converted_${targetFormat}.zip`}
            onSaveToTray={onAddToTray}
            onRelayToTool={onRelayToTool}
            onSaved={(msg) => onToast(msg, "success")}
          />
        </div>
      )}

      {!allMissing && (!avail?.libreOfficeReady || !avail?.pandocReady) && queue.length === 0 && (
        <div className="flex items-center justify-between rounded-xl border border-line bg-sidebar/40 px-4 py-3 text-2xs text-ink-muted">
          <span className="inline-flex items-center gap-2"><Cpu className="h-3.5 w-3.5 text-accent-ink" />提示：可在引擎中心继续补充其他转换引擎</span>
          <button type="button" onClick={() => runtime.onOpenEngines?.("pandoc")} className="font-semibold text-accent-ink hover:underline">
            前往引擎中心 →
          </button>
        </div>
      )}
    </div>
  );
};
