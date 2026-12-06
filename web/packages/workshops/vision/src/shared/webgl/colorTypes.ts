export interface ColorAdjustments {
  exposure: number;
  brightness: number;
  contrast: number;
  highlights: number;
  shadows: number;
  temperature: number;
  tint: number;
  vibrance: number;
  saturation: number;
  sharpen: number;
  vignette: number;
  grain: number;
  grayscale: number;
  invert: number;
}

export const DEFAULT_COLOR_ADJUSTMENTS: ColorAdjustments = {
  exposure: 0,
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  temperature: 0,
  tint: 0,
  vibrance: 0,
  saturation: 0,
  sharpen: 0,
  vignette: 0,
  grain: 0,
  grayscale: 0,
  invert: 0,
};

export interface FilmStylePreset {
  id: string;
  name: string;
  tag: string;
  category: 'film' | 'portrait' | 'landscape' | 'mono';
  adjustments: Partial<ColorAdjustments>;
}

export const FILM_STYLE_PRESETS: readonly FilmStylePreset[] = [
  {
    id: 'film-classic-chrome',
    name: '富士 Classic Chrome',
    tag: '胶片',
    category: 'film',
    adjustments: {
      exposure: 4,
      contrast: 16,
      highlights: -18,
      shadows: -8,
      temperature: 6,
      tint: -4,
      vibrance: -14,
      saturation: -18,
      sharpen: 14,
      vignette: 16,
      grain: 12,
    },
  },
  {
    id: 'film-portra-400',
    name: '柯达 Portra 400',
    tag: '人像',
    category: 'portrait',
    adjustments: {
      exposure: 8,
      brightness: 4,
      contrast: -6,
      highlights: -14,
      shadows: 18,
      temperature: 14,
      tint: 6,
      vibrance: 10,
      saturation: -6,
      vignette: 12,
      grain: 16,
    },
  },
  {
    id: 'film-teal-orange',
    name: '日系青橙',
    tag: '电影',
    category: 'film',
    adjustments: {
      exposure: 2,
      contrast: 18,
      highlights: -10,
      shadows: 12,
      temperature: -12,
      tint: -8,
      vibrance: 24,
      saturation: 8,
      sharpen: 10,
      vignette: 22,
    },
  },
  {
    id: 'film-fresh-airy',
    name: '清新通透',
    tag: '日系',
    category: 'landscape',
    adjustments: {
      exposure: 14,
      brightness: 8,
      contrast: -10,
      highlights: -16,
      shadows: 26,
      temperature: -8,
      tint: 4,
      vibrance: 14,
      saturation: -4,
      sharpen: 8,
    },
  },
  {
    id: 'film-leica-mono',
    name: '徕卡黑白',
    tag: '黑白',
    category: 'mono',
    adjustments: {
      exposure: 4,
      contrast: 34,
      highlights: -10,
      shadows: -14,
      sharpen: 24,
      vignette: 28,
      grain: 18,
      grayscale: 100,
    },
  },
  {
    id: 'film-warm-vintage',
    name: '暖调复古',
    tag: '复古',
    category: 'film',
    adjustments: {
      exposure: 4,
      brightness: 2,
      contrast: 10,
      highlights: -20,
      shadows: 14,
      temperature: 28,
      tint: 8,
      saturation: -12,
      vignette: 30,
      grain: 22,
    },
  },
  {
    id: 'film-cyber-neon',
    name: '赛博霓虹',
    tag: '赛博',
    category: 'film',
    adjustments: {
      exposure: -4,
      contrast: 32,
      highlights: 16,
      shadows: -12,
      temperature: -22,
      tint: 26,
      vibrance: 36,
      saturation: 24,
      sharpen: 18,
      vignette: 32,
    },
  },
  {
    id: 'film-morandi-mist',
    name: '莫兰迪柔雾',
    tag: '低饱和',
    category: 'portrait',
    adjustments: {
      exposure: 6,
      brightness: 6,
      contrast: -18,
      highlights: -22,
      shadows: 20,
      temperature: 6,
      vibrance: -20,
      saturation: -28,
      grain: 8,
    },
  },
  {
    id: 'film-hdr-crisp',
    name: 'HDR 锐利',
    tag: '风景',
    category: 'landscape',
    adjustments: {
      exposure: 4,
      contrast: 22,
      highlights: -28,
      shadows: 34,
      vibrance: 26,
      saturation: 12,
      sharpen: 42,
      vignette: 10,
    },
  },
  {
    id: 'film-night-cool',
    name: '夜色冷调',
    tag: '夜景',
    category: 'landscape',
    adjustments: {
      exposure: -8,
      contrast: 20,
      highlights: -14,
      shadows: 16,
      temperature: -30,
      tint: 6,
      vibrance: 16,
      saturation: -6,
      sharpen: 16,
      vignette: 36,
      grain: 10,
    },
  },
];

function clampNum(v: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeColorAdjustments(
  input: Partial<ColorAdjustments> | Record<string, number>
): ColorAdjustments {
  const raw = input as Record<string, unknown>;
  const sharpenInput = raw.sharpen ?? raw.clarity ?? 0;
  return {
    exposure: clampNum(raw.exposure, -100, 100),
    brightness: clampNum(raw.brightness, -100, 100),
    contrast: clampNum(raw.contrast, -100, 100),
    highlights: clampNum(raw.highlights, -100, 100),
    shadows: clampNum(raw.shadows, -100, 100),
    temperature: clampNum(raw.temperature, -100, 100),
    tint: clampNum(raw.tint, -100, 100),
    vibrance: clampNum(raw.vibrance, -100, 100),
    saturation: clampNum(raw.saturation, -100, 100),
    sharpen: clampNum(sharpenInput, 0, 100),
    vignette: clampNum(raw.vignette, 0, 100),
    grain: clampNum(raw.grain, 0, 100),
    grayscale: clampNum(raw.grayscale, 0, 100),
    invert: clampNum(raw.invert, 0, 100),
  };
}

export function isDefaultColorAdjustments(adj: ColorAdjustments): boolean {
  return (
    adj.exposure === 0 &&
    adj.brightness === 0 &&
    adj.contrast === 0 &&
    adj.highlights === 0 &&
    adj.shadows === 0 &&
    adj.temperature === 0 &&
    adj.tint === 0 &&
    adj.vibrance === 0 &&
    adj.saturation === 0 &&
    adj.sharpen === 0 &&
    adj.vignette === 0 &&
    adj.grain === 0 &&
    adj.grayscale === 0 &&
    adj.invert === 0
  );
}
