import React, { useCallback, useState } from "react";
import { ArrowRightLeft, FileCode2 } from "lucide-react";
import { useConsumePendingFiles, type OfficeFileItem } from "../../../business";
import { cn } from "../../../shared/utils";
import type { DocEngineConvertWorkspaceProps } from "../contracts";
import { EngineBatchConvertTab } from "./EngineBatchConvertTab";
import { TypstStudioTab } from "./TypstStudioTab";

export const DocEngineConvertWorkspace: React.FC<DocEngineConvertWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [tab, setTab] = useState<"convert" | "typst">("convert");
  const [queue, setQueue] = useState<OfficeFileItem[]>([]);

  const handleIncoming = useCallback((files: readonly OfficeFileItem[]) => {
    if (files.length === 0) return;
    setTab("convert");
    setQueue((prev) => {
      const seen = new Set(prev.map((x) => x.id));
      return [...prev, ...files.filter((f) => !seen.has(f.id))];
    });
  }, []);

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, handleIncoming);

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="本地引擎子模式" className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-sidebar/60 p-1">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "convert"}
          onClick={() => setTab("convert")}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
            tab === "convert" ? "bg-accent text-accent-contrast shadow-sm" : "text-ink-muted hover:text-ink",
          )}
        >
          <ArrowRightLeft className="h-3.5 w-3.5" />
          LibreOffice / Pandoc 批量高保真互转
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "typst"}
          onClick={() => setTab("typst")}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
            tab === "typst" ? "bg-accent text-accent-contrast shadow-sm" : "text-ink-muted hover:text-ink",
          )}
        >
          <FileCode2 className="h-3.5 w-3.5" />
          Typst 双栏实时矢量排版
        </button>
      </div>

      <div className={tab === "convert" ? undefined : "hidden"}>
        <EngineBatchConvertTab
          queue={queue}
          onAddFiles={handleIncoming}
          onRemoveFile={(id) => setQueue((prev) => prev.filter((x) => x.id !== id))}
          onClearQueue={() => setQueue([])}
          trayFiles={trayFiles}
          onAddToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onRecordHistory={onRecordHistory}
          onToast={onToast}
        />
      </div>
      <div className={tab === "typst" ? undefined : "hidden"}>
        <TypstStudioTab
          onAddToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onRecordHistory={onRecordHistory}
          onToast={onToast}
        />
      </div>
    </div>
  );
};
