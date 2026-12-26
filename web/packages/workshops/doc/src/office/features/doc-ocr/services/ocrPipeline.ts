import type { AppEnvironment } from "@boundless/workshop-sdk";
import type { OfficeFileItem } from "../../../business";
import { openPdfJsDocument, renderPdfPageToBlob } from "../../../shared/office-engines/pdfjs";
import type { OcrBoxBlock, OcrPageResult } from "../contracts";

async function measureImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
    img.onerror = () => resolve({ width: 1, height: 1 });
    img.src = url;
  });
}

async function ensureLocalImagePath(env: AppEnvironment, file: OfficeFileItem): Promise<string> {
  if (file.localPath) return file.localPath;
  const copy = new ArrayBuffer(file.bytes.byteLength);
  new Uint8Array(copy).set(file.bytes);
  const staged = await env.backend.stageFile(new File([copy], file.name, { type: file.mimeType }));
  return staged.path;
}

async function runSingleOcrCall(
  env: AppEnvironment,
  imagePath: string,
): Promise<{ plainText: string; markdown: string; blocks: OcrBoxBlock[]; elapsedMs: number }> {
  const res = (await env.backend.call("doc.runOCR", { imagePath })) as {
    plainText?: string;
    markdown?: string;
    blocks?: OcrBoxBlock[];
    elapsedMs?: number;
  };
  return {
    plainText: res.plainText ?? "",
    markdown: res.markdown ?? res.plainText ?? "",
    blocks: res.blocks ?? [],
    elapsedMs: res.elapsedMs ?? 0,
  };
}

export async function runOfflineOcrPipeline(params: {
  env: AppEnvironment;
  files: readonly OfficeFileItem[];
  pdfDpi: number;
  signal: AbortSignal;
  onProgress: (info: { current: number; total: number; stage: string }) => void;
}): Promise<OcrPageResult[]> {
  const { env, files, pdfDpi, signal, onProgress } = params;
  const results: OcrPageResult[] = [];
  const scale = Math.max(1.5, pdfDpi / 72);
  const fileCount = Math.max(1, files.length);
  let maxPct = 0;

  const emitProgress = (rawPct: number, stage: string) => {
    const clamped = Math.max(0, Math.min(100, Math.round(rawPct)));
    maxPct = Math.max(maxPct, clamped);
    onProgress({ current: maxPct, total: 100, stage });
  };

  try {
    for (let fi = 0; fi < files.length; fi += 1) {
      if (signal.aborted) throw new DOMException("已取消识别", "AbortError");
      const file = files[fi]!;
      const fileStart = (fi / fileCount) * 100;
      const fileSpan = 100 / fileCount;

      if (file.extension === "pdf") {
        emitProgress(fileStart, `正在解析扫描 PDF：${file.name}`);
        const pdfDoc = await openPdfJsDocument(file.bytes);
        try {
          const totalPages = Math.max(1, pdfDoc.numPages);
          for (let p = 1; p <= pdfDoc.numPages; p += 1) {
            if (signal.aborted) throw new DOMException("已取消识别", "AbortError");
            emitProgress(
              fileStart + ((p - 1) / totalPages) * fileSpan,
              `PaddleOCR 识别 ${file.name} 第 ${p}/${pdfDoc.numPages} 页...`,
            );
            const page = await pdfDoc.getPage(p);
            const pngBlob = await renderPdfPageToBlob(page, "image/png", 1, scale);
            if (signal.aborted) throw new DOMException("已取消识别", "AbortError");
            const pngName = `${file.name.replace(/\.pdf$/i, "")}_p${p}.png`;
            const staged = await env.backend.stageFile(new File([pngBlob], pngName, { type: "image/png" }));
            if (signal.aborted) throw new DOMException("已取消识别", "AbortError");
            const previewUrl = URL.createObjectURL(pngBlob);
            try {
              const dims = await measureImageDimensions(previewUrl);
              if (signal.aborted) throw new DOMException("已取消识别", "AbortError");
              const ocr = await runSingleOcrCall(env, staged.path);
              if (signal.aborted) throw new DOMException("已取消识别", "AbortError");
              results.push({
                id: `${file.id}-p${p}`,
                label: `${file.name} · 第 ${p} 页`,
                previewUrl,
                width: dims.width,
                height: dims.height,
                ...ocr,
              });
              emitProgress(
                fileStart + (p / totalPages) * fileSpan,
                `已完成 ${file.name} 第 ${p}/${pdfDoc.numPages} 页`,
              );
            } catch (err) {
              URL.revokeObjectURL(previewUrl);
              throw err;
            }
          }
        } finally {
          await pdfDoc.destroy();
        }
        continue;
      }

      emitProgress(fileStart, `PaddleOCR 识别图片：${file.name}`);
      const imgPath = await ensureLocalImagePath(env, file);
      if (signal.aborted) throw new DOMException("已取消识别", "AbortError");
      const copy = new ArrayBuffer(file.bytes.byteLength);
      new Uint8Array(copy).set(file.bytes);
      const previewUrl = URL.createObjectURL(new Blob([copy], { type: file.mimeType || "image/png" }));
      try {
        const dims = await measureImageDimensions(previewUrl);
        if (signal.aborted) throw new DOMException("已取消识别", "AbortError");
        const ocr = await runSingleOcrCall(env, imgPath);
        if (signal.aborted) throw new DOMException("已取消识别", "AbortError");
        results.push({
          id: file.id,
          label: file.name,
          previewUrl,
          width: dims.width,
          height: dims.height,
          ...ocr,
        });
        emitProgress(fileStart + fileSpan, `已完成图片：${file.name}`);
      } catch (err) {
        URL.revokeObjectURL(previewUrl);
        throw err;
      }
    }

    emitProgress(100, "识别完成");
    return results;
  } catch (err) {
    for (const item of results) {
      URL.revokeObjectURL(item.previewUrl);
    }
    throw err;
  }
}
