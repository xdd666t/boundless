import type { StagedPptImage } from '../types';

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0];

export function isRgbaFullyOpaque(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 255) return false;
  }
  return rgba.length >= 4;
}

export function stripTrailingSlimSuffix(stem: string): string {
  return stem.replace(/(?:_瘦身版)+$/, '') || stem;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function ensureJpgContentType(xml: string): string {
  if (/Extension\s*=\s*["']jpe?g["']/i.test(xml)) return xml;
  const tag = '<Default Extension="jpg" ContentType="image/jpeg"/>';
  if (/<\/Types>/i.test(xml)) {
    return xml.replace(/<\/Types>/i, `${tag}</Types>`);
  }
  return xml;
}

function rewriteRelsXmlTargets(xml: string, renames: ReadonlyMap<string, string>): string {
  let out = xml;
  for (const [oldName, newName] of renames.entries()) {
    const escaped = escapeRegExp(oldName);
    const re = new RegExp(`(Target\\s*=\\s*["'][^"']*\\/media\\/)${escaped}(["'])`, 'g');
    out = out.replace(re, `$1${newName}$2`);
  }
  return out;
}

export function rewritePptxMediaExtensionInEntries(
  entries: Record<string, Uint8Array>,
  renames: ReadonlyMap<string, string>
): Record<string, Uint8Array> {
  if (renames.size === 0) return entries;
  const dec = new TextDecoder('utf-8');
  const enc = new TextEncoder();
  const next: Record<string, Uint8Array> = { ...entries };

  for (const [oldName, newName] of renames.entries()) {
    const oldKey = Object.keys(next).find((k) => k.toLowerCase() === `ppt/media/${oldName.toLowerCase()}`);
    if (oldKey) {
      const prefix = oldKey.slice(0, oldKey.lastIndexOf('/') + 1);
      const data = next[oldKey];
      delete next[oldKey];
      next[`${prefix}${newName}`] = data;
    }
  }

  for (const key of Object.keys(next)) {
    if (/^(?:ppt\/(?:.*\/)?)?_rels\/[^/]+\.rels$/i.test(key)) {
      const rawXml = dec.decode(next[key]);
      const updated = rewriteRelsXmlTargets(rawXml, renames);
      if (updated !== rawXml) next[key] = enc.encode(updated);
    }
  }

  const ctKey = Object.keys(next).find((k) => k.toLowerCase() === '[content_types].xml');
  if (ctKey) {
    const rawCt = dec.decode(next[ctKey]);
    const updatedCt = ensureJpgContentType(rawCt);
    if (updatedCt !== rawCt) next[ctKey] = enc.encode(updatedCt);
  }
  return next;
}

export function classifyPptxError(err: unknown, fileName?: string, bytes?: Uint8Array): string {
  const lower = (fileName ?? '').toLowerCase();
  if (lower.endsWith('.ppt') && !lower.endsWith('.pptx')) {
    return '检测到旧版二进制 .ppt 格式，本地离线引擎仅支持 .pptx，请用 PowerPoint/WPS 另存为 .pptx 后再试';
  }
  const hasOle = Boolean(bytes && bytes.byteLength >= 4 && OLE_MAGIC.every((b, i) => bytes[i] === b));
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (hasOle || /encrypted|password|cfb|drm/i.test(raw)) {
    return '该 PPTX 文件可能已加密保护或为旧版 .ppt，请解除打开密码或另存为标准 .pptx 后再载入';
  }
  return '无法解析此 .pptx 演示文稿（文件可能已损坏、内容为空或非标准压缩包），请确认文件完整后重试';
}

export function sortStagedPptImagesNaturally(items: readonly StagedPptImage[]): StagedPptImage[] {
  return [...items].sort((a, b) =>
    a.file.name.localeCompare(b.file.name, undefined, { numeric: true, sensitivity: 'base' })
  );
}
