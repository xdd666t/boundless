import type {
  EncodedImageResult,
  TargetSizeSearchOptions,
  TargetSizeSearchResult,
} from './types';

/**
 * Binary-searches the highest quality within [minQuality, maxQuality] whose encoded size
 * does not exceed targetBytes (at most 7 encoder passes).
 */
export async function searchQualityForTargetSize(
  options: TargetSizeSearchOptions
): Promise<TargetSizeSearchResult> {
  const targetBytes = Math.max(1024, Math.round(options.targetBytes));
  const maxIterations = Math.max(1, Math.min(8, options.maxIterations ?? 7));
  let low = Math.max(1, Math.round(options.minQuality ?? 10));
  let high = Math.min(100, Math.round(options.maxQuality ?? 98));
  let bestUnder: { quality: number; result: EncodedImageResult } | null = null;
  let smallestOver: { quality: number; result: EncodedImageResult } | null = null;
  let iterations = 0;

  while (low <= high && iterations < maxIterations) {
    const mid = Math.floor((low + high) / 2);
    iterations += 1;
    const encoded = await options.encodeAtQuality(mid);
    const size = encoded.bytes.byteLength;
    if (size <= targetBytes) {
      bestUnder = { quality: mid, result: encoded };
      low = mid + 1;
    } else {
      if (!smallestOver || size < smallestOver.result.bytes.byteLength) {
        smallestOver = { quality: mid, result: encoded };
      }
      high = mid - 1;
    }
  }

  if (bestUnder) return { ...bestUnder, iterations, reached: true };
  if (smallestOver) return { ...smallestOver, iterations, reached: false };
  const fallback = await options.encodeAtQuality(low);
  return { result: fallback, quality: low, iterations: iterations + 1, reached: fallback.bytes.byteLength <= targetBytes };
}
