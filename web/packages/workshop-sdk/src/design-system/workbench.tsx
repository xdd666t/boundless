import React from "react";
import { ArrowRight, FolderOpen, Inbox, Save } from "lucide-react";
import { formatBytes, type LocalFileRef } from "../foundation";
import { MoteButton } from "./controls";
import { MoteIconButton } from "./primitives";

/**
 * 全铺满 100vh 桌面工作台双栏骨架：
 * 固定顶栏 + 左侧独立纵滚参数/导航栏 + 右侧 >=75% 沉浸主画布（消灭居中卡片留白与整页挤压）。
 */
export const SplitWorkbenchLayout: React.FC<{
  readonly header?: React.ReactNode;
  readonly sidebar?: React.ReactNode;
  readonly sidebarWidthClass?: string;
  readonly children: React.ReactNode;
  readonly footer?: React.ReactNode;
}> = ({ header, sidebar, sidebarWidthClass = "w-[280px] xl:w-[310px]", children, footer }) => (
  <div className="flex h-full w-full flex-col overflow-hidden">
    {header && (
      <div
        className="flex shrink-0 items-center justify-between gap-2.5 px-4 py-2"
        style={{
          backgroundColor: "var(--mote-surface)",
          borderBottom: "1px solid var(--mote-border)",
        }}
      >
        {header}
      </div>
    )}
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {sidebar && (
        <aside
          className={`flex h-full shrink-0 flex-col overflow-y-auto ${sidebarWidthClass}`}
          style={{
            backgroundColor: "var(--mote-rail-bg)",
            borderRight: "1px solid var(--mote-border)",
          }}
        >
          {sidebar}
        </aside>
      )}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && (
          <div
            className="shrink-0 px-4 py-2.5"
            style={{
              backgroundColor: "var(--mote-surface)",
              borderTop: "1px solid var(--mote-border)",
            }}
          >
            {footer}
          </div>
        )}
      </section>
    </div>
  </div>
);

export interface RelayTargetOption {
  readonly id: string;
  readonly label: string;
  readonly onClick: () => void;
}

/**
 * 统一跨工坊产物接力操作条（对标 office_manager OutputActionBar）：
 * 支持另存为、文件夹定位、存入全局文件暂存箱，以及一键接力送往下一个工坊。
 */
export const OutputActionBar: React.FC<{
  readonly file?: LocalFileRef | null;
  readonly outputPath?: string;
  readonly summary?: string;
  readonly onShowInFolder?: () => void;
  readonly onSaveAs?: () => void;
  readonly onPinToTray?: () => void;
  readonly relayTargets?: readonly RelayTargetOption[];
}> = ({ file, outputPath, summary, onShowInFolder, onSaveAs, onPinToTray, relayTargets = [] }) => {
  const displayPath = file?.path ?? outputPath ?? "";
  if (!displayPath) return null;

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] px-3.5 py-2.5 text-xs"
      style={{
        backgroundColor: "var(--mote-success-soft)",
        border: "1px solid rgba(22, 163, 74, 0.22)",
      }}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-center gap-2">
          <span className="font-semibold" style={{ color: "var(--mote-success)" }}>
            {summary || "本地处理完成"}
          </span>
          {file && file.sizeBytes > 0 && (
            <span className="font-mono text-[11px] tabular-nums" style={{ color: "var(--mote-text-secondary)" }}>
              {formatBytes(file.sizeBytes)}
            </span>
          )}
        </div>
        <span className="truncate font-mono text-[11px]" title={displayPath} style={{ color: "var(--mote-text-secondary)" }}>
          {displayPath}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        {onSaveAs && (
          <MoteButton size="sm" variant="secondary" icon={<Save size={12} />} onClick={onSaveAs}>
            另存为
          </MoteButton>
        )}
        {onPinToTray && (
          <MoteButton size="sm" variant="secondary" icon={<Inbox size={12} />} onClick={onPinToTray}>
            存入暂存箱
          </MoteButton>
        )}
        {relayTargets.map((target) => (
          <MoteButton key={target.id} size="sm" variant="soft" icon={<ArrowRight size={12} />} onClick={target.onClick}>
            {target.label}
          </MoteButton>
        ))}
        {onShowInFolder && (
          <MoteIconButton size="sm" title="在资源管理器中定位" aria-label="定位目录" onClick={onShowInFolder}>
            <FolderOpen size={13} />
          </MoteIconButton>
        )}
      </div>
    </div>
  );
};
