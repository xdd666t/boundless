import { createWorkerClient } from "../../workers";
import pdfRenderWorkerUrl from "./pdfRender.worker.ts?worker&url";
import type { PdfRenderWorkerHandlers } from "./pdfRender.handlers";
import type { PdfWorkerCMapConfig } from "./pdfRenderPdf.helpers";

export function canUseOffscreenRenderWorker(): boolean {
  return typeof Worker === "function" && typeof OffscreenCanvas !== "undefined";
}

export async function resolveWorkerCMapConfig(): Promise<PdfWorkerCMapConfig> {
  const baseHref = typeof window !== "undefined" && window.location?.href ? window.location.href : "";
  let cMapUrl = "/cmaps/";
  let standardFontDataUrl = "/standard_fonts/";
  if (baseHref) {
    try {
      cMapUrl = new URL("/cmaps/", baseHref).href;
      standardFontDataUrl = new URL("/standard_fonts/", baseHref).href;
    } catch {
      cMapUrl = "/cmaps/";
      standardFontDataUrl = "/standard_fonts/";
    }
  }
  return { cMapUrl, standardFontDataUrl };
}

export const pdfRenderWorkerClient = createWorkerClient<PdfRenderWorkerHandlers>({
  name: "pdf-render",
  workerUrl: pdfRenderWorkerUrl,
  idleTimeoutMs: 120_000,
  loadFallbackHandlers:
    import.meta.env.MODE === "test"
      ? () => import("./pdfRender.handlers").then((m) => m.PDF_RENDER_WORKER_HANDLERS)
      : undefined,
});
