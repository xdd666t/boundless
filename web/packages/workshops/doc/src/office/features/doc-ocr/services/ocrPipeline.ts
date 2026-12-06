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

  try {
    for (let fi = 0; fi < files.length; fi += 1) {
      if (signal.aborted) throw new DOMException("已取消识别", "AbortError");
      const file = files[fi]!;

      if (file.extension === "pdf") {
        onProgress({ current: fi, total: files.length, stage: `正在解析扫描 PDF：${file.name}` });
        const pdfDoc = await openPdfJsDocument(file.bytes);
        try {
          const totalPages = pdfDoc.numPages;
          for (let p = 1; p <= totalPages; p += 1) {
            if (signal.aborted) throw new DOMException("已取消识别", "AbortError");
            onProgress({
              current: p - 1,
              total: totalPages,
              stage: `PaddleOCR 识别 ${file.name} 第 ${p}/${totalPages} 页...`,
            });
            const page = await pdfDoc.getPage(p);
            const pngBlob = await renderPdfPageToBlob(page, "image/png", 1, scale);
            const pngName = `${file.name.replace(/\.pdf$/i, "")}_p${p}.png`;
            const staged = await env.backend.stageFile(new File([pngBlob], pngName, { type: "image/png" }));
            const previewUrl = URL.createObjectURL(pngBlob);
            try {
              const dims = await measureImageDimensions(previewUrl);
              const ocr = await runSingleOcrCall(env, staged.path);
              results.push({
                id: `${file.id}-p${p}`,
                label: `${file.name} · 第 ${p} 页`,
                previewUrl,
                width: dims.width,
                height: dims.height,
                ...ocr,
              });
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

      onProgress({ current: fi, total: files.length, stage: `PaddleOCR 识别图片：${file.name}` });
      const imgPath = await ensureLocalImagePath(env, file);
      const copy = new ArrayBuffer(file.bytes.byteLength);
      new Uint8Array(copy).set(file.bytes);
      const previewUrl = URL.createObjectURL(new Blob([copy], { type: file.mimeType || "image/png" }));
      try {
        const dims = await measureImageDimensions(previewUrl);
        const ocr = await runSingleOcrCall(env, imgPath);
        results.push({
          id: file.id,
          label: file.name,
          previewUrl,
          width: dims.width,
          height: dims.height,
          ...ocr,
        });
      } catch (err) {
        URL.revokeObjectURL(previewUrl);
        throw err;
      }
    }

    return results;
  } catch (err) {
    for (const item of results) {
      URL.revokeObjectURL(item.previewUrl);
    }
    throw err;
  }
}
