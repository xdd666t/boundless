import type {
  OnlineSearchAspectFilter,
  OnlineSearchProviderId,
  OnlineSearchSceneFilter,
  PlatformBridge,
  RawOnlineImageItem,
} from '../../../shared/platform';
import {
  CC_ONLY_PROVIDERS,
  DEFAULT_RACE_PROVIDERS,
  PROVIDER_LABEL_MAP,
  type OnlineImageItem,
  type SearchSourceMode,
  type SourceHealthItem,
} from '../types';
import { cleanHtmlText, isAcceptableImageCandidate } from './searchResultSanitizer';

export const PROVIDER_TIMEOUT_MS = 2500;

export function normalizeUrlDedupKey(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const cleanHost = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    const keptParams: string[] = [];
    for (const [k, v] of parsed.searchParams.entries()) {
      const low = k.toLowerCase();
      if (low === 'id' || low === 'pid' || low === 'f' || low === 'fm' || low === 'u') {
        keptParams.push(`${low}=${v}`);
      }
    }
    keptParams.sort();
    const qs = keptParams.length > 0 ? `?${keptParams.join('&')}` : '';
    return `${cleanHost}${cleanPath}${qs}`.toLowerCase();
  } catch {
    return trimmed.replace(/^https?:\/\//i, '').toLowerCase();
  }
}

export function rawToOnlineImageItem(raw: RawOnlineImageItem): OnlineImageItem {
  const width = Number(raw.width) || 0;
  const height = Number(raw.height) || 0;
  const maxDim = Math.max(width, height);
  const isHd = maxDim >= 1920;
  const format = (raw.format || 'jpg').toLowerCase();
  const isCcLicense = Boolean(raw.license) || raw.provider === 'wikimedia' || raw.provider === 'openverse';
  return {
    ...raw,
    title: cleanHtmlText(raw.title),
    width,
    height,
    format,
    isGif: Boolean(raw.isGif) || format === 'gif',
    isSvg: Boolean(raw.isSvg) || format === 'svg',
    isHd,
    isCcLicense,
    aspectRatio: width > 0 && height > 0 ? width / height : 4 / 3,
  };
}

export function resolveProvidersForMode(
  sourceMode: SearchSourceMode,
  sceneFilter: OnlineSearchSceneFilter
): OnlineSearchProviderId[] {
  if (sourceMode === 'cc') return [...CC_ONLY_PROVIDERS];
  if (sourceMode !== 'aggregate') return [sourceMode];
  if (sceneFilter === 'gif') {
    return ['bing', 'baidu', 'so360', 'huaban'];
  }
  return [...DEFAULT_RACE_PROVIDERS];
}

export function matchesSceneFilter(
  item: OnlineImageItem,
  filter: OnlineSearchSceneFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'gif') return item.isGif || item.format === 'gif';
  if (filter === 'hd') {
    if (item.width === 0 || item.height === 0) return true;
    return Math.max(item.width, item.height) >= 1280;
  }
  if (filter === 'transparent') {
    if (item.isGif) return false;
    return Boolean(item.isTransparentHint || item.format === 'png' || item.format === 'svg' || item.format === 'webp');
  }
  return true;
}

export function matchesAspectFilter(
  item: OnlineImageItem,
  filter: OnlineSearchAspectFilter
): boolean {
  if (filter === 'all') return true;
  if (item.width <= 0 || item.height <= 0) return true;
  const ratio = item.width / item.height;
  if (filter === 'wide') return ratio >= 1.18;
  if (filter === 'tall') return ratio <= 0.85;
  return ratio >= 0.8 && ratio <= 1.25;
}

