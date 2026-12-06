import { createOfficeFileFromBytes } from '../../../business';
import { loadArchiveWorkerClient } from '../../../shared/office-engines';
import { getFileExtension, stripFileExtension, toArrayBufferCopy } from '../../../shared/utils';
import type {
  PptMediaEntry,
  PptNotesViewMode,
  PptScanReport,
  PptSlideTextSummary,
} from '../types';
import { classifyPptxError } from './pptOoxmlRewrite';

const IMG_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'wma']);
const VIDEO_EXTS = new Set(['mp4', 'mov', 'avi', 'wmv', 'webm', 'mkv']);

function classifyMediaKind(ext: string): PptMediaEntry['kind'] {
  if (IMG_EXTS.has(ext)) return 'image';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (VIDEO_EXTS.has(ext)) return 'video';
  return 'other';
}

export function formatSlidesNotesByMode(
  slides: readonly PptSlideTextSummary[],
  title: string,
  mode: PptNotesViewMode
): { text: string; activeSlideCount: number } {
  const sections: string[] = [];
  for (const s of slides) {
    const body = s.slideText.trim();
    const notes = s.speakerNotes.trim();
    if (mode === 'notes-only') {
      if (!notes) continue;
      sections.push(`## 第 ${s.slideNumber} 页\n\n${notes}`);
      continue;
    }
    if (mode === 'outline-only') {
      if (!body) continue;
      sections.push(`## 第 ${s.slideNumber} 页\n\n${body}`);
      continue;
    }
    if (!body && !notes) continue;
    const lines = [`## 第 ${s.slideNumber} 页`];
    if (body) lines.push(`**幻灯片正文**\n\n${body}`);
    if (notes) lines.push(`**演讲者备注**\n\n${notes}`);
    sections.push(lines.join('\n\n'));
  }
  if (sections.length === 0) return { text: '', activeSlideCount: 0 };
  const suffix = mode === 'notes-only' ? '演讲提词稿' : mode === 'outline-only' ? '幻灯片大纲' : '讲稿与演讲者备注';
  return {
    text: [`# ${title} · ${suffix}`, ...sections].join('\n\n---\n\n'),
    activeSlideCount: sections.length,
  };
}

export function buildSlidesNotesMarkdown(slides: readonly PptSlideTextSummary[], title: string): string {
  return formatSlidesNotesByMode(slides, title, 'full').text;
}

export function estimateSpeechDuration(text: string): {
  charCount: number;
  minutes: number;
  seconds: number;
} {
  const cleaned = text
    .replace(/^#{1,6}\s+.*$/gm, '')
    .replace(/^---+$/gm, '')
    .replace(/\*\*(?:幻灯片正文|演讲者备注)\*\*/g, '')
    .replace(/\s+/g, '');
  const charCount = cleaned.length;
  if (charCount === 0) return { charCount: 0, minutes: 0, seconds: 0 };
  const totalSec = Math.max(1, Math.round((charCount / 220) * 60));
  return { charCount, minutes: Math.floor(totalSec / 60), seconds: totalSec % 60 };
}

function buildMediaEntry(entryPath: string, name: string, data: Uint8Array, baseName: string): PptMediaEntry {
  const ext = getFileExtension(name);
  const kind = classifyMediaKind(ext);
  const file = createOfficeFileFromBytes({ name: `${baseName}_${name}`, bytes: data, sourceLabel: 'PPT 素材提取' });
  const previewUrl =
    kind === 'image' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(new Blob([toArrayBufferCopy(data)], { type: file.mimeType || 'image/png' }))
      : null;
  return { path: entryPath, name, extension: ext, kind, size: data.byteLength, previewUrl, file };
}

function computeSizeBreakdown(
  mediaEntries: readonly PptMediaEntry[],
  archiveBytes: number
): PptScanReport['sizeBreakdown'] {
  const imageBytes = mediaEntries.filter((m) => m.kind === 'image').reduce((s, m) => s + m.size, 0);
  const avBytes = mediaEntries.filter((m) => m.kind === 'audio' || m.kind === 'video').reduce((s, m) => s + m.size, 0);
  const otherBytes = Math.max(0, archiveBytes - imageBytes - avBytes);
  return { totalBytes: imageBytes + avBytes + otherBytes, imageBytes, avBytes, otherBytes };
}

export async function inspectPptxPackage(
  bytes: Uint8Array,
  sourceName: string
): Promise<PptScanReport> {
  let raw: Awaited<ReturnType<Awaited<ReturnType<typeof loadArchiveWorkerClient>>['archiveWorkerClient']['call']>>;
  try {
    const { archiveWorkerClient } = await loadArchiveWorkerClient();
    raw = await archiveWorkerClient.call('inspectPptxPackage', { bytes });
  } catch (err) {
    throw new Error(classifyPptxError(err, sourceName, bytes));
  }
  const inspectData = raw as {
    mediaEntries: Array<{ path: string; name: string; data: Uint8Array }>;
    slides: PptSlideTextSummary[];
  };
  const baseName = stripFileExtension(sourceName);
  const mediaEntries = inspectData.mediaEntries
    .map((m) => buildMediaEntry(m.path, m.name, m.data, baseName))
    .sort((a, b) => b.size - a.size);

  return {
    slideCount: inspectData.slides.length,
    mediaEntries,
    slides: inspectData.slides,
    notesMarkdown: buildSlidesNotesMarkdown(inspectData.slides, baseName),
    sizeBreakdown: computeSizeBreakdown(mediaEntries, bytes.byteLength),
  };
}
