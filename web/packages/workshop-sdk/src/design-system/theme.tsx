import React, { createContext, useContext, useEffect, useMemo, useState } from "react";

export type MoteThemeMode = "system" | "light" | "dark";

export interface AccentPreset {
  readonly id: string;
  readonly label: string;
  readonly hex: string;
}

export const AccentPresets: readonly AccentPreset[] = [
  { id: "cobalt", label: "深海钴蓝", hex: "#2563EB" },
  { id: "indigo", label: "静谧靛青", hex: "#4F46E5" },
  { id: "teal", label: "冷泉碧青", hex: "#0D9488" },
  { id: "violet", label: "星云紫罗", hex: "#7C3AED" },
  { id: "rose", label: "绯红珊瑚", hex: "#E11D48" },
  { id: "amber", label: "琥珀暖金", hex: "#D97706" },
];

export interface MoteThemeState {
  readonly themeMode: MoteThemeMode;
  readonly resolvedDark: boolean;
  readonly accentColor: string;
  readonly fontSize: 14 | 16 | 18;
  readonly uiScale: number;
  readonly applyAppearance: (patch: {
    themeMode?: MoteThemeMode;
    resolvedDark?: boolean | null;
    accentColor?: string;
    fontSize?: 14 | 16 | 18;
    uiScale?: number;
  }) => void;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  return [Number.isNaN(r) ? 37 : r, Number.isNaN(g) ? 99 : g, Number.isNaN(b) ? 235 : b];
}

function rgbTriplet(hex: string): string {
  const [r, g, b] = parseHexRgb(hex);
  return `${r} ${g} ${b}`;
}

function mixRgbTriplet(hex: string, baseHex: string, ratio: number): string {
  const [r1, g1, b1] = parseHexRgb(hex);
  const [r2, g2, b2] = parseHexRgb(baseHex);
  const r = Math.round(r1 * ratio + r2 * (1 - ratio));
  const g = Math.round(g1 * ratio + g2 * (1 - ratio));
  const b = Math.round(b1 * ratio + b2 * (1 - ratio));
  return `${r} ${g} ${b}`;
}

