import React, { useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Pin, Search } from "lucide-react";
import {
  createDefaultSpaces,
  DEFAULT_SPACE_ALL_ID,
  getToolById,
  getToolsForSpace,
  OFFICE_TOOLS,
  type ToolDefinition,
  type ToolId,
  type ToolSpace,
} from "../office/business";
import { MoteAnchoredSurface } from "@boundless/workshop-sdk";
import { CategoryIconGlyph } from "../office/shared/ui";
import { cn } from "../office/shared/utils";

const SPACE_PILL_LABELS: Record<string, string> = {
  "space-all": "全部",
  "space-pdf": "PDF",
  "space-word": "Word",
  "space-excel": "表格",
  "space-ppt-sec": "PPT 与安全",
  "space-native": "本地引擎",
};

export interface WorkspaceToolSwitcherProps {
  activeTool: ToolDefinition;
  pinnedToolIds: readonly ToolId[];
  keptToolIds: readonly ToolId[];
  toolQueueCounts: Partial<Record<ToolId, number>>;
  onSelectTool: (toolId: ToolId) => void;
  onOpenCommandPalette: () => void;
}

const SwitcherToolRow: React.FC<{
  tool: ToolDefinition;
  active: boolean;
  pinned: boolean;
  keptBackground: boolean;
  queueCount: number;
  onClick: () => void;
}> = ({ tool, active, pinned, keptBackground, queueCount, onClick }) => (
  <button
    type="button"
    role="menuitem"
    data-testid={`doc-switcher-item-${tool.id}`}
    onClick={onClick}
    className={cn(
      "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
      active ? "bg-accent-soft font-semibold text-accent-ink" : "text-ink hover:bg-surface-hover",
    )}
  >
    <span className={cn("shrink-0", active ? "text-accent-ink" : "text-ink-muted")}>
      <CategoryIconGlyph icon={tool.icon} className="h-3.5 w-3.5" />
    </span>
    <span className="min-w-0 flex-1 truncate">{tool.shortName}</span>
    {keptBackground && (
      <span
        data-testid={`switcher-keepalive-dot-${tool.id}`}
        title="已保留工作现场，切回秒恢复"
        className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500/85"
      />
    )}
    {queueCount > 0 && (
      <span className="shrink-0 rounded-full bg-accent/15 px-1.5 py-[1px] font-mono text-3xs font-semibold tabular-nums text-accent-ink">
        {queueCount}
      </span>
    )}
    {pinned && !active && <Pin className="h-3 w-3 shrink-0 text-ink-subtle" />}
    {active && <Check className="h-3.5 w-3.5 shrink-0 text-accent-ink" />}
  </button>
);

