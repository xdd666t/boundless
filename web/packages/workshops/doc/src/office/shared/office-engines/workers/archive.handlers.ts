import { unzipSync, zipSync, type Zippable } from 'fflate';
import { sanitizeFileName } from '../fileFormat';
import {
  applyPptxMediaRewrite,
  inspectPptxEntries,
  inspectXlsxProtectionEntries,
  unlockXlsxProtectionEntries,
  type PptInspectRawDto,
  type SheetProtectionReportDto,
} from './ooxmlOffice.helpers';
import {
  auditOoxmlEntries,
  scrubOoxmlEntries,
  type OoxmlPrivacyFindingDto,
  type OoxmlScrubOptionsDto,
} from './ooxmlPrivacy.helpers';

export interface ArchiveZipEntryInput {
  name: string;
  data: Uint8Array | string;
}

export interface ArchiveZipEntryOutput {
  name: string;
  data: Uint8Array;
}

const textEncoder = new TextEncoder();

function normalizeZipPath(rawPath: string): string {
  const segments = rawPath
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => sanitizeFileName(seg, ''))
    .filter((seg) => Boolean(seg) && seg !== '.' && seg !== '..');
  return segments.length > 0 ? segments.join('/') : 'file.bin';
}

function deduplicateZipName(used: Set<string>, pathName: string): string {
  if (!used.has(pathName)) {
    used.add(pathName);
    return pathName;
  }
  const dotIdx = pathName.lastIndexOf('.');
  const stem = dotIdx > 0 ? pathName.slice(0, dotIdx) : pathName;
  const ext = dotIdx > 0 ? pathName.slice(dotIdx) : '';
  let counter = 2;
  let candidate = `${stem}_${counter}${ext}`;
  while (used.has(candidate)) {
    counter += 1;
    candidate = `${stem}_${counter}${ext}`;
  }
  used.add(candidate);
  return candidate;
}

function createZip(req: { entries: readonly ArchiveZipEntryInput[]; level?: 0 | 1 | 6 | 9 }): Uint8Array {
  const files: Zippable = {};
  const usedNames = new Set<string>();
  const level = req.level ?? 6;
  for (const entry of req.entries) {
    const safeName = deduplicateZipName(usedNames, normalizeZipPath(entry.name));
    const bytes = typeof entry.data === 'string' ? textEncoder.encode(entry.data) : entry.data;
    files[safeName] = [bytes, { level }];
  }
  return new Uint8Array(zipSync(files));
}

function extractZip(req: { bytes: Uint8Array; prefixFilter?: string }): ArchiveZipEntryOutput[] {
  const unpacked = unzipSync(req.bytes);
  const lowerPrefix = req.prefixFilter?.toLowerCase();
  const results: ArchiveZipEntryOutput[] = [];
  for (const [name, data] of Object.entries(unpacked)) {
    if (!name || name.endsWith('/')) continue;
    if (lowerPrefix && !name.toLowerCase().startsWith(lowerPrefix)) continue;
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    results.push({ name, data: copy });
  }
  return results;
}

function inspectXlsxProtections(req: { bytes: Uint8Array }): SheetProtectionReportDto {
  return inspectXlsxProtectionEntries(unzipSync(req.bytes));
}

function unlockXlsxProtections(req: { bytes: Uint8Array }): { bytes: Uint8Array; removedCount: number } {
  const { nextEntries, removedCount } = unlockXlsxProtectionEntries(unzipSync(req.bytes));
  return { bytes: new Uint8Array(zipSync(nextEntries, { level: 6 })), removedCount };
}

function inspectPptxPackage(req: { bytes: Uint8Array }): PptInspectRawDto {
  return inspectPptxEntries(unzipSync(req.bytes));
}

function repackPptxEntries(req: {
  bytes: Uint8Array;
  replacements: ReadonlyArray<{ entryPath: string; bytes: Uint8Array }>;
  renames: ReadonlyArray<readonly [string, string]>;
}): Uint8Array {
  const entries = unzipSync(req.bytes);
  const rewritten = applyPptxMediaRewrite(entries, req.replacements, req.renames);
  return new Uint8Array(zipSync(rewritten, { level: 6 }));
}

function auditOoxmlPrivacy(req: { bytes: Uint8Array }): OoxmlPrivacyFindingDto[] {
  return auditOoxmlEntries(unzipSync(req.bytes));
}

function scrubOoxmlPrivacy(req: { bytes: Uint8Array; options: OoxmlScrubOptionsDto }): Uint8Array {
  const cleaned = scrubOoxmlEntries(unzipSync(req.bytes), req.options);
  return new Uint8Array(zipSync(cleaned, { level: 6 }));
}

export const ARCHIVE_WORKER_HANDLERS = {
  createZip,
  extractZip,
  inspectXlsxProtections,
  unlockXlsxProtections,
  inspectPptxPackage,
  repackPptxEntries,
  auditOoxmlPrivacy,
  scrubOoxmlPrivacy,
};

export type ArchiveWorkerHandlers = typeof ARCHIVE_WORKER_HANDLERS;
