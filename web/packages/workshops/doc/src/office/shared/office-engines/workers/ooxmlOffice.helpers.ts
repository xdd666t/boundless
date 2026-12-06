import { XMLParser } from 'fast-xml-parser';

const SHEET_PROTECTION_RE = /<sheetProtection\b[^>]*\/>|<sheetProtection\b[^>]*>[\s\S]*?<\/sheetProtection>/g;
const WORKBOOK_PROTECTION_RE = /<workbookProtection\b[^>]*\/>|<workbookProtection\b[^>]*>[\s\S]*?<\/workbookProtection>/g;

export interface SheetProtectionEntryDto {
  sheetName: string;
  xmlPath: string;
}

export interface SheetProtectionReportDto {
  workbookProtected: boolean;
  protectedSheets: SheetProtectionEntryDto[];
}

export interface PptSlideTextSummaryDto {
  slideNumber: number;
  slideText: string;
  speakerNotes: string;
}

export interface RawPptMediaEntryDto {
  path: string;
  name: string;
  data: Uint8Array;
}

export interface PptInspectRawDto {
  mediaEntries: RawPptMediaEntryDto[];
  slides: PptSlideTextSummaryDto[];
}

function resolveSheetPathToNameMap(entries: Record<string, Uint8Array>): Map<string, string> {
  const map = new Map<string, string>();
  const wbBytes = entries['xl/workbook.xml'];
  const relsBytes = entries['xl/_rels/workbook.xml.rels'];
  if (!wbBytes || !relsBytes) return map;

  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });
  const dec = new TextDecoder('utf-8');
  const wbObj = parser.parse(dec.decode(wbBytes)) as Record<string, unknown>;
  const relsObj = parser.parse(dec.decode(relsBytes)) as Record<string, unknown>;

  const relsRoot = (relsObj.Relationships as Record<string, unknown> | undefined)?.Relationship;
  const relList = Array.isArray(relsRoot) ? relsRoot : relsRoot ? [relsRoot] : [];
  const ridToTarget = new Map<string, string>();
  for (const rel of relList as Array<Record<string, string>>) {
    if (rel['@_Id'] && rel['@_Target']) {
      const target = rel['@_Target'].replace(/^\/?/, '');
      ridToTarget.set(rel['@_Id'], target.startsWith('xl/') ? target : `xl/${target}`);
    }
  }

  const sheetsNode = ((wbObj.workbook as Record<string, unknown> | undefined)?.sheets as Record<string, unknown> | undefined)?.sheet;
  const sheetList = Array.isArray(sheetsNode) ? sheetsNode : sheetsNode ? [sheetsNode] : [];
  for (const sh of sheetList as Array<Record<string, string>>) {
    const rid = sh['@_r:id'];
    const target = rid ? ridToTarget.get(rid) : undefined;
    if (target && sh['@_name']) map.set(target, sh['@_name']);
  }
  return map;
}