function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(lumA: number, lumB: number): number {
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function computeOnAccentColor(hex: string): string {
  const [r, g, b] = parseHexRgb(hex);
  const bgLum = relativeLuminance(r, g, b);
  const whiteContrast = contrastRatio(bgLum, 1);
  const inkContrast = contrastRatio(bgLum, relativeLuminance(15, 23, 42));
  return inkContrast >= whiteContrast ? "#0F172A" : "#FFFFFF";
}

export function adjustHexBrightness(hex: string, factor: number): string {
  const [r, g, b] = parseHexRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const nr = clamp(r * factor);
  const ng = clamp(g * factor);
  const nb = clamp(b * factor);
  return `#${nr.toString(16).padStart(2, "0")}${ng.toString(16).padStart(2, "0")}${nb.toString(16).padStart(2, "0")}`;
}

export function hexWithAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const ThemeContext = createContext<MoteThemeState | null>(null);

export const MoteThemeProvider: React.FC<{
  readonly initialThemeMode?: MoteThemeMode;
  readonly initialAccentColor?: string;
  readonly initialFontSize?: 14 | 16 | 18;
  readonly initialUIScale?: number;
  readonly children: React.ReactNode;
}> = ({
  initialThemeMode = "system",
  initialAccentColor = "#2563EB",
  initialFontSize = 14,
  initialUIScale = 100,
  children,
}) => {
  const [themeMode, setThemeMode] = useState<MoteThemeMode>(initialThemeMode);
  const [resolvedDarkOverride, setResolvedDarkOverride] = useState<boolean | null>(null);
  const [accentColor, setAccentColor] = useState<string>(initialAccentColor);
  const [fontSize, setFontSize] = useState<14 | 16 | 18>(initialFontSize);
  const [uiScale, setUIScale] = useState<number>(initialUIScale);
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, []);

  const resolvedDark =
    resolvedDarkOverride !== null
      ? resolvedDarkOverride
      : themeMode === "dark" || (themeMode === "system" && systemDark);
  const prevResolvedDarkRef = React.useRef<boolean | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const prevDark = prevResolvedDarkRef.current;
    const themeChanged = prevDark !== null && prevDark !== resolvedDark;
    prevResolvedDarkRef.current = resolvedDark;
    let raf1 = 0;
    let raf2 = 0;
    if (themeChanged) {
      root.dataset.themeSwitching = "true";
    }
    root.dataset.theme = resolvedDark ? "dark" : "light";
    root.classList.toggle("dark", resolvedDark);
    const hoverLightHex = adjustHexBrightness(accentColor, 0.88);
    const hoverDarkHex = adjustHexBrightness(accentColor, 1.12);
    const onAccentHex = computeOnAccentColor(accentColor);
    root.style.setProperty("--mote-accent", accentColor);
    root.style.setProperty("--mote-accent-hover-light", hoverLightHex);
    root.style.setProperty("--mote-accent-hover-dark", hoverDarkHex);
    root.style.setProperty("--mote-accent-soft-light", hexWithAlpha(accentColor, 0.1));
    root.style.setProperty("--mote-accent-soft-dark", hexWithAlpha(accentColor, 0.2));
    root.style.setProperty("--mote-accent-soft-strong-light", hexWithAlpha(accentColor, 0.16));
    root.style.setProperty("--mote-accent-soft-strong-dark", hexWithAlpha(accentColor, 0.3));
    root.style.setProperty("--mote-accent-ring-light", hexWithAlpha(accentColor, 0.28));
    root.style.setProperty("--mote-accent-ring-dark", hexWithAlpha(accentColor, 0.44));
    root.style.setProperty("--mote-on-accent", onAccentHex);
    root.style.setProperty("--mote-font-size-base", `${fontSize}px`);
    // 同步亮/暗两套 RGB 通道衍生变量，由 tokens.css 按 [data-theme="dark"] / .dark 切换，杜绝内联浅色值覆盖深色规则
    root.style.setProperty("--color-accent", rgbTriplet(accentColor));
    root.style.setProperty("--color-accent-hover-light", rgbTriplet(hoverLightHex));
    root.style.setProperty("--color-accent-hover-dark", rgbTriplet(hoverDarkHex));
    root.style.setProperty("--color-accent-contrast", rgbTriplet(onAccentHex));
    root.style.setProperty(
      "--color-accent-soft-light",
      mixRgbTriplet(accentColor, "#ffffff", 0.13),
    );
    root.style.setProperty(
      "--color-accent-soft-dark",
      mixRgbTriplet(accentColor, "#181e2b", 0.24),
    );
    root.style.setProperty(
      "--color-accent-ink-light",
      mixRgbTriplet(accentColor, "#0f172a", 0.72),
    );
    root.style.setProperty(
      "--color-accent-ink-dark",
      mixRgbTriplet(accentColor, "#ffffff", 0.42),
    );
    // 清理可能遗留的直写内联变量，确保 CSS 选择器始终掌控深浅切换
    root.style.removeProperty("--mote-accent-hover");
    root.style.removeProperty("--mote-accent-soft");
    root.style.removeProperty("--mote-accent-soft-strong");
    root.style.removeProperty("--mote-accent-ring");
    root.style.removeProperty("--color-accent-hover");
    root.style.removeProperty("--color-accent-soft");
    root.style.removeProperty("--color-accent-ink");
    // 严格通过根字号 rem 缩放界面，严禁 :root { zoom }
    const scaledRem = (16 * Math.max(85, Math.min(130, uiScale))) / 100;
    root.style.fontSize = `${scaledRem}px`;

    if (themeChanged) {
      void root.offsetHeight;
      if (typeof requestAnimationFrame === "function") {
        raf1 = requestAnimationFrame(() => {
          raf2 = requestAnimationFrame(() => {
            delete root.dataset.themeSwitching;
          });
        });
      } else {
        delete root.dataset.themeSwitching;
      }
    }

    return () => {
      if (raf1 && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf1);
      if (raf2 && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf2);
      if (themeChanged) {
        delete root.dataset.themeSwitching;
      }
    };
  }, [resolvedDark, accentColor, fontSize, uiScale]);

  const applyAppearance = React.useCallback(
    (patch: {
      themeMode?: MoteThemeMode;
      resolvedDark?: boolean | null;
      accentColor?: string;
      fontSize?: 14 | 16 | 18;
      uiScale?: number;
    }) => {
      if (patch.themeMode !== undefined) setThemeMode(patch.themeMode);
      if (patch.resolvedDark !== undefined) {
        setResolvedDarkOverride(patch.resolvedDark);
      } else if (patch.themeMode !== undefined) {
        setResolvedDarkOverride(null);
      }
      if (patch.accentColor !== undefined) setAccentColor(patch.accentColor);
      if (patch.fontSize !== undefined) setFontSize(patch.fontSize);
      if (patch.uiScale !== undefined) setUIScale(patch.uiScale);
    },
    [],
  );

  const value = useMemo<MoteThemeState>(
    () => ({
      themeMode,
      resolvedDark,
      accentColor,
      fontSize,
      uiScale,
      applyAppearance,
    }),
    [themeMode, resolvedDark, accentColor, fontSize, uiScale, applyAppearance],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useOptionalMoteTheme(): MoteThemeState | null {
  return useContext(ThemeContext);
}

export function useMoteTheme(): MoteThemeState {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useMoteTheme must be used inside MoteThemeProvider");
  }
  return ctx;
}
