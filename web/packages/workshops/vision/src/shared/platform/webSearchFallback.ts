import type {
  OnlineImageBinaryParams,
  OnlineImageBinaryResult,
  OnlineSearchQueryParams,
  OnlineSearchQueryResult,
  RawOnlineImageItem,
  ReverseImageSearchParams,
  ReverseImageSearchResult,
} from './types';

interface WebTokenEntry {
  origUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
}

const webTokenMap = new Map<string, WebTokenEntry>();
let webTokenSeq = 0;

function issueWebToken(entry: WebTokenEntry): string {
  webTokenSeq += 1;
  const token = `tok_web_${Date.now().toString(36)}_${webTokenSeq}`;
  if (webTokenMap.size >= 1000) {
    const oldest = webTokenMap.keys().next().value;
    if (oldest) webTokenMap.delete(oldest);
  }
  webTokenMap.set(token, entry);
  return token;
}

function isViteDevOrigin(): boolean {
  return (
    Boolean(import.meta.env.DEV) &&
    typeof window !== 'undefined' &&
    typeof window.location?.protocol === 'string' &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:')
  );
}

function inferExtFromMime(mimeType: string, fallbackUrl = ''): string {
  const m = mimeType.toLowerCase();
  if (m.includes('svg')) return 'svg';
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  if (m.includes('gif')) return 'gif';
  if (m.includes('avif')) return 'avif';
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
  if (/\.png(?:[?#]|$)/i.test(fallbackUrl)) return 'png';
  if (/\.webp(?:[?#]|$)/i.test(fallbackUrl)) return 'webp';
  if (/\.gif(?:[?#]|$)/i.test(fallbackUrl)) return 'gif';
  if (/\.svg(?:[?#]|$)/i.test(fallbackUrl)) return 'svg';
  return 'jpg';
}

async function queryViaDevMiddleware(
  params: OnlineSearchQueryParams
): Promise<OnlineSearchQueryResult> {
  const qs = new URLSearchParams({
    provider: params.provider,
    query: params.query,
    page: String(params.page ?? 1),
    sceneFilter: params.sceneFilter ?? 'all',
    aspectFilter: params.aspectFilter ?? 'all',
  });
  const resp = await fetch(`/__upm_search/query?${qs.toString()}`);
  const data = (await resp.json()) as OnlineSearchQueryResult & { error?: string };
  if (!resp.ok) throw new Error(data.error || `搜图接口异常 (HTTP ${resp.status})`);
  return data;
}

async function suggestViaDevMiddleware(query: string): Promise<string[]> {
  const qs = new URLSearchParams({ query });
  const resp = await fetch(`/__upm_search/suggest?${qs.toString()}`);
  if (!resp.ok) return [];
  const data = (await resp.json()) as { suggestions?: string[] };
  return Array.isArray(data.suggestions) ? data.suggestions : [];
}

async function fetchBinaryViaDevMiddleware(
  params: OnlineImageBinaryParams
): Promise<OnlineImageBinaryResult> {
  const qs = new URLSearchParams({
    assetToken: params.assetToken,
    preferThumb: params.preferThumb ? '1' : '0',
    strictOriginal: params.strictOriginal ? '1' : '0',
  });
  const resp = await fetch(`/__upm_search/binary?${qs.toString()}`);
  if (!resp.ok) {
    let msg = `图片下载失败 (HTTP ${resp.status})`;
    try {
      const errBody = (await resp.json()) as { error?: string };
      if (errBody.error) msg = errBody.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }
  const bytes = new Uint8Array(await resp.arrayBuffer());
  const mimeType = resp.headers.get('content-type') || 'image/png';
  return {
    bytes,
    mimeType,
    ext: resp.headers.get('x-upm-ext') || inferExtFromMime(mimeType),
    width: Number(resp.headers.get('x-upm-width')) || 0,
    height: Number(resp.headers.get('x-upm-height')) || 0,
    size: bytes.byteLength,
    degradedToThumb: resp.headers.get('x-upm-degraded-to-thumb') === '1',
  };
}

interface WikimediaPageRaw {
  pageid?: number;
  title?: string;
  imageinfo?: Array<Record<string, unknown>>;
}

function mapWikimediaPage(p: WikimediaPageRaw, index: number): RawOnlineImageItem | null {
  const info = p.imageinfo?.[0];
  const mime = String(info?.mime ?? '').toLowerCase();
  const origUrl = String(info?.url ?? '');
  if (!mime.startsWith('image/') || !origUrl) return null;
  const thumbUrl = String(info?.thumburl ?? origUrl);
  const width = Number(info?.width) || 0;
  const height = Number(info?.height) || 0;
  const format = inferExtFromMime(mime, origUrl);
  const extMeta = info?.extmetadata as Record<string, { value?: string }> | undefined;
  const rawLicense = String(extMeta?.LicenseShortName?.value ?? 'CC').replace(/<[^>]+>/g, '').trim();
  return {
    id: `wikimedia_${p.pageid ?? index}`,
    provider: 'wikimedia',
    title: String(p.title ?? '').replace(/^File:/i, ''),
    thumbUrl,
    origUrl,
    fallbackUrl: '',
    width,
    height,
    fileSize: Number(info?.size) || 0,
    format,
    mimeType: mime,
    isGif: format === 'gif',
    isSvg: format === 'svg',
    isTransparentHint: format === 'png' || format === 'svg',
    license: rawLicense || 'CC',
    assetToken: issueWebToken({ origUrl, thumbUrl, width, height }),
  };
}

async function queryWikimediaDirect(
  params: OnlineSearchQueryParams
): Promise<OnlineSearchQueryResult> {
  const offset = (Math.max(1, params.page ?? 1) - 1) * 24;
  let gsr = params.query.trim();
  if (params.sceneFilter === 'transparent') gsr = `${gsr} filemime:png`;
  else if (params.sceneFilter === 'gif') gsr = `${gsr} filemime:gif`;

  const qs = new URLSearchParams({
    action: 'query',
    format: 'json',
    origin: '*',
    generator: 'search',
    gsrnamespace: '6',
    gsrlimit: '24',
    gsroffset: String(offset),
    gsrsearch: gsr,
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiurlwidth: '480',
  });
  const resp = await fetch(`https://commons.wikimedia.org/w/api.php?${qs.toString()}`);
  if (!resp.ok) throw new Error(`Wikimedia 请求失败 (HTTP ${resp.status})`);
  const json = (await resp.json()) as { query?: { pages?: Record<string, WikimediaPageRaw> } };
  const pages = json.query?.pages ? Object.values(json.query.pages) : [];
  const items = pages
    .map((p, idx) => mapWikimediaPage(p, idx))
    .filter((item): item is RawOnlineImageItem => item !== null);
  return { provider: 'wikimedia', items, hasMore: items.length >= 6 };
}

async function queryOpenverseDirect(
  params: OnlineSearchQueryParams
): Promise<OnlineSearchQueryResult> {
  const qs = new URLSearchParams({
    q: params.query.trim(),
    page: String(Math.max(1, params.page ?? 1)),
    page_size: '24',
  });
  if (params.aspectFilter && params.aspectFilter !== 'all') {
    qs.set('aspect_ratio', params.aspectFilter);
  }
  if (params.sceneFilter === 'hd') qs.set('size', 'large');
  if (params.sceneFilter === 'transparent') qs.set('extension', 'png');

  const resp = await fetch(`https://api.openverse.org/v1/images/?${qs.toString()}`);
  if (!resp.ok) throw new Error(`Openverse 请求失败 (HTTP ${resp.status})`);
  const json = (await resp.json()) as { results?: Array<Record<string, unknown>> };
  const items: RawOnlineImageItem[] = [];
  for (const row of json.results ?? []) {
    const origUrl = String(row.url ?? '');
    if (!origUrl) continue;
    const thumbUrl = String(row.thumbnail ?? origUrl);
    const width = Number(row.width) || 0;
    const height = Number(row.height) || 0;
    const format = inferExtFromMime('', String(row.filetype ?? origUrl));
    const lic = String(row.license ?? 'CC').toUpperCase();
    const ver = String(row.license_version ?? '').trim();
    items.push({
      id: `openverse_${String(row.id ?? items.length)}`,
      provider: 'openverse',
      title: String(row.title ?? ''),
      thumbUrl,
      origUrl,
      fallbackUrl: thumbUrl !== origUrl ? thumbUrl : '',
      width,
      height,
      format,
      isGif: format === 'gif',
      isSvg: format === 'svg',
      isTransparentHint: format === 'png' || format === 'svg',
      license: lic === 'CC0' ? 'CC0' : ver ? `CC ${lic} ${ver}` : `CC ${lic}`,
      author: String(row.creator ?? '').trim() || undefined,
      assetToken: issueWebToken({ origUrl, thumbUrl, width, height }),
    });
  }
  return { provider: 'openverse', items, hasMore: items.length >= 6 };
}

async function downloadDirectFromWebToken(
  params: OnlineImageBinaryParams
): Promise<OnlineImageBinaryResult> {
  const entry = webTokenMap.get(params.assetToken);
  if (!entry) throw new Error('无效或过期的图片下载令牌');
  const strictOriginal = !params.preferThumb && Boolean(params.strictOriginal);
  const candidates = params.preferThumb
    ? [
        { url: entry.thumbUrl, degraded: false },
        { url: entry.origUrl, degraded: false },
      ]
    : strictOriginal
      ? [{ url: entry.origUrl, degraded: false }]
      : [
          { url: entry.origUrl, degraded: false },
          { url: entry.thumbUrl, degraded: entry.thumbUrl !== entry.origUrl },
        ];

  let lastErr: unknown = null;
  for (const cand of candidates) {
    if (!cand.url) continue;
    try {
      const resp = await fetch(cand.url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const mimeType = resp.headers.get('content-type') || 'image/png';
      if (mimeType.includes('text/html')) throw new Error('目标站点拦截了直连下载');
      const bytes = new Uint8Array(await resp.arrayBuffer());
      return {
        bytes,
        mimeType,
        ext: inferExtFromMime(mimeType, cand.url),
        width: entry.width,
        height: entry.height,
        size: bytes.byteLength,
        degradedToThumb: cand.degraded,
      };
    } catch (err) {
      lastErr = err;
    }
  }
  if (strictOriginal) {
    throw new Error('原图受源站防盗链拦截，无法获取原图（已拒绝降级为缩略图）');
  }
  throw lastErr instanceof Error ? lastErr : new Error('静态 Web 模式下下载原图失败');
}

async function reverseSearchViaDevMiddleware(
  params: ReverseImageSearchParams
): Promise<ReverseImageSearchResult> {
  const copy = new Uint8Array(params.bytes.byteLength);
  copy.set(params.bytes);
  const resp = await fetch('/__upm_search/reverse', {
    method: 'POST',
    headers: { 'Content-Type': params.mimeType || 'image/jpeg' },
    body: new Blob([copy.buffer], { type: params.mimeType || 'image/jpeg' }),
  });
  const data = (await resp.json()) as ReverseImageSearchResult & { error?: string };
  if (!resp.ok) throw new Error(data.error || `以图搜图暂不可用 (HTTP ${resp.status})`);
  return data;
}

export function createWebSearchOps() {
  return {
    async searchOnlineImages(params: OnlineSearchQueryParams): Promise<OnlineSearchQueryResult> {
      if (!params.query.trim()) {
        return { provider: params.provider, items: [], hasMore: false };
      }
      if (isViteDevOrigin()) {
        return queryViaDevMiddleware(params);
      }
      if (params.provider === 'wikimedia') return queryWikimediaDirect(params);
      if (params.provider === 'openverse') return queryOpenverseDirect(params);
      throw new Error('当前静态 Web 模式仅支持直连 Wikimedia 与 Openverse，完整多源搜图请在 Boundless 本地引擎/桌面端内使用');
    },
    async fetchSearchSuggestions(params: { query: string }): Promise<string[]> {
      if (!params.query.trim()) return [];
      if (isViteDevOrigin()) return suggestViaDevMiddleware(params.query);
      return [];
    },
    async fetchOnlineImageBinary(
      params: OnlineImageBinaryParams
    ): Promise<OnlineImageBinaryResult> {
      if (isViteDevOrigin() && !params.assetToken.startsWith('tok_web_')) {
        return fetchBinaryViaDevMiddleware(params);
      }
      return downloadDirectFromWebToken(params);
    },
    async searchOnlineImagesByImage(
      params: ReverseImageSearchParams
    ): Promise<ReverseImageSearchResult> {
      if (isViteDevOrigin()) {
        return reverseSearchViaDevMiddleware(params);
      }
      return {
        items: [],
        guessKeywords: [],
        engine: 'web-limited',
        webPreviewLimited: true,
      };
    },
  };
}