function withTimeout<T>(promise: Promise<T>, ms: number, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export interface SearchRunOptions {
  query: string;
  page?: number;
  sceneFilter: OnlineSearchSceneFilter;
  aspectFilter: OnlineSearchAspectFilter;
  sourceMode: SearchSourceMode;
  timeoutMs?: number;
  onBatch: (
    items: OnlineImageItem[],
    meta: { requestId: number; done: boolean; hasMore: boolean }
  ) => void;
  onHealth?: (item: SourceHealthItem) => void;
}

interface SearchRunContext {
  bridge: PlatformBridge;
  opts: SearchRunOptions;
  query: string;
  page: number;
  providers: OnlineSearchProviderId[];
  requestId: number;
  controller: AbortController;
  isActive: () => boolean;
  seenKeys: Set<string>;
  items: OnlineImageItem[];
  hasMore: boolean;
}

function acceptFilteredItems(ctx: SearchRunContext, incoming: readonly OnlineImageItem[]): number {
  let added = 0;
  for (const item of incoming) {
    if (!isAcceptableImageCandidate(item)) continue;
    if (!matchesSceneFilter(item, ctx.opts.sceneFilter)) continue;
    if (!matchesAspectFilter(item, ctx.opts.aspectFilter)) continue;
    const key = normalizeUrlDedupKey(item.origUrl || item.thumbUrl);
    if (!key || ctx.seenKeys.has(key)) continue;
    ctx.seenKeys.add(key);
    ctx.items.push(item);
    added += 1;
  }
  return added;
}

async function runSingleProvider(
  ctx: SearchRunContext,
  provider: OnlineSearchProviderId
): Promise<void> {
  const startedAt = Date.now();
  const timeoutMs = ctx.opts.timeoutMs ?? PROVIDER_TIMEOUT_MS;
  try {
    const res = await withTimeout(
      ctx.bridge.searchOnlineImages({
        provider,
        query: ctx.query,
        page: ctx.page,
        sceneFilter: ctx.opts.sceneFilter,
        aspectFilter: ctx.opts.aspectFilter,
      }),
      timeoutMs,
      ctx.controller.signal
    );
    if (!ctx.isActive()) return;
    const mapped = res.items.map(rawToOnlineImageItem);
    if (res.hasMore) ctx.hasMore = true;
    const added = acceptFilteredItems(ctx, mapped);
    ctx.opts.onHealth?.({
      provider,
      label: PROVIDER_LABEL_MAP[provider],
      status: added > 0 ? 'ok' : 'empty',
      latencyMs: Date.now() - startedAt,
      itemCount: added,
    });
    if (added > 0) {
      ctx.opts.onBatch([...ctx.items], {
        requestId: ctx.requestId,
        done: false,
        hasMore: ctx.hasMore,
      });
    }
  } catch (err) {
    if (!ctx.isActive()) return;
    const msg = err instanceof Error ? err.message : String(err);
    ctx.opts.onHealth?.({
      provider,
      label: PROVIDER_LABEL_MAP[provider],
      status: msg.includes('Timeout') ? 'timeout' : 'error',
      latencyMs: Date.now() - startedAt,
      itemCount: 0,
      error: msg,
    });
  }
}

export function createSearchAggregator(bridge: PlatformBridge) {
  let currentRequestId = 0;
  let activeController: AbortController | null = null;

  function cancel(): void {
    currentRequestId += 1;
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  }

  async function run(opts: SearchRunOptions): Promise<void> {
    cancel();
    const requestId = currentRequestId;
    const controller = new AbortController();
    activeController = controller;
    const query = opts.query.trim();
    if (!query) {
      opts.onBatch([], { requestId, done: true, hasMore: false });
      return;
    }
    const ctx: SearchRunContext = {
      bridge,
      opts,
      query,
      page: opts.page ?? 1,
      providers: resolveProvidersForMode(opts.sourceMode, opts.sceneFilter),
      requestId,
      controller,
      isActive: () => requestId === currentRequestId && !controller.signal.aborted,
      seenKeys: new Set<string>(),
      items: [],
      hasMore: false,
    };
    await Promise.allSettled(ctx.providers.map((p) => runSingleProvider(ctx, p)));
    if (!ctx.isActive()) return;
    ctx.opts.onBatch([...ctx.items], {
      requestId: ctx.requestId,
      done: true,
      hasMore: ctx.hasMore,
    });
  }

  return { run, cancel };
}
