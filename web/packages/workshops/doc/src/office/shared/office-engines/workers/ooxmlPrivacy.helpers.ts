import { XMLParser } from 'fast-xml-parser';

export interface OoxmlPrivacyFindingDto {
  category: 'core' | 'app' | 'custom' | 'comments' | 'revisions' | 'xmp' | 'thumbnail' | 'notes' | 'hidden-sheet';
  label: string;
  value: string;
  level: 'high' | 'medium' | 'low';
  manualCheckOnly?: boolean;
}

export interface OoxmlScrubOptionsDto {
  clearCoreProps: boolean;
  clearAppAndHistory: boolean;
  clearCommentsAndRevisions: boolean;
}

const CLEAN_CORE_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
  'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"></cp:coreProperties>';

const COMMENT_PATH_RE = /^(word\/comments\d*\.xml|xl\/comments\d*\.xml|ppt\/comments\/comment\d*\.xml)$/i;
const THUMBNAIL_PATH_RE = /^docProps\/thumbnail\.[a-z0-9]+$/i;
const NOTES_SLIDE_PATH_RE = /^ppt\/notesSlides\/notesSlide\d+\.xml$/i;

function extractText(val: unknown): string {
  if (typeof val === 'string' || typeof val === 'number') return String(val).trim();
  if (val && typeof val === 'object' && '#text' in (val as Record<string, unknown>)) {
    return String((val as Record<string, unknown>)['#text'] ?? '').trim();
  }
  return '';
}

function collectCoreFindings(coreRoot: Record<string, unknown> | undefined, findings: OoxmlPrivacyFindingDto[]): void {
  if (!coreRoot) return;
  const fields: Array<[string, string, OoxmlPrivacyFindingDto['level']]> = [
    ['dc:creator', '作者 (Creator)', 'high'],
    ['cp:lastModifiedBy', '最后修改人', 'high'],
    ['dc:title', '文档标题', 'low'],
    ['dc:subject', '主题', 'low'],
    ['cp:keywords', '关键词', 'medium'],
    ['dc:description', '备注摘要', 'medium'],
    ['dcterms:created', '创建时间', 'medium'],
    ['dcterms:modified', '修改时间', 'medium'],
  ];
  for (const [key, label, level] of fields) {
    const val = extractText(coreRoot[key]);
    if (val) findings.push({ category: 'core', label, value: val, level });
  }
}

function collectAppFindings(appRoot: Record<string, unknown> | undefined, findings: OoxmlPrivacyFindingDto[]): void {
  if (!appRoot) return;
  const fields: Array<[string, string, OoxmlPrivacyFindingDto['level']]> = [
    ['Company', '所属公司 (Company)', 'high'],
    ['Manager', '管理者 (Manager)', 'high'],
    ['Application', '编辑软件', 'low'],
    ['TotalTime', '累计编辑时长 (分钟)', 'medium'],
  ];
  for (const [key, label, level] of fields) {
    const val = extractText(appRoot[key]);
    if (val && val !== '0') findings.push({ category: 'app', label, value: val, level });
  }
}