export function inspectXlsxProtectionEntries(entries: Record<string, Uint8Array>): SheetProtectionReportDto {
  const dec = new TextDecoder('utf-8');
  const nameMap = resolveSheetPathToNameMap(entries);
  const wbXml = entries['xl/workbook.xml'] ? dec.decode(entries['xl/workbook.xml']) : '';
  WORKBOOK_PROTECTION_RE.lastIndex = 0;
  const workbookProtected = WORKBOOK_PROTECTION_RE.test(wbXml);

  const protectedSheets: SheetProtectionEntryDto[] = [];
  for (const [entryPath, data] of Object.entries(entries)) {
    if (!/^xl\/worksheets\/sheet\d+\.xml$/i.test(entryPath)) continue;
    const xml = dec.decode(data);
    SHEET_PROTECTION_RE.lastIndex = 0;
    if (SHEET_PROTECTION_RE.test(xml)) {
      protectedSheets.push({
        sheetName: nameMap.get(entryPath) ?? entryPath.replace(/^xl\/worksheets\//, ''),
        xmlPath: entryPath,
      });
    }
  }
  return { workbookProtected, protectedSheets };
}

export function unlockXlsxProtectionEntries(entries: Record<string, Uint8Array>): {
  nextEntries: Record<string, Uint8Array>;
  removedCount: number;
} {
  const dec = new TextDecoder('utf-8');
  const enc = new TextEncoder();
  const nextEntries: Record<string, Uint8Array> = { ...entries };
  let removedCount = 0;

  if (nextEntries['xl/workbook.xml']) {
    const xml = dec.decode(nextEntries['xl/workbook.xml']);
    const cleaned = xml.replace(WORKBOOK_PROTECTION_RE, () => {
      removedCount += 1;
      return '';
    });
    nextEntries['xl/workbook.xml'] = enc.encode(cleaned);
  }
  for (const [entryPath, data] of Object.entries(entries)) {
    if (!/^xl\/worksheets\/sheet\d+\.xml$/i.test(entryPath)) continue;
    const xml = dec.decode(data);
    const cleaned = xml.replace(SHEET_PROTECTION_RE, () => {
      removedCount += 1;
      return '';
    });
    if (cleaned !== xml) nextEntries[entryPath] = enc.encode(cleaned);
  }
  return { nextEntries, removedCount };
}

function isSlideNumPlaceholder(shapeObj: Record<string, unknown>): boolean {
  const nvSpPr = shapeObj['p:nvSpPr'] as Record<string, unknown> | undefined;
  const nvPr = nvSpPr?.['p:nvPr'] as Record<string, unknown> | undefined;
  const ph = nvPr?.['p:ph'];
  const phList = Array.isArray(ph) ? ph : ph ? [ph] : [];
  return phList.some((item) => {
    const typeVal = String((item as Record<string, unknown>)?.['@_type'] ?? '').toLowerCase();
    return typeVal === 'sldnum' || typeVal === 'slidenum';
  });
}

function isSlideNumField(fieldObj: Record<string, unknown>): boolean {
  const typeVal = String(fieldObj['@_type'] ?? '').toLowerCase();
  return typeVal === 'slidenum' || typeVal === 'sldnum';
}

function pushTextRunValue(val: unknown, sink: string[]): void {
  if (val === null || val === undefined) return;
  if (typeof val === 'string' || typeof val === 'number') {
    const clean = String(val).trim();
    if (clean) sink.push(clean);
    return;
  }
  if (Array.isArray(val)) {
    for (const item of val) pushTextRunValue(item, sink);
    return;
  }
  if (typeof val === 'object') {
    const textVal = (val as Record<string, unknown>)['#text'];
    if (typeof textVal === 'string' || typeof textVal === 'number') {
      const clean = String(textVal).trim();
      if (clean) sink.push(clean);
    }
  }
}

function collectCleanXmlTextNodes(node: unknown, sink: string[]): void {
  if (node === null || node === undefined || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectCleanXmlTextNodes(item, sink);
    return;
  }
  const obj = node as Record<string, unknown>;
  for (const [key, val] of Object.entries(obj)) {
    if (key.startsWith('@_') || key === '#text') continue;
    if (key === 'a:t' || key === 't') {
      pushTextRunValue(val, sink);
      continue;
    }
    if (key === 'p:sp') {
      const shapes = Array.isArray(val) ? val : [val];
      for (const sp of shapes) {
        if (sp && typeof sp === 'object' && !isSlideNumPlaceholder(sp as Record<string, unknown>)) {
          collectCleanXmlTextNodes(sp, sink);
        }
      }
      continue;
    }
    if (key === 'a:fld') {
      const fields = Array.isArray(val) ? val : [val];
      for (const fld of fields) {
        if (fld && typeof fld === 'object' && !isSlideNumField(fld as Record<string, unknown>)) {
          collectCleanXmlTextNodes(fld, sink);
        }
      }
      continue;
    }
    collectCleanXmlTextNodes(val, sink);
  }
}

export function inspectPptxEntries(entries: Record<string, Uint8Array>): PptInspectRawDto {
  const dec = new TextDecoder('utf-8');
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', trimValues: true });
  const mediaEntries: RawPptMediaEntryDto[] = [];
  const slideTextMap = new Map<number, string>();
  const notesTextMap = new Map<number, string>();

  for (const [entryPath, data] of Object.entries(entries)) {
    if (entryPath.toLowerCase().startsWith('ppt/media/') && data.byteLength > 0) {
      const copy = new Uint8Array(data.byteLength);
      copy.set(data);
      mediaEntries.push({
        path: entryPath,
        name: entryPath.slice(entryPath.lastIndexOf('/') + 1),
        data: copy,
      });
    } else if (/^ppt\/slides\/slide\d+\.xml$/i.test(entryPath)) {
      const texts: string[] = [];
      collectCleanXmlTextNodes(parser.parse(dec.decode(data)), texts);
      const m = entryPath.match(/slide(\d+)\.xml$/i);
      slideTextMap.set(m ? Number(m[1]) : 0, texts.join('\n'));
    } else if (/^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(entryPath)) {
      const texts: string[] = [];
      collectCleanXmlTextNodes(parser.parse(dec.decode(data)), texts);
      const m = entryPath.match(/notesSlide(\d+)\.xml$/i);
      notesTextMap.set(m ? Number(m[1]) : 0, texts.join('\n'));
    }
  }

  const allNums = Array.from(new Set([...slideTextMap.keys(), ...notesTextMap.keys()])).sort((a, b) => a - b);
  const slides: PptSlideTextSummaryDto[] = allNums.map((num) => ({
    slideNumber: num,
    slideText: slideTextMap.get(num) ?? '',
    speakerNotes: notesTextMap.get(num) ?? '',
  }));
  return { mediaEntries, slides };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function ensureJpgContentType(xml: string): string {
  if (/Extension\s*=\s*["']jpe?g["']/i.test(xml)) return xml;
  const tag = '<Default Extension="jpg" ContentType="image/jpeg"/>';
  return /<\/Types>/i.test(xml) ? xml.replace(/<\/Types>/i, `${tag}</Types>`) : xml;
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

export function applyPptxMediaRewrite(
  entries: Record<string, Uint8Array>,
  replacements: ReadonlyArray<{ entryPath: string; bytes: Uint8Array }>,
  renamesList: ReadonlyArray<readonly [string, string]>
): Record<string, Uint8Array> {
  const next: Record<string, Uint8Array> = { ...entries };
  for (const item of replacements) {
    next[item.entryPath] = item.bytes;
  }
  if (renamesList.length === 0) return next;

  const renames = new Map(renamesList);
  const dec = new TextDecoder('utf-8');
  const enc = new TextEncoder();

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
