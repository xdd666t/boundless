/**
 * Theme accent palette definitions and runtime CSS variable helpers.
 * All color tokens use space-separated RGB channels (Chromium 108+ safe).
 */

export const ACCENT_COLORS = [
  'iris',
  'ocean',
  'pine',
  'amber',
  'coral',
  'rose',
  'grape',
  'mono',
] as const;

export type AccentPreset = (typeof ACCENT_COLORS)[number];
export type CustomAccentColor = `#${string}`;
export type AccentColor = AccentPreset | CustomAccentColor;

export const DEFAULT_ACCENT_COLOR: AccentPreset = 'iris';
export const DEFAULT_CUSTOM_ACCENT_COLOR: CustomAccentColor = '#4f6bf6';

export interface AccentPaletteTokens {
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentInk: string;
  accentContrast: string;
}

export interface AccentOption {
  value: AccentPreset;
  label: string;
  previewLight: string;
  previewDark: string;
  light: AccentPaletteTokens;
  dark: AccentPaletteTokens;
}

export const ACCENT_OPTIONS: readonly AccentOption[] = [
  {
    value: 'iris',
    label: '鸢尾',
    previewLight: '#4f6bf6',
    previewDark: '#6982ff',
    light: {
      accent: '79 107 246',
      accentHover: '59 88 228',
      accentSoft: '231 236 255',
      accentInk: '48 79 216',
      accentContrast: '255 255 255',
    },
    dark: {
      accent: '105 130 255',
      accentHover: '128 150 255',
      accentSoft: '37 49 86',
      accentInk: '168 186 255',
      accentContrast: '255 255 255',
    },
  },
  {
    value: 'ocean',
    label: '海蓝',
    previewLight: '#2563eb',
    previewDark: '#3b82f6',
    light: {
      accent: '37 99 235',
      accentHover: '29 78 216',
      accentSoft: '219 234 254',
      accentInk: '29 78 216',
      accentContrast: '255 255 255',
    },
    dark: {
      accent: '59 130 246',
      accentHover: '96 165 250',
      accentSoft: '30 58 138',
      accentInk: '147 197 253',
      accentContrast: '255 255 255',
    },
  },
  {
    value: 'pine',
    label: '松绿',
    previewLight: '#047857',
    previewDark: '#10b981',
    light: {
      accent: '4 120 87',
      accentHover: '6 95 70',
      accentSoft: '209 250 229',
      accentInk: '6 95 70',
      accentContrast: '255 255 255',
    },
    dark: {
      accent: '16 185 129',
      accentHover: '52 211 153',
      accentSoft: '6 78 59',
      accentInk: '110 231 183',
      accentContrast: '255 255 255',
    },
  },
  {
    value: 'amber',
    label: '琥珀',
    previewLight: '#b45309',
    previewDark: '#d97706',
    light: {
      accent: '180 83 9',
      accentHover: '146 64 14',
      accentSoft: '254 243 199',
      accentInk: '146 64 14',
      accentContrast: '255 255 255',
    },
    dark: {
      accent: '217 119 6',
      accentHover: '245 158 11',
      accentSoft: '120 53 15',
      accentInk: '252 211 77',
      accentContrast: '255 255 255',
    },
  },
  {
    value: 'coral',
    label: '朱砂',
    previewLight: '#c2410c',
    previewDark: '#ea580c',
    light: {
      accent: '194 65 12',
      accentHover: '154 52 18',
      accentSoft: '255 237 213',
      accentInk: '154 52 18',
      accentContrast: '255 255 255',
    },
    dark: {
      accent: '234 88 12',
      accentHover: '249 115 22',
      accentSoft: '124 45 18',
      accentInk: '253 186 116',
      accentContrast: '255 255 255',
    },
  },
  {
    value: 'rose',
    label: '莓红',
    previewLight: '#e11d48',
    previewDark: '#f43f5e',
    light: {
      accent: '225 29 72',
      accentHover: '190 18 60',
      accentSoft: '255 228 230',
      accentInk: '190 18 60',
      accentContrast: '255 255 255',
    },
    dark: {
      accent: '244 63 94',
      accentHover: '251 113 133',
      accentSoft: '136 19 55',
      accentInk: '253 164 175',
      accentContrast: '255 255 255',
    },
  },
  {
    value: 'grape',
    label: '葡萄',
    previewLight: '#9333ea',
    previewDark: '#a855f7',
    light: {
      accent: '147 51 234',
      accentHover: '126 34 206',
      accentSoft: '243 232 255',
      accentInk: '126 34 206',
      accentContrast: '255 255 255',
    },
    dark: {
      accent: '168 85 247',
      accentHover: '192 132 252',
      accentSoft: '88 28 135',
      accentInk: '216 180 254',
      accentContrast: '255 255 255',
    },
  },
  {
    value: 'mono',
    label: '黑白',
    previewLight: '#18181b',
    previewDark: '#e4e4e7',
    light: {
      accent: '24 24 27',
      accentHover: '39 39 42',
      accentSoft: '228 228 231',
      accentInk: '24 24 27',
      accentContrast: '255 255 255',
    },
    dark: {
      accent: '228 228 231',
      accentHover: '244 244 245',
      accentSoft: '52 56 66',
      accentInk: '244 244 245',
      accentContrast: '15 23 42',
    },
  },
] as const;

