import pixelmatch from 'pixelmatch';
import { ssim } from 'ssim.js';
import { createImageDataCompat } from './decodeImage';
import type { QualityMetricsResult } from './types';

function computePsnr(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 100;
  let mseSum = 0;
  let count = 0;
  for (let i = 0; i < len; i += 4) {
    const dr = a[i] - b[i];
    const dg = a[i + 1] - b[i + 1];
    const db = a[i + 2] - b[i + 2];
    mseSum += dr * dr + dg * dg + db * db;
    count += 3;
  }
  const mse = mseSum / Math.max(1, count);
  if (mse <= 1e-9) return 100;
  return Number((10 * Math.log10((255 * 255) / mse)).toFixed(2));
}

function downsampleIfNeeded(img: ImageData, maxSide = 512): ImageData {
  if (img.width <= maxSide && img.height <= maxSide) return img;
  const scale = maxSide / Math.max(img.width, img.height);
  const w = Math.max(8, Math.round(img.width * scale));
  const h = Math.max(8, Math.round(img.height * scale));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const sy = Math.min(img.height - 1, Math.floor(y / scale));
    for (let x = 0; x < w; x += 1) {
      const sx = Math.min(img.width - 1, Math.floor(x / scale));
      const srcIdx = (sy * img.width + sx) * 4;
      const dstIdx = (y * w + x) * 4;
      out[dstIdx] = img.data[srcIdx];
      out[dstIdx + 1] = img.data[srcIdx + 1];
      out[dstIdx + 2] = img.data[srcIdx + 2];
      out[dstIdx + 3] = img.data[srcIdx + 3];
    }
  }
  return createImageDataCompat(out, w, h);
}

/**
 * Computes real perceptual SSIM (ssim.js), PSNR (dB), and pixel difference heatmap (pixelmatch).
 */
export function computeImageQualityMetrics(
  original: ImageData,
  processed: ImageData
): QualityMetricsResult {
  const width = Math.min(original.width, processed.width);
  const height = Math.min(original.height, processed.height);
  const diffBuffer = new Uint8ClampedArray(width * height * 4);

  const sameDims = original.width === processed.width && original.height === processed.height;
  const diffPixels = sameDims
    ? pixelmatch(original.data, processed.data, diffBuffer, width, height, {
        threshold: 0.08,
        includeAA: false,
        alpha: 0.25,
        diffColor: [244, 63, 94],
      })
    : width * height;

  const ssimOrig = downsampleIfNeeded(original);
  const ssimProc = downsampleIfNeeded(processed);
  let mssim = 1;
  if (ssimOrig.width === ssimProc.width && ssimOrig.height === ssimProc.height && ssimOrig.width >= 8 && ssimOrig.height >= 8) {
    const res = ssim(
      { data: ssimOrig.data, width: ssimOrig.width, height: ssimOrig.height },
      { data: ssimProc.data, width: ssimProc.width, height: ssimProc.height }
    );
    mssim = Math.max(0, Math.min(1, Number(res.mssim.toFixed(4))));
  }

  const psnr = sameDims ? computePsnr(original.data, processed.data) : 0;
  return {
    ssim: mssim,
    psnr,
    diffPixels,
    diffRatio: Number((diffPixels / Math.max(1, width * height)).toFixed(4)),
    diffImageData: createImageDataCompat(diffBuffer, width, height),
  };
}
