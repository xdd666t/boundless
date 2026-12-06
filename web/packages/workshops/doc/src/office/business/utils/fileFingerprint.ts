import type { OfficeFileItem } from '../entities/types';

const FULL_HASH_LIMIT = 16_384;
const SAMPLE_CHUNK_SIZE = 4_096;

function updateFnv1a(hash: number, bytes: Uint8Array, start: number, end: number): number {
  let h = hash >>> 0;
  for (let i = start; i < end; i += 1) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Computes a fast FNV-1a content fingerprint.
 * Files <= 16 KB are hashed in full; larger files hash head + middle + tail 4 KB slices.
 */
export function computeBytesFingerprint(bytes: Uint8Array): string {
  const len = bytes.byteLength;
  let hash = 0x811c9dc5;
  if (len <= FULL_HASH_LIMIT) {
    hash = updateFnv1a(hash, bytes, 0, len);
  } else {
    const midStart = Math.max(0, Math.floor((len - SAMPLE_CHUNK_SIZE) / 2));
    hash = updateFnv1a(hash, bytes, 0, SAMPLE_CHUNK_SIZE);
    hash = updateFnv1a(hash, bytes, midStart, midStart + SAMPLE_CHUNK_SIZE);
    hash = updateFnv1a(hash, bytes, len - SAMPLE_CHUNK_SIZE, len);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function computeOfficeFileSignature(
  file: Pick<OfficeFileItem, 'name' | 'size' | 'bytes'>
): string {
  const normalizedName = file.name.trim().toLowerCase();
  const contentHash = computeBytesFingerprint(file.bytes);
  return `${normalizedName}|${file.size}|${contentHash}`;
}

export interface FileDedupeResult {
  nextFiles: OfficeFileItem[];
  addedCount: number;
  skippedCount: number;
}

/**
 * Deduplicates incoming files against the live `existing` list using content signatures.
 * Stateless by design: once removed from `existing`, the same file can be re-imported cleanly.
 */
export function dedupeOfficeFiles(
  existing: readonly OfficeFileItem[],
  incoming: readonly OfficeFileItem[]
): FileDedupeResult {
  const seen = new Set<string>(existing.map(computeOfficeFileSignature));
  const nextFiles = [...existing];
  let addedCount = 0;
  let skippedCount = 0;

  for (const item of incoming) {
    const sig = computeOfficeFileSignature(item);
    if (seen.has(sig)) {
      skippedCount += 1;
      continue;
    }
    seen.add(sig);
    nextFiles.push(item);
    addedCount += 1;
  }

  return { nextFiles, addedCount, skippedCount };
}

export function formatTrayImportNotice(
  result: { addedCount: number; skippedCount: number },
  verb = '加入'
): { text: string; level: 'success' | 'info' } {
  if (result.addedCount > 0 && result.skippedCount > 0) {
    return {
      text: `已${verb} ${result.addedCount} 个文件到暂存箱，跳过 ${result.skippedCount} 个重复文件`,
      level: 'info',
    };
  }
  if (result.addedCount > 0) {
    return {
      text: `已${verb} ${result.addedCount} 个文件到暂存箱`,
      level: 'success',
    };
  }
  return {
    text:
      result.skippedCount === 1
        ? '文件已在暂存箱中，已跳过'
        : `${result.skippedCount} 个文件已在暂存箱中，已跳过`,
    level: 'info',
  };
}
