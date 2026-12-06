import type {
  OnlineSearchAspectFilter,
  OnlineSearchProviderId,
  OnlineSearchSceneFilter,
  RawOnlineImageItem,
  ReverseImageMatchKind,
} from '../../shared/platform';

export type SearchSourceMode = 'aggregate' | 'cc' | OnlineSearchProviderId;
export type ReverseCardBadge = 'hd-original' | 'original';

export interface OnlineImageItem extends RawOnlineImageItem {
  isHd: boolean;
  isCcLicense: boolean;
  aspectRatio: number;
  reverseMatchKind?: ReverseImageMatchKind;
  reverseBadge?: ReverseCardBadge;
  sourceDomain?: string;
}

export interface SearchProviderMeta {
  id: OnlineSearchProviderId;
  label: string;
  shortLabel: string;
  isCcOnly: boolean;
}

export const ONLINE_PROVIDER_METAS: readonly SearchProviderMeta[] = [
  { id: 'bing', label: 'Bing 图片', shortLabel: 'Bing', isCcOnly: false },
  { id: 'huaban', label: '花瓣灵感', shortLabel: '花瓣', isCcOnly: false },
  { id: 'baidu', label: '百度图片', shortLabel: '百度', isCcOnly: false },
  { id: 'sogou', label: '搜狗图片', shortLabel: '搜狗', isCcOnly: false },
  { id: 'so360', label: '360 图片', shortLabel: '360', isCcOnly: false },
  { id: 'wikimedia', label: 'Wikimedia CC', shortLabel: 'Wiki CC', isCcOnly: true },
  { id: 'openverse', label: 'Openverse CC', shortLabel: 'Openverse', isCcOnly: true },
];

export const PROVIDER_LABEL_MAP: Record<OnlineSearchProviderId, string> = {
  bing: 'Bing',
  huaban: '花瓣',
  baidu: '百度',
  sogou: '搜狗',
  so360: '360',
  wikimedia: 'Wikimedia',
  openverse: 'Openverse',
};

export const DEFAULT_RACE_PROVIDERS: readonly OnlineSearchProviderId[] = [
  'bing',
  'huaban',
  'baidu',
  'so360',
  'wikimedia',
];

export const CC_ONLY_PROVIDERS: readonly OnlineSearchProviderId[] = ['wikimedia', 'openverse'];

export const SCENE_FILTER_OPTIONS: ReadonlyArray<{
  value: OnlineSearchSceneFilter;
  label: string;
  title: string;
}> = [
  { value: 'all', label: '全部', title: '全部类型图片' },
  { value: 'hd', label: '高清', title: '优先检索高分辨率大图' },
  { value: 'transparent', label: '免扣', title: '优先检索透明 PNG / SVG 免扣素材' },
  { value: 'gif', label: 'GIF', title: '仅看 GIF 动态图片' },
];

export const ASPECT_FILTER_OPTIONS: ReadonlyArray<{
  value: OnlineSearchAspectFilter;
  label: string;
  shortLabel: string;
}> = [
  { value: 'all', label: '不限画幅', shortLabel: '画幅' },
  { value: 'wide', label: '横屏宽图', shortLabel: '横屏' },
  { value: 'tall', label: '竖屏长图', shortLabel: '竖屏' },
  { value: 'square', label: '方形构图', shortLabel: '方图' },
];

export const COLD_START_PROMPTS: ReadonlyArray<{
  label: string;
  query: string;
  scene?: OnlineSearchSceneFilter;
  aspect?: OnlineSearchAspectFilter;
}> = [
  { label: '极简渐变背景', query: '极简渐变背景', scene: 'hd', aspect: 'wide' },
  { label: '透明免扣图标', query: '图标 icon', scene: 'transparent' },
  { label: '4K 桌面壁纸', query: '4K 风景壁纸', scene: 'hd', aspect: 'wide' },
  { label: '商务插画', query: '扁平商务插画' },
  { label: '产品样机', query: 'mockup 样机展示', scene: 'hd' },
  { label: '矢量 Logo', query: 'minimalist logo', scene: 'transparent' },
  { label: '治愈风景', query: '治愈系天空风景', scene: 'hd' },
  { label: 'UI 灵感', query: '现代 UI 界面设计' },
];

export type SourceHealthStatus = 'ok' | 'empty' | 'timeout' | 'error';

export interface SourceHealthItem {
  provider: OnlineSearchProviderId;
  label: string;
  status: SourceHealthStatus;
  latencyMs: number;
  itemCount: number;
  error?: string;
}

export type AlphaVerdict =
  | 'true-alpha'
  | 'solid-white-bg'
  | 'fake-checkerboard'
  | 'opaque';

export interface AlphaInspectionResult {
  verdict: AlphaVerdict;
  transparentPercent: number;
  durationMs: number;
}

export interface BatchDownloadProgress {
  completed: number;
  total: number;
  label: string;
}

export function inferAspectFromDimensions(
  width: number,
  height: number
): OnlineSearchAspectFilter {
  if (width <= 0 || height <= 0) return 'all';
  const ratio = width / height;
  if (ratio >= 1.2) return 'wide';
  if (ratio <= 0.84) return 'tall';
  return 'square';
}
