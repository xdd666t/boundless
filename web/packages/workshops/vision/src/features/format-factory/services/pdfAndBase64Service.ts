import { PDFDocument } from '@cantoo/pdf-lib';
import type { ImageAsset } from '../../../business';
import { decodeImageToImageData, encodeImageData } from '../../../shared/wasm';
import type { PdfBuildOptions, PdfPagePreset } from '../types';

const PAGE_DIMENSIONS_PT: Record<Exclude<PdfPagePreset, 'fit'>, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

async function prepareEmbeddableBytes(
  asset: ImageAsset,
  quality: number
): Promise<{ type: 'png' | 'jpg'; bytes: Uint8Array }> {
  const fmt = asset.format.toLowerCase();
  if (fmt === 'png') return { type: 'png', bytes: asset.originalBytes };
  if (fmt === 'jpg' || fmt === 'jpeg') return { type: 'jpg', bytes: asset.originalBytes };

  const decoded = await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType, 2);
  const encoded = await encodeImageData(decoded.imageData, {
    format: decoded.hasAlpha ? 'png' : 'jpg',
    quality,
    pngLossy: false,
    oxipngLevel: 1,
    backgroundColor: '#ffffff',
  });
  return { type: encoded.format === 'png' ? 'png' : 'jpg', bytes: encoded.bytes };
}

export async function buildPdfFromAssets(
  assets: readonly ImageAsset[],
  options: PdfBuildOptions
): Promise<Uint8Array> {
  if (assets.length === 0) throw new Error('队列为空，无法生成 PDF');
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setCreator('Mote 视觉 AI 工坊');
  const margin = Math.max(0, Math.min(96, Math.round(options.marginPt)));

  for (const asset of assets) {
    const prepared = await prepareEmbeddableBytes(asset, options.quality);
    const embedded =
      prepared.type === 'png'
        ? await pdfDoc.embedPng(prepared.bytes)
        : await pdfDoc.embedJpg(prepared.bytes);
    const imgW = embedded.width;
    const imgH = embedded.height;

    if (options.pagePreset === 'fit') {
      const pageW = imgW + margin * 2;
      const pageH = imgH + margin * 2;
      const page = pdfDoc.addPage([pageW, pageH]);
      page.drawImage(embedded, { x: margin, y: margin, width: imgW, height: imgH });
    } else {
      const [pageW, pageH] = PAGE_DIMENSIONS_PT[options.pagePreset];
      const page = pdfDoc.addPage([pageW, pageH]);
      const availW = Math.max(32, pageW - margin * 2);
      const availH = Math.max(32, pageH - margin * 2);
      const scale = Math.min(availW / imgW, availH / imgH);
      const drawW = imgW * scale;
      const drawH = imgH * scale;
      page.drawImage(embedded, {
        x: (pageW - drawW) / 2,
        y: (pageH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
  }

  return pdfDoc.save();
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export interface Base64Snippets {
  dataUri: string;
  cssBg: string;
  markdown: string;
  htmlImg: string;
  charLength: number;
}

export function buildBase64Snippets(asset: ImageAsset): Base64Snippets {
  const bytes = asset.output?.bytes ?? asset.originalBytes;
  const mime = asset.output?.mimeType ?? asset.mimeType;
  const dataUri = `data:${mime};base64,${bytesToBase64(bytes)}`;
  return {
    dataUri,
    cssBg: `background-image: url("${dataUri}");`,
    markdown: `![${asset.name}](${dataUri})`,
    htmlImg: `<img src="${dataUri}" alt="${asset.name}" />`,
    charLength: dataUri.length,
  };
}
