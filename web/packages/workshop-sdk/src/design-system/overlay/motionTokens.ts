export type MoteOverlayMotion = "modal" | "palette" | "drawer-right" | "drawer-left" | "lightbox";

export const MOTE_MOTION = {
  modalEnterMs: 220,
  modalExitMs: 165,
  paletteEnterMs: 190,
  paletteExitMs: 150,
  drawerEnterMs: 240,
  drawerExitMs: 185,
  lightboxEnterMs: 200,
  lightboxExitMs: 165,
  nudgeMs: 220,
  easingEnter: "cubic-bezier(0.16, 1, 0.3, 1)",
  easingExit: "cubic-bezier(0.4, 0, 1, 1)",
  backdropLight: "rgba(14, 18, 27, 0.46)",
  backdropDark: "rgba(6, 10, 18, 0.64)",
  backdropLightboxLight: "rgba(8, 11, 18, 0.82)",
  backdropLightboxDark: "rgba(4, 6, 12, 0.86)",
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function resolveMoteBackdropColor(kind: "default" | "lightbox" = "default"): string {
  if (typeof document !== "undefined") {
    const varName = kind === "lightbox" ? "--mote-backdrop-lightbox" : "--mote-backdrop";
    const computed = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
    if (computed) return computed;
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    if (kind === "lightbox") {
      return isDark ? MOTE_MOTION.backdropLightboxDark : MOTE_MOTION.backdropLightboxLight;
    }
    return isDark ? MOTE_MOTION.backdropDark : MOTE_MOTION.backdropLight;
  }
  return kind === "lightbox" ? MOTE_MOTION.backdropLightboxLight : MOTE_MOTION.backdropLight;
}
