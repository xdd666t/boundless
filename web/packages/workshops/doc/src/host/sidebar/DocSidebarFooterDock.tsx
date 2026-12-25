import React from "react";
import { Cpu, LayoutGrid, Search, Settings } from "lucide-react";
import type { DocEngineAvailability } from "../../office/business";

export interface DocSidebarFooterDockProps {
  availability: Readonly<DocEngineAvailability>;
  isOverlayMode: boolean;
  onOpenCatalog: () => void;
  onOpenCommandPalette: () => void;
  onOpenEngines: () => void;
  canOpenSettings?: boolean;
  onOpenSettings: () => void;
}

export const DocSidebarFooterDock: React.FC<DocSidebarFooterDockProps> = ({
  availability,
  isOverlayMode,
  onOpenCatalog,
  onOpenCommandPalette,
  onOpenEngines,
  canOpenSettings = true,
  onOpenSettings,
}) => {
  const readyCount = [
    availability.paddleOcrReady,
    availability.libreOfficeReady,
    availability.pandocReady,
    availability.typstReady,
  ].filter(Boolean).length;

  return (
    <div className="relative shrink-0 bg-sidebar/90">
      <div
        data-sidebar-footer-bar="true"
        className="flex h-10 items-center justify-between gap-0.5 border-t border-line/80 px-1.5"
      >
        <button
          type="button"
          data-testid={isOverlayMode ? "doc-sidebar-catalog-trigger" : "doc-catalog-trigger"}
          onClick={onOpenCatalog}
          className="flex h-7 flex-1 cursor-pointer items-center justify-center rounded-lg text-ink-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink active:scale-95"
          title="全部工坊目录 (15)"
          aria-label="全部工坊目录"
        >
          <LayoutGrid className="h-[15px] w-[15px]" strokeWidth={1.85} />
        </button>

        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="flex h-7 flex-1 cursor-pointer items-center justify-center rounded-lg text-ink-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink active:scale-95"
          title="全站拼音快搜 15 工坊 (Ctrl+K)"
          aria-label="拼音快搜工坊"
        >
          <Search className="h-[15px] w-[15px]" strokeWidth={1.85} />
        </button>

        <button
          type="button"
          onClick={onOpenEngines}
          className="flex h-7 flex-1 cursor-pointer items-center justify-center rounded-lg text-ink-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink active:scale-95"
          title={`引擎中心（PaddleOCR / LibreOffice / Pandoc / Typst · 已就绪 ${readyCount}/4）`}
          aria-label="引擎中心"
        >
          <Cpu className="h-[15px] w-[15px]" strokeWidth={1.85} />
        </button>

        {canOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex h-7 flex-1 cursor-pointer items-center justify-center rounded-lg text-ink-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink active:scale-95"
            title="外观与系统设置"
            aria-label="系统设置"
          >
            <Settings className="h-[15px] w-[15px]" strokeWidth={1.85} />
          </button>
        )}
      </div>
    </div>
  );
};