export const WorkspaceToolSwitcher: React.FC<WorkspaceToolSwitcherProps> = ({
  activeTool,
  pinnedToolIds,
  keptToolIds,
  toolQueueCounts,
  onSelectTool,
  onOpenCommandPalette,
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [filterSpaceId, setFilterSpaceId] = useState<string>(DEFAULT_SPACE_ALL_ID);

  const spaces = useMemo<ToolSpace[]>(() => createDefaultSpaces(), []);
  const selectedSpace = useMemo(
    () => spaces.find((s) => s.id === filterSpaceId) ?? spaces[0] ?? null,
    [spaces, filterSpaceId],
  );
  const pinnedSet = useMemo(() => new Set(pinnedToolIds), [pinnedToolIds]);
  const keptSet = useMemo(() => new Set(keptToolIds), [keptToolIds]);
  const pinnedTools = useMemo(() => pinnedToolIds.map((id) => getToolById(id)).filter(Boolean), [pinnedToolIds]);

  const filteredTools = useMemo(() => {
    if (filterSpaceId === DEFAULT_SPACE_ALL_ID) {
      return pinnedTools.length > 0 ? OFFICE_TOOLS.filter((t) => !pinnedSet.has(t.id)) : OFFICE_TOOLS;
    }
    return getToolsForSpace(selectedSpace);
  }, [filterSpaceId, selectedSpace, pinnedSet, pinnedTools.length]);

  const pickTool = (toolId: ToolId) => {
    setOpen(false);
    onSelectTool(toolId);
  };

  return (
    <div className="flex min-w-0 items-center gap-2">
      <button
        ref={triggerRef}
        type="button"
        data-testid="doc-tool-switcher-trigger"
        onClick={() => setOpen((v) => !v)}
        aria-label="切换文档与 Office 工坊"
        aria-expanded={open}
        title={`${activeTool.name}（点击速切全部 15 大工坊）`}
        className={cn(
          "flex h-7 min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-0 transition-colors hover:bg-surface-hover",
          open && "bg-surface-hover",
        )}
      >
        <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent-ink">
          <CategoryIconGlyph icon={activeTool.icon} className="h-3.5 w-3.5" />
        </div>
        <h1 className="truncate text-sm font-bold text-ink" title={activeTool.name}>
          {activeTool.name}
        </h1>
        {activeTool.badge && (
          <span className="hidden shrink-0 rounded-md bg-accent-soft px-1.5 py-0.5 text-3xs font-semibold text-accent-ink sm:inline-block">
            {activeTool.badge}
          </span>
        )}
        <ChevronDown
          className={cn("h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-150", open && "rotate-180")}
          strokeWidth={2}
        />
      </button>

      <MoteAnchoredSurface
        open={open}
        anchor={triggerRef.current}
        ignoreOutsideRefs={[triggerRef]}
        onClose={() => setOpen(false)}
        side="bottom"
        align="start"
        sideOffset={6}
        role="menu"
        ariaLabel="工坊速切菜单"
        className="om-animate-menu w-[336px] rounded-xl border border-line bg-surface p-2 shadow-popover"
      >
        <div className="mb-2 flex flex-wrap items-center gap-1 border-b border-line/75 pb-2">
          {spaces.map((space) => (
            <button
              key={space.id}
              type="button"
              onClick={() => setFilterSpaceId(space.id)}
              className={cn(
                "shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-2xs font-medium transition-colors",
                filterSpaceId === space.id
                  ? "bg-accent text-accent-contrast shadow-sm"
                  : "bg-sidebar text-ink-muted hover:bg-surface-hover hover:text-ink",
              )}
              title={space.name}
            >
              {SPACE_PILL_LABELS[space.id] ?? space.name}
            </button>
          ))}
        </div>

        <div className="om-scroll-stable max-h-[340px] space-y-2 overflow-y-auto pr-0.5">
          {filterSpaceId === DEFAULT_SPACE_ALL_ID && pinnedTools.length > 0 && (
            <div className="space-y-0.5">
              <div className="px-2 text-3xs font-semibold text-ink-subtle">常用置顶</div>
              {pinnedTools.map((tool) => (
                <SwitcherToolRow
                  key={`pin-${tool.id}`}
                  tool={tool}
                  active={tool.id === activeTool.id}
                  pinned
                  keptBackground={keptSet.has(tool.id) && tool.id !== activeTool.id}
                  queueCount={toolQueueCounts[tool.id] ?? 0}
                  onClick={() => pickTool(tool.id)}
                />
              ))}
              <div className="my-1 border-t border-line/70" />
            </div>
          )}

          <div className="space-y-0.5">
            <div className="px-2 text-3xs font-semibold text-ink-subtle">
              {filterSpaceId === DEFAULT_SPACE_ALL_ID
                ? pinnedTools.length > 0
                  ? "其他工坊"
                  : "全部 15 大工坊"
                : selectedSpace?.name ?? "当前分类"}
            </div>
            {filteredTools.map((tool) => (
              <SwitcherToolRow
                key={tool.id}
                tool={tool}
                active={tool.id === activeTool.id}
                pinned={pinnedSet.has(tool.id)}
                keptBackground={keptSet.has(tool.id) && tool.id !== activeTool.id}
                queueCount={toolQueueCounts[tool.id] ?? 0}
                onClick={() => pickTool(tool.id)}
              />
            ))}
          </div>
        </div>

        <div className="mt-2 border-t border-line/75 pt-1.5">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenCommandPalette();
            }}
            className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-2xs text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
          >
            <span className="inline-flex items-center gap-1.5">
              <Search className="h-3 w-3 text-accent-ink" />
              全站拼音快搜 15 工坊
            </span>
            <kbd className="rounded border border-line bg-sidebar px-1 font-mono text-3xs text-ink-subtle">
              Ctrl+K
            </kbd>
          </button>
        </div>
      </MoteAnchoredSurface>
    </div>
  );
};
