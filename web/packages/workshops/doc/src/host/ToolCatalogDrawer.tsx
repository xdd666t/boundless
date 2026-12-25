import React from "react";
import { Check, Cpu, LayoutGrid, Pin } from "lucide-react";
import { MoteDrawer } from "@boundless/workshop-sdk";
import {
  createDefaultSpaces,
  getToolsForSpace,
  type DocEngineAvailability,
  type ToolId,
} from "../office/business";
import { CategoryIconGlyph } from "../office/shared/ui";
import { cn } from "../office/shared/utils";

export interface ToolCatalogDrawerProps {
  open: boolean;
  activeToolId: ToolId;
  pinnedToolIds: readonly ToolId[];
  keptToolIds: readonly ToolId[];
  availability: Readonly<DocEngineAvailability>;
  onClose: () => void;
  onSelectTool: (toolId: ToolId) => void;
  onTogglePin: (toolId: ToolId) => void;
  onOpenEngines: (engineId?: string) => void;
}

export const ToolCatalogDrawer: React.FC<ToolCatalogDrawerProps> = ({
  open,
  activeToolId,
  pinnedToolIds,
  keptToolIds,
  availability,
  onClose,
  onSelectTool,
  onTogglePin,
  onOpenEngines,
}) => {
  const rawSpaces = createDefaultSpaces().filter((s) => s.id !== "space-all");
  const pdfSpace = rawSpaces.find((s) => s.id === "space-pdf");
  const nativeSpace = rawSpaces.find((s) => s.id === "space-native");
  const officeSpaces = rawSpaces.filter(
    (s) => s.id === "space-word" || s.id === "space-excel" || s.id === "space-ppt-sec",
  );
  const groupedSections = [
    ...(pdfSpace ? [{ id: "pdf", name: pdfSpace.name, icon: pdfSpace.icon, tools: getToolsForSpace(pdfSpace) }] : []),
    ...(officeSpaces.length > 0
      ? [
          {
            id: "office",
            name: "办公文档",
            icon: "briefcase",
            tools: officeSpaces.flatMap((sp) => getToolsForSpace(sp)),
          },
        ]
      : []),
    ...(nativeSpace
      ? [{ id: "native", name: nativeSpace.name, icon: nativeSpace.icon, tools: getToolsForSpace(nativeSpace) }]
      : []),
  ];
  const pinnedSet = new Set(pinnedToolIds);
  const keptSet = new Set(keptToolIds);

  return (
    <MoteDrawer
      open={open}
      onClose={onClose}
      title="全部文档工坊"
      subtitle="本地离线执行 · 灰蓝圆点表示已保留工作现场"
      icon={
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accent-ink">
          <LayoutGrid className="h-4 w-4" />
        </span>
      }
      width="620px"
      bodyClassName="space-y-4 px-5 py-4"
      testId="doc-catalog-drawer"
      footer={
        <div className="space-y-2">
          <div className="flex items-center justify-between text-2xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink-muted">
              <Cpu className="h-3.5 w-3.5 text-accent-ink" />
              本地引擎状态
            </span>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenEngines();
              }}
              className="font-semibold text-accent-ink hover:underline"
            >
              管理引擎 →
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "paddleocr-json", label: "PaddleOCR", ready: availability.paddleOcrReady },
              { id: "libreoffice", label: "LibreOffice", ready: availability.libreOfficeReady },
              { id: "pandoc", label: "Pandoc", ready: availability.pandocReady },
              { id: "typst", label: "Typst", ready: availability.typstReady },
            ].map((eng) => (
              <button
                key={eng.id}
                type="button"
                onClick={() => {
                  onClose();
                  onOpenEngines(eng.id);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-0.5 text-3xs font-medium text-ink transition hover:border-accent/55"
              >
                <span className={cn("h-1.5 w-1.5 rounded-full", eng.ready ? "bg-emerald-500" : "bg-ink-subtle/60")} />
                <span>{eng.label}</span>
              </button>
            ))}
          </div>
        </div>
      }
    >
      {groupedSections.map((group) => (
        <section key={group.id} className="space-y-2">
          <div className="flex items-center gap-1.5 text-2xs font-semibold text-ink-subtle">
            <CategoryIconGlyph icon={group.icon} className="h-3.5 w-3.5 text-accent-ink" />
            <span>{group.name}</span>
            <span className="font-mono text-3xs">({group.tools.length})</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {group.tools.map((tool) => {
              const active = tool.id === activeToolId;
              const pinned = pinnedSet.has(tool.id);
              const kept = keptSet.has(tool.id) && !active;
              return (
                <div
                  key={tool.id}
                  className={cn(
                    "group flex items-start gap-2.5 rounded-xl border p-2.5 transition-colors",
                    active
                      ? "border-accent/55 bg-accent-soft/55"
                      : "border-line bg-sidebar/45 hover:border-line-strong hover:bg-surface-hover/50",
                  )}
                >
                  <button
                    type="button"
                    data-testid={`doc-catalog-card-${tool.id}`}
                    onClick={() => {
                      onSelectTool(tool.id);
                      onClose();
                    }}
                    className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                  >
                    <div
                      className={cn(
                        "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                        active ? "bg-accent text-accent-contrast" : "bg-accent-soft text-accent-ink",
                      )}
                    >
                      <CategoryIconGlyph icon={tool.icon} className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-ink">{tool.shortName}</span>
                        {kept && (
                          <span
                            title="已保留工作现场"
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent/60"
                          />
                        )}
                        {active && <Check className="h-3 w-3 shrink-0 text-accent-ink" />}
                      </div>
                      <p className="mt-0.5 text-3xs leading-[1.45] text-ink-muted">
                        {tool.description}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    title={pinned ? "取消置顶" : "置顶到常用速切"}
                    onClick={() => onTogglePin(tool.id)}
                    className={cn(
                      "om-icon-btn h-6 w-6 shrink-0",
                      pinned ? "text-accent-ink" : "opacity-50 group-hover:opacity-100",
                    )}
                  >
                    <Pin className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </MoteDrawer>
  );
};
