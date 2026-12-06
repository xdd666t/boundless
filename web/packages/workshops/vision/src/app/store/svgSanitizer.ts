/**
 * DOM-level SVG XSS & external-resource sanitizer with strict fallback cleanup.
 * Blocks script execution, HTML entity protocol smuggling (e.g. java&#x73;cript:),
 * event handlers, <style>/<foreignObject>/<iframe>/<embed>/<object>, and external
 * tracking URLs (only in-document #anchors and non-SVG raster base64 data URIs pass).
 */

const FORBIDDEN_ELEMENTS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'embed',
  'object',
  'style',
  'applet',
  'base',
  'meta',
  'link',
]);

const URL_ATTRIBUTES = new Set(['href', 'xlink:href', 'src', 'action', 'formaction']);
const ANIMATION_ELEMENTS = new Set(['animate', 'set', 'animatetransform', 'animatemotion']);
const SAFE_ANCHOR_RE = /^#[a-zA-Z0-9._:-]+$/;
const SAFE_RASTER_DATA_URI_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=\s]+$/i;
const UNSAFE_STYLE_VALUE_RE = /url\s*\(|expression\s*\(|@import|javascript\s*:|vbscript\s*:/i;

function decodeBasicEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);?/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '\t')
    .replace(/&newline;/gi, '\n')
    .replace(/&amp;/gi, '&');
}

function isAllowedSvgResourceUrl(rawValue: string): boolean {
  const decoded = decodeBasicEntities(rawValue);
  const compact = decoded.replace(/[\x00-\x20\u007f]+/g, '').trim();
  if (!compact) return false;
  return SAFE_ANCHOR_RE.test(compact) || SAFE_RASTER_DATA_URI_RE.test(compact);
}

function sanitizeDomElementAttributes(el: Element): void {
  const attrs = Array.from(el.attributes);
  for (const attr of attrs) {
    const nameLower = attr.name.toLowerCase();
    const localLower = (attr.localName || attr.name).toLowerCase();
    if (nameLower.startsWith('on') || localLower.startsWith('on')) {
      el.removeAttribute(attr.name);
      continue;
    }
    if (URL_ATTRIBUTES.has(nameLower) || URL_ATTRIBUTES.has(localLower)) {
      if (!isAllowedSvgResourceUrl(attr.value)) {
        el.removeAttribute(attr.name);
      }
      continue;
    }
    if (localLower === 'style' && UNSAFE_STYLE_VALUE_RE.test(decodeBasicEntities(attr.value))) {
      el.removeAttribute(attr.name);
    }
  }
}

function shouldRemoveDomElement(el: Element): boolean {
  const tag = (el.localName || el.tagName || '').toLowerCase();
  if (FORBIDDEN_ELEMENTS.has(tag)) return true;
  if (ANIMATION_ELEMENTS.has(tag)) {
    const targetAttr = (el.getAttribute('attributeName') || '').trim().toLowerCase();
    if (URL_ATTRIBUTES.has(targetAttr) || targetAttr.startsWith('on')) return true;
  }
  return false;
}

function sanitizeSvgWithDomParser(raw: string): string | null {
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') return null;
  try {
    const doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
    if (
      doc.getElementsByTagName('parsererror').length > 0 ||
      doc.getElementsByTagNameNS('*', 'parsererror').length > 0
    ) {
      return null;
    }
    const root = doc.documentElement;
    if (!root || (root.localName || root.tagName || '').toLowerCase() !== 'svg') return null;

    const allNodes = Array.from(root.getElementsByTagName('*'));
    for (const node of allNodes) {
      if (shouldRemoveDomElement(node)) {
        node.parentNode?.removeChild(node);
      }
    }
    sanitizeDomElementAttributes(root);
    for (const node of Array.from(root.getElementsByTagName('*'))) {
      sanitizeDomElementAttributes(node);
    }
    return new XMLSerializer().serializeToString(root).trim();
  } catch {
    return null;
  }
}

function sanitizeSvgWithRegexFallback(raw: string): string {
  let cleaned = raw;
  for (const tag of FORBIDDEN_ELEMENTS) {
    cleaned = cleaned
      .replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'), '')
      .replace(new RegExp(`<${tag}\\b[^>]*\\/\\s*>`, 'gi'), '');
  }

  let prev = '';
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  }

  cleaned = cleaned.replace(
    /\s+((?:xlink:)?(?:href|src|action|formaction))\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (full, _attr: string, dq?: string, sq?: string, bare?: string) => {
      const val = dq ?? sq ?? bare ?? '';
      return isAllowedSvgResourceUrl(val) ? full : '';
    }
  );

  cleaned = cleaned.replace(
    /\s+style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (full, dq?: string, sq?: string) => {
      const val = dq ?? sq ?? '';
      return UNSAFE_STYLE_VALUE_RE.test(decodeBasicEntities(val)) ? '' : full;
    }
  );

  return cleaned.replace(/javascript\s*:/gi, '').trim();
}

export function sanitizeSvgMarkup(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  return sanitizeSvgWithDomParser(trimmed) ?? sanitizeSvgWithRegexFallback(trimmed);
}
