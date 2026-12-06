export interface BoundlessIconDef {
  readonly viewBox: string;
  readonly paths: readonly string[];
}

export const BOUNDLESS_ICON_DEFS: Readonly<Record<string, BoundlessIconDef>> = {
  image: {
    viewBox: "0 0 24 24",
    paths: [
      "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
      "M9 9a1.5 1.5 0 1 0 0 .01",
      "M21 15l-5-5L5 21",
    ],
  },
  "file-text": {
    viewBox: "0 0 24 24",
    paths: [
      "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z",
      "M14 2v6h6",
      "M16 13H8",
      "M16 17H8",
      "M10 9H8",
    ],
  },
  film: {
    viewBox: "0 0 24 24",
    paths: [
      "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
      "M7 4v16",
      "M17 4v16",
      "M2 12h20",
      "M2 8h5",
      "M17 8h5",
      "M2 16h5",
      "M17 16h5",
    ],
  },
  terminal: {
    viewBox: "0 0 24 24",
    paths: ["M4 17l6-6-6-6", "M12 19h8"],
  },
  cpu: {
    viewBox: "0 0 24 24",
    paths: [
      "M6 6h12v12H6z",
      "M9 9h6v6H9z",
      "M9 2v4",
      "M15 2v4",
      "M9 18v4",
      "M15 18v4",
      "M2 9h4",
      "M2 15h4",
      "M18 9h4",
      "M18 15h4",
    ],
  },
  layers: {
    viewBox: "0 0 24 24",
    paths: ["M12 2L2 7l10 5 10-5-10-5z", "M2 17l10 5 10-5", "M2 12l10 5 10-5"],
  },
};

export function getBoundlessIconDef(iconKey: string): BoundlessIconDef {
  return BOUNDLESS_ICON_DEFS[iconKey] ?? BOUNDLESS_ICON_DEFS.layers!;
}

/**
 * 为原生 HTML / Vue / 非 React 宿主生成内联 SVG 字符串。
 */
export function renderBoundlessIconSvg(iconKey: string, size = 18, strokeWidth = 1.75): string {
  const def = getBoundlessIconDef(iconKey);
  const paths = def.paths
    .map((d) => `<path d="${d}" />`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${def.viewBox}" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}
