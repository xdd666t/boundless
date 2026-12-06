import React, { useState } from "react";
import { GripVertical, LayoutGrid, X } from "lucide-react";
import type { BoundlessWorkshopManifest } from "@boundless/fusion";
import { BoundlessIcon } from "@boundless/fusion/react";

export interface DemoSidebarProps {
  readonly collapsed: boolean;
  readonly activeRoute: string;
  readonly pinnedWorkshops: readonly BoundlessWorkshopManifest[];
  readonly transientWorkshop: BoundlessWorkshopManifest | null;
  readonly onSelectRoute: (id: string) => void;
  readonly onUnpin: (id: string) => void;
  readonly onReorderPinned: (fromIdx: number, toIdx: number) => void;
}

export const DemoSidebar: React.FC<DemoSidebarProps> = ({
  collapsed,
  activeRoute,
  pinnedWorkshops,
  transientWorkshop,
  onSelectRoute,
  onUnpin,
  onReorderPinned,
}) => {
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  return (
    <aside
      data-testid="demo-sidebar"
      className="flex h-full shrink-0 flex-col border-r transition-all duration-150"
      style={{
        width: collapsed ? 60 : 216,
        backgroundColor: "var(--demo-rail)",
        borderColor: "var(--demo-border)",
      }}
    >
      <div className="flex h-12 shrink-0 items-center gap-2.5 px-3.5">
        <span
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-black text-white"
          style={{ backgroundColor: "var(--demo-accent)" }}
        >
          无
        </span>
        {!collapsed && (
          <div className="min-w-0">
            <div className="truncate text-[14px] font-bold tracking-tight">Boundless</div>
            <div className="truncate text-[10px]" style={{ color: "var(--demo-muted)" }}>
              无界参考壳 · Fusion Demo
            </div>
          </div>
        )}
      </div>

      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-2 py-2">
        {pinnedWorkshops.length === 0 && !collapsed && (
          <div className="px-2 py-1 text-[11px]" style={{ color: "var(--demo-muted)" }}>
            暂未固定无界工坊
          </div>
        )}

        {pinnedWorkshops.map((ws, idx) => {
          const selected = activeRoute === ws.id;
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
              data-testid={`demo-nav-${ws.id}`}
              onClick={() => onSelectRoute(ws.id)}
              className="group relative flex h-10 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-[13px] font-medium transition-colors"
              style={{
                backgroundColor: selected ? "var(--demo-surface)" : "transparent",
                border: selected ? "1px solid var(--demo-border)" : "1px solid transparent",
                color: selected ? "var(--demo-text)" : "var(--demo-muted)",
              }}
              title={ws.label}
            >
              {selected && (
                <span
                  className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r"
                  style={{ backgroundColor: "var(--demo-accent)" }}
                />
              )}
              <BoundlessIcon iconKey={ws.iconKey} size={17} />
              {!collapsed && (
                <>
                  <span className="min-w-0 flex-1 truncate">{ws.shortLabel}</span>
                  <GripVertical
                    size={13}
                    className="opacity-0 transition-opacity group-hover:opacity-60"
                  />
                  <button
                    type="button"
                    aria-label={`移除 ${ws.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUnpin(ws.id);
                    }}
                    className="rounded p-0.5 opacity-0 transition-opacity hover:bg-black/10 group-hover:opacity-80"
                  >
                    <X size={12} />
                  </button>
                </>
              )}
            </div>
          );
        })}

        {transientWorkshop && (
          <button
            type="button"
            onClick={() => onSelectRoute(transientWorkshop.id)}
            className="relative flex h-10 items-center gap-2.5 rounded-xl px-2.5 text-[13px] font-medium"
            style={{
              backgroundColor: "var(--demo-surface)",
              border: "1px solid var(--demo-border)",
              color: "var(--demo-text)",
            }}
            title={transientWorkshop.label}
          >
            <span
              className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r"
              style={{ backgroundColor: "var(--demo-accent)" }}
            />
            <BoundlessIcon iconKey={transientWorkshop.iconKey} size={17} />
            {!collapsed && <span className="truncate">{transientWorkshop.shortLabel}</span>}
          </button>
        )}

        <div className="my-1" />

        <button
          type="button"
          data-testid="demo-nav-toolbox"
          onClick={() => onSelectRoute("toolbox")}
          className="relative flex h-10 items-center gap-2.5 rounded-xl px-2.5 text-[13px] font-medium transition-colors"
          style={{
            backgroundColor: activeRoute === "toolbox" ? "var(--demo-surface)" : "transparent",
            border: activeRoute === "toolbox" ? "1px solid var(--demo-border)" : "1px solid transparent",
            color: activeRoute === "toolbox" ? "var(--demo-text)" : "var(--demo-muted)",
          }}
          title="百宝箱"
        >
          {activeRoute === "toolbox" && (
            <span
              className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r"
              style={{ backgroundColor: "var(--demo-accent)" }}
            />
          )}
          <LayoutGrid size={17} />
          {!collapsed && <span>百宝箱</span>}
        </button>
      </nav>
    </aside>
  );
};