const ACCENT_OPTION_MAP: Record<AccentPreset, AccentOption> = Object.fromEntries(
  ACCENT_OPTIONS.map((opt) => [opt.value, opt])
) as Record<AccentPreset, AccentOption>;

const HEX_SHORT_PATTERN = /^#([0-9a-f]{3})$/i;
const HEX_FULL_PATTERN = /^#([0-9a-f]{6})$/i;

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function mixRgb(
  base: readonly [number, number, number],
  target: readonly [number, number, number],
  targetWeight: number
): [number, number, number] {
  const w = Math.max(0, Math.min(1, targetWeight));
  return [
    clampChannel(base[0] * (1 - w) + target[0] * w),
    clampChannel(base[1] * (1 - w) + target[1] * w),
    clampChannel(base[2] * (1 - w) + target[2] * w),
  ];
}

function formatRgbToken(rgb: readonly [number, number, number]): string {
  return `${rgb[0]} ${rgb[1]} ${rgb[2]}`;
}

export function parseHexColor(value: unknown): CustomAccentColor | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const fullMatch = HEX_FULL_PATTERN.exec(trimmed);
  if (fullMatch) return `#${fullMatch[1].toLowerCase()}` as CustomAccentColor;
  const shortMatch = HEX_SHORT_PATTERN.exec(trimmed);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].toLowerCase().split('');
    return `#${r}${r}${g}${g}${b}${b}` as CustomAccentColor;
  }
  return null;
}

export function isCustomAccentColor(value: unknown): value is CustomAccentColor {
  return parseHexColor(value) !== null;
}

export function hexToRgb(hex: string): [number, number, number] {
  const normalized = parseHexColor(hex);
  if (!normalized) return [79, 107, 246];
  const num = Number.parseInt(normalized.slice(1), 16);
  return [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff];
}