function extractNonSlideNumNotesText(xml: string): string {
  const withoutSlideNumSp = xml.replace(/<p:sp\b[\s\S]*?<\/p:sp>/gi, (block) =>
    /<p:ph\b[^>]*type=["']sldNum["']/i.test(block) ? '' : block
  );
  const withoutSlideNumFld = withoutSlideNumSp.replace(
    /<a:fld\b[^>]*type=["']slidenum["'][^>]*>[\s\S]*?<\/a:fld>/gi,
    ''
  );
  const texts: string[] = [];
  for (const m of withoutSlideNumFld.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi)) {
    const t = (m[1] ?? '').trim();
    if (t) texts.push(t);
  }
  return texts.join('').trim();
}

function scrubNotesSlideXmlText(xml: string): string {
  const wipeBlock = (segment: string): string => {
    const savedFlds: string[] = [];
    const protectedXml = segment.replace(
      /<a:fld\b[^>]*type=["']slidenum["'][^>]*>[\s\S]*?<\/a:fld>/gi,
      (m) => {
        const idx = savedFlds.length;
        savedFlds.push(m);
        return `__OM_SLIDENUM_${idx}__`;
      }
    );
    const wiped = protectedXml.replace(/<a:t(?:\s[^>]*)?>[\s\S]*?<\/a:t>/gi, '<a:t></a:t>');
    return wiped.replace(/__OM_SLIDENUM_(\d+)__/g, (_m, i) => savedFlds[Number(i)] ?? '');
  };
  if (/<p:sp\b/i.test(xml)) {
    return xml.replace(/<p:sp\b[\s\S]*?<\/p:sp>/gi, (block) =>
      /<p:ph\b[^>]*type=["']sldNum["']/i.test(block) ? block : wipeBlock(block)
    );
  }
  return wipeBlock(xml);
}

function collectHiddenSheetsFinding(
  wbBytes: Uint8Array | undefined,
  dec: TextDecoder,
  attrParser: XMLParser,
  findings: OoxmlPrivacyFindingDto[]
): void {
  if (!wbBytes) return;
  const wbParsed = attrParser.parse(dec.decode(wbBytes)) as Record<string, unknown>;
  const sheetsRaw = ((wbParsed.workbook as Record<string, unknown> | undefined)?.sheets as Record<string, unknown> | undefined)?.sheet;
  const sheetList = Array.isArray(sheetsRaw) ? sheetsRaw : sheetsRaw ? [sheetsRaw] : [];
  const hiddenNames = (sheetList as Array<Record<string, unknown>>)
    .filter((sh) => {
      const st = String(sh['@_state'] ?? '').toLowerCase();
      return st === 'hidden' || st === 'veryhidden';
    })
    .map((sh) => String(sh['@_name'] ?? '未命名表'));
  if (hiddenNames.length > 0) {
    findings.push({
      category: 'hidden-sheet',
      label: '隐藏工作表（人工核查）',
      value: `含 ${hiddenNames.length} 个隐藏工作表（${hiddenNames.join('、')}）· 人工核查提醒，不自动删表以防破坏公式`,
      level: 'high',
      manualCheckOnly: true,
    });
  }
}

function collectCustomAndWorkbookFindings(
  entries: Record<string, Uint8Array>,
  dec: TextDecoder,
  attrParser: XMLParser,
  findings: OoxmlPrivacyFindingDto[]
): void {
  if (entries['docProps/custom.xml']) {
    const parsed = attrParser.parse(dec.decode(entries['docProps/custom.xml'])) as Record<string, unknown>;
    const rawProps = (parsed.Properties as Record<string, unknown> | undefined)?.property;
    const list = Array.isArray(rawProps) ? rawProps : rawProps ? [rawProps] : [];
    const names = (list as Array<Record<string, unknown>>).map((p) => String(p['@_name'] ?? '').trim()).filter(Boolean);
    if (list.length > 0) {
      const preview = names.slice(0, 3).join('、') + (names.length > 3 ? ' 等' : '');
      findings.push({
        category: 'custom',
        label: '自定义属性 (custom.xml)',
        value: preview ? `含 ${list.length} 项（${preview}）` : `含 ${list.length} 项自定义属性`,
        level: 'high',
      });
    }
  }
  const thumbs = Object.keys(entries).filter((p) => THUMBNAIL_PATH_RE.test(p));
  if (thumbs.length > 0) {
    findings.push({ category: 'thumbnail', label: '内嵌文档缩略图', value: `检出 ${thumbs.length} 张封面缩略图`, level: 'medium' });
  }
  collectHiddenSheetsFinding(entries['xl/workbook.xml'], dec, attrParser, findings);
}

function collectCommentsNotesAndRevisions(
  entries: Record<string, Uint8Array>,
  dec: TextDecoder,
  findings: OoxmlPrivacyFindingDto[]
): void {
  const commentFiles = Object.keys(entries).filter((p) => COMMENT_PATH_RE.test(p));
  if (commentFiles.length > 0) {
    findings.push({ category: 'comments', label: '隐藏批注文件', value: `检出 ${commentFiles.length} 个批注数据流`, level: 'high' });
  }
  let notesPagesWithText = 0;
  for (const [entryPath, data] of Object.entries(entries)) {
    if (NOTES_SLIDE_PATH_RE.test(entryPath) && extractNonSlideNumNotesText(dec.decode(data)).length > 0) {
      notesPagesWithText += 1;
    }
  }
  if (notesPagesWithText > 0) {
    findings.push({ category: 'notes', label: 'PPT 演讲者备注', value: `${notesPagesWithText} 页含演讲者备注文本`, level: 'high' });
  }
  if (entries['word/document.xml']) {
    const docXml = dec.decode(entries['word/document.xml']);
    const insCount = (docXml.match(/<w:ins\b/g) ?? []).length;
    const delCount = (docXml.match(/<w:del\b/g) ?? []).length;
    if (insCount + delCount > 0) {
      findings.push({
        category: 'revisions',
        label: 'Word 修订追踪痕迹',
        value: `新增修订 ${insCount} 处 · 删除修订 ${delCount} 处`,
        level: 'high',
      });
    }
  }
}

export function auditOoxmlEntries(entries: Record<string, Uint8Array>): OoxmlPrivacyFindingDto[] {
  const dec = new TextDecoder('utf-8');
  const parser = new XMLParser({ ignoreAttributes: true, trimValues: true });
  const attrParser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', trimValues: true });
  const findings: OoxmlPrivacyFindingDto[] = [];

  if (entries['docProps/core.xml']) {
    const parsed = parser.parse(dec.decode(entries['docProps/core.xml'])) as Record<string, unknown>;
    collectCoreFindings(parsed['cp:coreProperties'] as Record<string, unknown> | undefined, findings);
  }
  if (entries['docProps/app.xml']) {
    const parsed = parser.parse(dec.decode(entries['docProps/app.xml'])) as Record<string, unknown>;
    collectAppFindings(parsed.Properties as Record<string, unknown> | undefined, findings);
  }
  collectCustomAndWorkbookFindings(entries, dec, attrParser, findings);
  collectCommentsNotesAndRevisions(entries, dec, findings);
  return findings;
}

function cleanAppXmlTags(xml: string): string {
  return xml
    .replace(/<Company>[\s\S]*?<\/Company>/g, '<Company></Company>')
    .replace(/<Manager>[\s\S]*?<\/Manager>/g, '<Manager></Manager>')
    .replace(/<Application>[\s\S]*?<\/Application>/g, '<Application></Application>')
    .replace(/<TotalTime>[\s\S]*?<\/TotalTime>/g, '<TotalTime>0</TotalTime>');
}

function cleanWordDocCommentsAndRevisions(xml: string): string {
  return xml
    .replace(/<w:commentRangeStart\b[^>]*\/>/g, '')
    .replace(/<w:commentRangeEnd\b[^>]*\/>/g, '')
    .replace(/<w:commentReference\b[^>]*\/>/g, '')
    .replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '')
    .replace(/<w:ins\b[^>]*>([\s\S]*?)<\/w:ins>/g, '$1');
}

function scrubCustomAndThumbnails(
  next: Record<string, Uint8Array>,
  options: OoxmlScrubOptionsDto,
  dec: TextDecoder,
  enc: TextEncoder
): void {
  const dropCustom = options.clearCoreProps;
  const dropThumb = options.clearCoreProps || options.clearAppAndHistory;
  if (dropCustom) delete next['docProps/custom.xml'];
  if (dropThumb) {
    for (const key of Object.keys(next)) {
      if (THUMBNAIL_PATH_RE.test(key)) delete next[key];
    }
  }
  if ((dropCustom || dropThumb) && next['_rels/.rels']) {
    let rels = dec.decode(next['_rels/.rels']);
    if (dropCustom) rels = rels.replace(/<Relationship\b[^>]*custom\.xml[^>]*\/>/gi, '');
    if (dropThumb) rels = rels.replace(/<Relationship\b[^>]*thumbnail[^>]*\/>/gi, '');
    next['_rels/.rels'] = enc.encode(rels);
  }
  if ((dropCustom || dropThumb) && next['[Content_Types].xml']) {
    let ct = dec.decode(next['[Content_Types].xml']);
    if (dropCustom) ct = ct.replace(/<Override\b[^>]*custom\.xml[^>]*\/>/gi, '');
    if (dropThumb) ct = ct.replace(/<Override\b[^>]*thumbnail[^>]*\/>/gi, '');
    next['[Content_Types].xml'] = enc.encode(ct);
  }
}

export function scrubOoxmlEntries(
  entries: Record<string, Uint8Array>,
  options: OoxmlScrubOptionsDto
): Record<string, Uint8Array> {
  const dec = new TextDecoder('utf-8');
  const enc = new TextEncoder();
  const next: Record<string, Uint8Array> = { ...entries };

  if (options.clearCoreProps && next['docProps/core.xml']) {
    next['docProps/core.xml'] = enc.encode(CLEAN_CORE_XML);
  }
  if (options.clearAppAndHistory && next['docProps/app.xml']) {
    next['docProps/app.xml'] = enc.encode(cleanAppXmlTags(dec.decode(next['docProps/app.xml'])));
  }
  scrubCustomAndThumbnails(next, options, dec, enc);

  if (options.clearCommentsAndRevisions) {
    for (const key of Object.keys(next)) {
      if (COMMENT_PATH_RE.test(key)) {
        delete next[key];
      } else if (NOTES_SLIDE_PATH_RE.test(key)) {
        next[key] = enc.encode(scrubNotesSlideXmlText(dec.decode(next[key])));
      } else if (key.endsWith('.rels')) {
        const cleanedRels = dec.decode(next[key]).replace(/<Relationship\b[^>]*comments[^>]*\/>/gi, '');
        next[key] = enc.encode(cleanedRels);
      }
    }
    if (next['[Content_Types].xml']) {
      const cleanedCt = dec.decode(next['[Content_Types].xml']).replace(/<Override\b[^>]*comments[^>]*\/>/gi, '');
      next['[Content_Types].xml'] = enc.encode(cleanedCt);
    }
    if (next['word/document.xml']) {
      next['word/document.xml'] = enc.encode(cleanWordDocCommentsAndRevisions(dec.decode(next['word/document.xml'])));
    }
  }
  return next;
}
