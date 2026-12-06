const MIN_SEARCH_DIMENSION = 48;
const MIN_REVERSE_DIMENSION = 64;
const MAX_ASPECT_RATIO = 6.0;

export const WATERMARK_DOMAIN_BLACKLIST: readonly string[] = [
  '588ku.com',
  'qiantucdn.com',
  'ibaotu.com',
  'tukuppt.com',
  'aigei.com',
  'nipic.com',
  'ooopic.com',
  'vcg.com',
  'veer.com',
  '16pic.com',
  '90sheji.com',
  '699pic.com',
  '51miz.com',
  'ntimg.cn',
  '888ban.com',
];

const NOISE_PHRASE_REGEX =
  /(?:高清壁纸|无水印|原图下载|图片下载|免费下载|素材网|素材下载|百度贴吧|小红书|知乎|微博|哔哩哔哩|抖音|豆瓣|花瓣网|堆糖|千库网|摄图网|视觉中国)/gi;
const FILE_EXT_REGEX = /\.(?:gif|png|jpe?g|webp|bmp|svg)\b/gi;
const SITE_SUFFIX_REGEX =
  /\s*[-_|—–·/\\]\s*(?:百度|贴吧|微博|知乎|小红书|豆瓣|花瓣|堆糖|搜狗|腾讯|微信|QQ|B站|哔哩哔哩|图片|壁纸).*$/i;

export function cleanHtmlText(raw: unknown): string {
  return String(raw || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesHostSuffix(hostname: string, suffixes: readonly string[]): boolean {
  const clean = hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!clean) return false;
  return suffixes.some((suffix) => clean === suffix || clean.endsWith(`.${suffix}`));
}

export function isWatermarkImageUrl(rawUrl: string): boolean {
  const raw = String(rawUrl || '').trim().toLowerCase();
  if (!raw) return false;
  try {
    return matchesHostSuffix(new URL(raw).hostname, WATERMARK_DOMAIN_BLACKLIST);
  } catch {
    return WATERMARK_DOMAIN_BLACKLIST.some((domain) => raw.includes(domain));
  }
}

export function isAcceptableImageCandidate(
  item: { origUrl?: string; thumbUrl?: string; width?: number; height?: number },
  minDimension = MIN_SEARCH_DIMENSION
): boolean {
  if (!item.origUrl && !item.thumbUrl) return false;
  if (isWatermarkImageUrl(item.origUrl ?? '') || isWatermarkImageUrl(item.thumbUrl ?? '')) {
    return false;
  }
  const w = Number(item.width) || 0;
  const h = Number(item.height) || 0;
  if (w > 0 && h > 0) {
    if (w < minDimension || h < minDimension) return false;
    if (Math.max(w / h, h / w) > MAX_ASPECT_RATIO) return false;
  }
  return true;
}

export function isAcceptableReverseCandidate(item: {
  origUrl?: string;
  thumbUrl?: string;
  width?: number;
  height?: number;
}): boolean {
  return isAcceptableImageCandidate(item, MIN_REVERSE_DIMENSION);
}

export function cleanSearchSuggestions(list: readonly unknown[], limit = 10): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const text = cleanHtmlText(raw).slice(0, 48);
    if (!text || text.length < 2) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= limit) break;
  }
  return out;
}

function cleanSingleReverseKeyword(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let text = cleanHtmlText(raw)
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(SITE_SUFFIX_REGEX, '')
    .replace(FILE_EXT_REGEX, ' ')
    .replace(NOISE_PHRASE_REGEX, ' ')
    .replace(/[#@[\](){}<>【】（）《》「」『』"'`~!?！？，。、:;：；*+=|^]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > 16) {
    text = text.split(' ').filter((w) => w.length >= 2)[0] || text.slice(0, 16);
  }
  text = text.trim();
  if (text.length < 2 || /^\d+$/.test(text)) return '';
  return text;
}

export function extractCleanReverseKeywords(
  rawKeywords: readonly string[],
  fallbackTitles: readonly string[] = []
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of [...rawKeywords, ...fallbackTitles.slice(0, 6)]) {
    const clean = cleanSingleReverseKeyword(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 4) break;
  }
  return out;
}
