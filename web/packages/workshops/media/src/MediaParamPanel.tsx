import React, { useCallback, useEffect, useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { SplitWorkbenchLayout, useMoteEscapeLayer } from "@boundless/workshop-sdk";

const MEDIA_NARROW_BREAKPOINT_PX = 880;

export function isMediaNarrowViewport(): boolean {
  return (
    typeof window !== "undefined" &&
    window.innerWidth > 0 &&
    window.innerWidth < MEDIA_NARROW_BREAKPOINT_PX
  );
}

export function useMediaNarrowViewport(): boolean {
  const [isNarrow, setIsNarrow] = useState(isMediaNarrowViewport);
  useEffect(() => {
    const onResize = () => setIsNarrow(isMediaNarrowViewport());
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return isNarrow;
}

export interface MediaCollapsibleWorkbenchProps {
  readonly sidebarWidthClass: string;
  readonly paramLabel?: string;
  readonly testId?: string;
  readonly sidebar: React.ReactNode;
  readonly footer?: React.ReactNode;
  readonly children: React.ReactNode;
}

/**
 * 音视频工坊参数栏响应式布局：宽屏 (>= 880px) 常驻左栏；窄屏 (< 880px) 默认收起为抽屉，保障主画布宽度充足。
 */
export const MediaCollapsibleWorkbench: React.FC<MediaCollapsibleWorkbenchProps> = ({
  sidebarWidthClass,
  paramLabel = "参数面板",
  testId = "media-params-toggle",
  sidebar,
  footer,
  children,
}) => {
  const isNarrow = useMediaNarrowViewport();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  useMoteEscapeLayer(isNarrow && drawerOpen, closeDrawer);

  useEffect(() => {
    if (!isNarrow && drawerOpen) {
      setDrawerOpen(false);
    }
  }, [isNarrow, drawerOpen]);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <SplitWorkbenchLayout
        sidebarWidthClass={sidebarWidthClass}
        sidebar={isNarrow ? undefined : sidebar}
        footer={footer}
      >
        <div className="flex h-full min-h-0 flex-col overflow-hidden">
          {isNarrow && (
            <div
              className="flex h-9 shrink-0 items-center justify-between px-3"
              style={{
                backgroundColor: "var(--mote-surface)",
                borderBottom: "1px solid var(--mote-border)",
              }}
            >
              <button
                type="button"
                data-testid={testId}
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen((v) => !v)}
                className="mote-focus-ring inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-xs font-medium cursor-pointer transition-colors hover:bg-[var(--mote-surface-hover)]"
                style={{
                  backgroundColor: "var(--mote-surface-subtle)",
                  color: "var(--mote-text-primary)",
                }}
              >
                <SlidersHorizontal size={12} />
                <span>{drawerOpen ? `收起${paramLabel}` : `展开${paramLabel}`}</span>
              </button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </div>
      </SplitWorkbenchLayout>

      {isNarrow && drawerOpen && (
        <>
          <div
            aria-hidden="true"
            data-testid="media-params-backdrop"
            onClick={closeDrawer}
            className="fixed inset-0 z-[1300] backdrop-blur-[2px]"
            style={{ backgroundColor: "var(--mote-backdrop)" }}
          />
          <aside
            data-testid="media-params-drawer"
            aria-label={paramLabel}
            className="fixed inset-y-0 left-0 z-[1350] flex h-full w-[280px] max-w-[85vw] flex-col overflow-hidden border-r"
            style={{
              backgroundColor: "var(--mote-rail-bg)",
              borderColor: "var(--mote-border)",
              boxShadow: "var(--mote-shadow-float)",
            }}
          >
            <div
              className="flex h-10 shrink-0 items-center justify-between px-3.5 text-xs font-semibold"
              style={{ borderBottom: "1px solid var(--mote-border)" }}
            >
              <span>{paramLabel}</span>
              <button
                type="button"
                aria-label={`关闭${paramLabel}`}
                onClick={closeDrawer}
                className="mote-focus-ring inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[8px] hover:bg-[var(--mote-surface-hover)]"
                style={{ color: "var(--mote-text-secondary)" }}
              >
                <X size={14} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{sidebar}</div>
          </aside>
        </>
      )}
    </div>
  );
};
