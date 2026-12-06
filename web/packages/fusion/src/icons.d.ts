export interface BoundlessIconDef {
    readonly viewBox: string;
    readonly paths: readonly string[];
}
export declare const BOUNDLESS_ICON_DEFS: Readonly<Record<string, BoundlessIconDef>>;
export declare function getBoundlessIconDef(iconKey: string): BoundlessIconDef;
/**
 * 为原生 HTML / Vue / 非 React 宿主生成内联 SVG 字符串。
 */
export declare function renderBoundlessIconSvg(iconKey: string, size?: number, strokeWidth?: number): string;
//# sourceMappingURL=icons.d.ts.map