export function rgbToHex(r: number, g: number, b: number): CustomAccentColor {
  const toHex = (n: number) => clampChannel(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}` as CustomAccentColor;
}

export function hslToHex(h: number, s: number, l: number): CustomAccentColor {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const light = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  const sector = Math.floor(hue / 60);
  const table: ReadonlyArray<[number, number, number]> = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ];
  const [r1, g1, b1] = table[sector] ?? [c, 0, x];
  return rgbToHex((r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255);
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const [rawR, rawG, rawB] = hexToRgb(hex);
  const [r, g, b] = [rawR / 255, rawG / 255, rawB / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;
  if (delta !== 0) {
    s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    if (max === r) h = (g - b) / delta + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
  }

  return {
    h: Math.round(((h % 360) + 360) % 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

export function getRelativeLuminance(r: number, g: number, b: number): number {
  const linearize = (channel: number) => {
    const srgb = clampChannel(channel) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

const DARK_CONTRAST_LUMINANCE = getRelativeLuminance(15, 23, 42);

export function getContrastRatio(lumA: number, lumB: number): number {
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function getContrastTextToken(r: number, g: number, b: number): '255 255 255' | '15 23 42' {
  const lum = getRelativeLuminance(r, g, b);
  return getContrastRatio(lum, DARK_CONTRAST_LUMINANCE) > getContrastRatio(1, lum)
    ? '15 23 42'
    : '255 255 255';
}

export function buildCustomAccentTokens(hex: string, isDark: boolean): AccentPaletteTokens {
  const rgb = hexToRgb(hex);
  const luminance = getRelativeLuminance(rgb[0], rgb[1], rgb[2]);

  if (isDark) {
    const accentRgb = luminance < 0.04 ? mixRgb(rgb, [226, 232, 240], 0.35) : rgb;
    const hoverRgb =
      luminance > 0.7 ? mixRgb(accentRgb, [15, 23, 42], 0.16) : mixRgb(accentRgb, [255, 255, 255], 0.18);
    return {
      accent: formatRgbToken(accentRgb),
      accentHover: formatRgbToken(hoverRgb),
      accentSoft: formatRgbToken(mixRgb(accentRgb, [15, 23, 42], 0.68)),
      accentInk: formatRgbToken(mixRgb(accentRgb, [255, 255, 255], 0.45)),
      accentContrast: getContrastTextToken(accentRgb[0], accentRgb[1], accentRgb[2]),
    };
  }

  const hoverRgb =
    luminance < 0.05 ? mixRgb(rgb, [255, 255, 255], 0.14) : mixRgb(rgb, [0, 0, 0], 0.16);
  const inkRgb =
    luminance > 0.5
      ? mixRgb(rgb, [0, 0, 0], 0.56)
      : luminance > 0.35
        ? mixRgb(rgb, [0, 0, 0], 0.38)
        : mixRgb(rgb, [0, 0, 0], 0.14);
  return {
    accent: formatRgbToken(rgb),
    accentHover: formatRgbToken(hoverRgb),
    accentSoft: formatRgbToken(mixRgb(rgb, [255, 255, 255], 0.86)),
    accentInk: formatRgbToken(inkRgb),
    accentContrast: getContrastTextToken(rgb[0], rgb[1], rgb[2]),
  };
}

export function normalizeAccentColor(value: unknown): AccentColor {
  if (typeof value !== 'string') return DEFAULT_ACCENT_COLOR;
  const normalized = value.trim().toLowerCase();
  if ((ACCENT_COLORS as readonly string[]).includes(normalized)) {
    return normalized as AccentPreset;
  }
  return parseHexColor(normalized) ?? DEFAULT_ACCENT_COLOR;
}

export function applyAccentColor(color: AccentColor, isDark: boolean): void {
  if (typeof document === 'undefined') return;
  const resolvedColor = normalizeAccentColor(color);
  const palette = isCustomAccentColor(resolvedColor)
    ? buildCustomAccentTokens(resolvedColor, isDark)
    : isDark
      ? ACCENT_OPTION_MAP[resolvedColor].dark
      : ACCENT_OPTION_MAP[resolvedColor].light;
  const root = document.documentElement;
  root.dataset.accent = resolvedColor;
  root.style.setProperty('--color-accent', palette.accent);
  root.style.setProperty('--color-accent-hover', palette.accentHover);
  root.style.setProperty('--color-accent-soft', palette.accentSoft);
  root.style.setProperty('--color-accent-ink', palette.accentInk);
  root.style.setProperty('--color-accent-contrast', palette.accentContrast);
}
