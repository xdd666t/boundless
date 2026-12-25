import React, { useState } from "react";
import { LayoutGrid, PinOff, X } from "lucide-react";
import type { BoundlessWorkshopManifest } from "@boundless/fusion";
import { BoundlessIcon } from "@boundless/fusion/react";
import { BoundlessInfinityIcon } from "./DemoBoundlessBar";

export interface DemoSidebarProps {
  readonly collapsed: boolean;
  readonly isNarrow?: boolean;
  readonly drawerOpen?: boolean;
  readonly paused?: boolean;
  readonly activeRoute: string;
  readonly pinnedWorkshops: readonly BoundlessWorkshopManifest[];
  readonly pausedPinnedWorkshops?: readonly BoundlessWorkshopManifest[];
  readonly transientWorkshop: BoundlessWorkshopManifest | null;
  readonly activeJobsByWorkshop: Readonly<Record<string, number>>;
  readonly onSelectRoute: (id: string) => void;
  readonly onPausedItemClick?: (ws: BoundlessWorkshopManifest) => void;
  readonly onCloseDrawer?: () => void;
  readonly onUnpin: (id: string) => void;
  readonly onReorderPinned: (fromIdx: number, toIdx: number) => void;
}

export const DemoSidebar: React.FC<DemoSidebarProps> = ({
  collapsed,
  isNarrow = false,
  drawerOpen = false,
  paused = false,
  activeRoute,
  pinnedWorkshops,
  pausedPinnedWorkshops = [],
  transientWorkshop,
  activeJobsByWorkshop,
  onSelectRoute,
  onPausedItemClick,
  onCloseDrawer,
  onUnpin,
  onReorderPinned,
}) => {
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  if (isNarrow && !drawerOpen) {
    return null;
  }

  const effectiveCollapsed = isNarrow ? false : collapsed;
  const showingPaused = paused && pausedPinnedWorkshops.length > 0;

  const aside = (
    <aside
      data-testid="demo-sidebar"
      data-overlay-mode={isNarrow ? "true" : "false"}
      className={
        isNarrow
          ? "fixed inset-y-0 left-0 z-[1350] flex h-full w-[216px] shrink-0 flex-col border-r"
          : "flex h-full shrink-0 flex-col border-r transition-all duration-150"
      }
      style={{
        width: effectiveCollapsed ? 60 : 216,
        backgroundColor: "var(--demo-rail)",
        borderColor: "var(--demo-border)",
        boxShadow: isNarrow ? "var(--demo-shadow)" : undefined,
      }}
    >
      <div
        className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3.5"
        style={{ borderColor: "var(--demo-border)" }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
            style={{
              backgroundColor: "var(--demo-accent-solid-bg)",
              color: "var(--demo-accent-solid-fg)",
            }}
          >
            <BoundlessInfinityIcon size={16} />
          </span>
          {!effectiveCollapsed && (
            <div className="min-w-0">
              <div className="truncate text-[14px] font-bold tracking-tight">Boundless</div>
              <div className="truncate text-[10px]" style={{ color: "var(--demo-tertiary)" }}>
                无界工坊参考壳
              </div>
            </div>
          )}
        </div>
        {isNarrow && (
          <button
            type="button"
            data-testid="demo-sidebar-close-btn"
            aria-label="关闭侧栏"
            title="关闭侧栏"
            onClick={onCloseDrawer}
            className="demo-hover-btn inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px]"
            style={{ color: "var(--demo-muted)" }}
          >
            <X size={15} />
          </button>
        )}
      </div>

      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-2 py-2">
        {showingPaused && !effectiveCollapsed && (
          <div
            data-testid="demo-sidebar-paused-note"
            className="px-2 pb-1 text-[10px] font-semibold"
            style={{ color: "var(--demo-warning-fg)" }}
          >
            已暂停 · 保留 {pausedPinnedWorkshops.length} 项固定
          </div>
        )}

        {!showingPaused && pinnedWorkshops.length === 0 && !effectiveCollapsed && (
          <div className="px-2 py-1 text-[11px]" style={{ color: "var(--demo-tertiary)" }}>
            暂未固定无界工坊
          </div>
        )}

        {showingPaused &&
          pausedPinnedWorkshops.map((ws) => (
            <button
              key={ws.id}
              type="button"
              data-testid={`demo-nav-paused-${ws.id}`}
              aria-disabled="true"
              title={`${ws.label}（已暂停，点击提示恢复）`}
              onClick={() => {
                onPausedItemClick?.(ws);
                if (isNarrow) onCloseDrawer?.();
              }}
              className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-[10px] border border-transparent px-2.5 text-left text-[13px] font-medium opacity-55 transition-opacity hover:opacity-75"
              style={{ color: "var(--demo-muted)" }}
            >
              <span className="relative inline-flex shrink-0">
                <BoundlessIcon iconKey={ws.iconKey} size={17} />
              </span>
              {!effectiveCollapsed && (
                <>
                  <span className="min-w-0 flex-1 truncate">{ws.shortLabel}</span>
                  <span
                    className="shrink-0 rounded px-1 py-0.5 text-[9.5px] font-semibold"
                    style={{
                      backgroundColor: "var(--demo-warning-bg)",
                      color: "var(--demo-warning-fg)",
                    }}
                  >
                    已暂停
                  </span>
                </>
              )}
            </button>
          ))}

        {!showingPaused &&
          pinnedWorkshops.map((ws, idx) => {
            const selected = activeRoute === ws.id;
            const jobCount = activeJobsByWorkshop[ws.id] ?? 0;
            return (
              <div
                key={ws.id}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null && dragIndex !== idx) {
                    onReorderPinned(dragIndex, idx);
                  }
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                data-selected={selected ? "true" : "false"}
                className="demo-nav-row group relative flex h-9 items-center rounded-[10px] text-[13px] font-medium"
              >
                {selected && (
                  <span
                    className="pointer-events-none absolute left-0 top-2 bottom-2 w-[3px] rounded-r"
                    style={{ backgroundColor: "var(--demo-accent)" }}
                  />
                )}
                <button
                  type="button"
                  data-testid={`demo-nav-${ws.id}`}
                  data-selected={selected ? "true" : "false"}
                  onClick={() => onSelectRoute(ws.id)}
                  title={ws.label}
                  className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[10px] bg-transparent px-2.5 text-left text-inherit"
                >
                  <span className="relative inline-flex shrink-0">
                    <BoundlessIcon iconKey={ws.iconKey} size={17} />
                    {jobCount > 0 ? (
                      <span
                        className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full"
                        style={{ backgroundColor: "var(--demo-accent)" }}
                      />
                    ) : null}
                  </span>
                  {!effectiveCollapsed && <span className="min-w-0 flex-1 truncate">{ws.shortLabel}</span>}
                </button>
                {!effectiveCollapsed && (
                  <button
                    type="button"
                    aria-label={`取消固定 ${ws.label}`}
                    title="取消固定"
                    onClick={() => onUnpin(ws.id)}
                    className="demo-hover-btn mr-2 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded opacity-0 transition-opacity focus-visible:opacity-100 group-focus-within:opacity-90 group-hover:opacity-90"
                  >
                    <PinOff size={12} />
                  </button>
                )}
              </div>
            );
          })}

        {transientWorkshop && (
          <button
            type="button"
            onClick={() => onSelectRoute(transientWorkshop.id)}
            className="relative flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13px] font-medium"
            style={{
              backgroundColor: "var(--demo-surface)",
              border: "1px solid var(--demo-border)",
              color: "var(--demo-text)",
            }}
            title={transientWorkshop.label}
          >
            <span
              className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r"
              style={{ backgroundColor: "var(--demo-accent)" }}
            />
            <BoundlessIcon iconKey={transientWorkshop.iconKey} size={17} />
            {!effectiveCollapsed && <span className="truncate">{transientWorkshop.shortLabel}</span>}
          </button>
        )}

        <div className="my-1 border-t" style={{ borderColor: "var(--demo-divider)" }} />

        <button
          type="button"
          data-testid="demo-nav-toolbox"
          data-selected={activeRoute === "toolbox" ? "true" : "false"}
          onClick={() => onSelectRoute("toolbox")}
          className="demo-nav-row relative flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13px] font-medium"
          title="百宝箱"
        >
          {activeRoute === "toolbox" && (
            <span
              className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r"
              style={{ backgroundColor: "var(--demo-accent)" }}
            />
          )}
          <LayoutGrid size={17} />
          {!effectiveCollapsed && <span>百宝箱</span>}
        </button>
      </nav>
    </aside>
  );

  if (isNarrow) {
    return (
      <>
        <div
          aria-hidden="true"
          data-testid="demo-sidebar-backdrop"
          onClick={onCloseDrawer}
          className="demo-fade-in fixed inset-0 z-[1300] backdrop-blur-[2px]"
          style={{ backgroundColor: "var(--demo-backdrop)" }}
        />
        {aside}
      </>
    );
  }

  return aside;
};
