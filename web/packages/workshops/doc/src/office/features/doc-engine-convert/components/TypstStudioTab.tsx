import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Cpu, Play, ZoomIn, ZoomOut } from "lucide-react";
import { useAppEnvironment } from "@boundless/workshop-sdk";
import {
  createOfficeFileFromBytes,
  OutputActionBar,
  useWorkflowRuntime,
  type OfficeFileItem,
} from "../../../business";
import { openPdfJsDocument, renderPdfPageToBlob } from "../../../shared/office-engines/pdfjs";
import { readLocalFileRefToBytes } from "../../../shared/platform";
import { cn } from "../../../shared/utils";
import { TYPST_TEMPLATES, type DocEngineConvertWorkspaceProps } from "../contracts";

export const TypstStudioTab: React.FC<{
  onAddToTray: DocEngineConvertWorkspaceProps["onAddToTray"];
  onRelayToTool: DocEngineConvertWorkspaceProps["onRelayToTool"];
  onRecordHistory: DocEngineConvertWorkspaceProps["onRecordHistory"];
  onToast: DocEngineConvertWorkspaceProps["onToast"];
}> = ({ onAddToTray, onRelayToTool, onRecordHistory, onToast }) => {
  const env = useAppEnvironment();
  const runtime = useWorkflowRuntime();
  const ready = Boolean(runtime.docAvailability?.typstReady);

  const [source, setSource] = useState(TYPST_TEMPLATES[0]!.source);
  const [compiling, setCompiling] = useState(false);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [outputPdf, setOutputPdf] = useState<OfficeFileItem | null>(null);
  const [pageUrls, setPageUrls] = useState<string[]>([]);
  const [pageIdx, setPageIdx] = useState(0);
  const [zoom, setZoom] = useState(100);
  const urlsRef = useRef<string[]>([]);

  const revokeAll = useCallback(() => {
    for (const u of urlsRef.current) URL.revokeObjectURL(u);
    urlsRef.current = [];
  }, []);

  useEffect(() => () => revokeAll(), [revokeAll]);

  const handleCompile = async () => {
    if (compiling) return;
    if (!ready) {
      onToast("请先前往引擎中心一键拉取 Typst 原生引擎 (~16 MB)", "warning");
      return;
    }
    setCompiling(true);
    const rendered: string[] = [];
    try {
      const res = await env.backend.call("doc.compileTypstPreview", { source });
      setElapsedMs(res.elapsedMs);
      const refs = await env.backend.registerLocalFiles([res.pdfPath]);
      if (!refs[0]) throw new Error("未能加载编译生成的 PDF 产物");
      const bytes = await readLocalFileRefToBytes(env, refs[0]);
      const pdfDoc = await openPdfJsDocument(bytes);
      try {
        for (let i = 1; i <= pdfDoc.numPages; i += 1) {
          const page = await pdfDoc.getPage(i);
          const blob = await renderPdfPageToBlob(page, "image/png", 1, 1.5);
          rendered.push(URL.createObjectURL(blob));
        }
      } finally {
        await pdfDoc.destroy();
      }
      revokeAll();
      urlsRef.current = rendered;
      setPageUrls(rendered);
      setPageIdx((prev) => Math.min(prev, Math.max(0, rendered.length - 1)));
      const item = createOfficeFileFromBytes({
        name: "typst_compiled.pdf",
        bytes,
        localPath: res.pdfPath,
        sourceToolId: "doc-engine-convert",
        sourceLabel: "Typst 排版",
        meta: { pageCount: rendered.length },
      });
      setOutputPdf(item);
      onRecordHistory({
        toolId: "doc-engine-convert",
        toolName: "Typst 实时排版",
        inputNames: ["typst_source.typ"],
        outputNames: [item.name],
        summary: `Typst 编译 ${rendered.length} 页矢量 PDF (${res.elapsedMs} ms)`,
        status: "success",
      });
    } catch (err) {
      for (const u of rendered) URL.revokeObjectURL(u);
      onToast(err instanceof Error ? err.message : "Typst 编译失败", "error");
    } finally {
      setCompiling(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-2xs">
          <span className="font-semibold text-ink-muted">中文模板：</span>
          {TYPST_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => setSource(tpl.source)}
              className="rounded-lg border border-line bg-sidebar/60 px-2.5 py-1 font-medium text-ink transition hover:border-accent/55 hover:bg-accent-soft/45"
            >
              {tpl.label}
            </button>
          ))}
          {elapsedMs !== null && (
            <span className="rounded-md bg-emerald-500/[0.12] px-2 py-0.5 font-mono text-3xs font-semibold text-emerald-700 dark:text-emerald-300">
              {elapsedMs} ms
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {ready ? (
            <button
              type="button"
              disabled={compiling}
              onClick={() => void handleCompile()}
              className="om-btn-primary px-4 py-1.5 text-xs"
            >
              <Play className="h-3.5 w-3.5" />
              {compiling ? "编译中..." : "编译预览 (Ctrl+Enter)"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => runtime.onOpenEngines?.("typst")}
              className="om-btn-primary px-3.5 py-1.5 text-xs"
            >
              <Cpu className="h-3.5 w-3.5" />
              拉取 Typst 引擎 (~16 MB)
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface lg:col-span-6">
          <div className="border-b border-line bg-sidebar/50 px-3.5 py-2 text-2xs font-semibold text-ink-muted">
            Typst 源码编辑器（按 Ctrl+Enter 即刻编译）
          </div>
          <textarea
            value={source}
            onChange={(e) => setSource(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                void handleCompile();
              }
            }}
            className="om-scroll-stable min-h-[420px] flex-1 resize-none bg-transparent p-3.5 font-mono text-xs leading-6 text-ink outline-none"
          />
        </div>

        <div className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface lg:col-span-6">
          <div className="flex items-center justify-between gap-2 border-b border-line bg-sidebar/50 px-3.5 py-2 text-2xs">
            <span className="font-semibold text-ink-muted">多页矢量 PDF 预览</span>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => setZoom((z) => Math.max(60, z - 15))} className="om-icon-btn h-6 w-6" aria-label="缩小">
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="w-10 text-center font-mono text-2xs tabular-nums text-ink-muted">{zoom}%</span>
              <button type="button" onClick={() => setZoom((z) => Math.min(180, z + 15))} className="om-icon-btn h-6 w-6" aria-label="放大">
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              {pageUrls.length > 1 && (
                <>
                  <span className="mx-1 text-line">|</span>
                  <button
                    type="button"
                    disabled={pageIdx <= 0}
                    onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                    className="om-icon-btn h-6 w-6 disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-2xs tabular-nums text-ink-muted">
                    {pageIdx + 1}/{pageUrls.length}
                  </span>
                  <button
                    type="button"
                    disabled={pageIdx >= pageUrls.length - 1}
                    onClick={() => setPageIdx((p) => Math.min(pageUrls.length - 1, p + 1))}
                    className="om-icon-btn h-6 w-6 disabled:opacity-35"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="om-scroll-stable flex min-h-[420px] max-h-[540px] items-start justify-center overflow-auto bg-canvas/80 p-4">
            {pageUrls[pageIdx] ? (
              <img
                src={pageUrls[pageIdx]}
                alt={`Typst 第 ${pageIdx + 1} 页`}
                style={{ width: `${zoom}%` }}
                className={cn("max-w-none rounded-lg border border-line bg-white shadow-soft transition-[width] duration-150")}
              />
            ) : (
              <div className="flex h-full min-h-[360px] flex-col items-center justify-center gap-1.5 text-center text-xs text-ink-muted">
                <span>点击「编译预览」或按 Ctrl+Enter 毫秒级生成高清矢量 PDF</span>
                <span className="text-2xs text-ink-subtle">生成产物可直接另存，或接力送往「PDF 水印与骑缝章 / PDF 安全锁」</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {outputPdf && (
        <OutputActionBar
          outputs={[outputPdf]}
          currentToolId="doc-engine-convert"
          recommendedToolIds={["pdf-watermark-stamp", "pdf-security", "pdf-compress"]}
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, "success")}
        />
      )}
    </div>
  );
};
