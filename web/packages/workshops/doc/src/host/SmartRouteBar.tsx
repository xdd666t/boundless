import React, { useEffect, useRef } from "react";
import { ArrowRight, Inbox, Sparkles, X } from "lucide-react";
import {
  getRecommendedNextTools,
  type OfficeFileItem,
  type SmartRouteReason,
  type ToolId,
} from "../office/business";
import { cn } from "../office/shared/utils";

const AUTO_DISMISS_MS = 10_000;
const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "bmp"]);

export interface SmartRouteBarProps {
  routeId: number;
  files: readonly OfficeFileItem[];
  reason: SmartRouteReason;
  activeToolId: ToolId;
  onRouteToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onDismiss: () => void;
}

function buildSmartRouteHeadline(files: readonly OfficeFileItem[], reason: SmartRouteReason): string {
  const count = files.length;
  const exts = Array.from(new Set(files.map((f) => f.extension.toUpperCase()).filter(Boolean)));
  const extText = exts.length > 0 ? exts.slice(0, 2).map((e) => `.${e}`).join(" / ") : "文件";
  const allImages = files.length > 0 && files.every((f) => IMAGE_EXTS.has(f.extension.toLowerCase()));

  if (reason === "global-paste") {
    return allImages
      ? `已从剪贴板识别 ${count} 张图片（${extText}）`
      : `已从剪贴板识别 ${count} 个 ${extText} 文件`;
  }
  if (reason === "wrong-format") {
    return `检测到 ${count} 个 ${extText}（当前工坊不支持）`;
  }
  return `检测到 ${count} 个 ${extText}，点击直达对应工坊`;
}

export const SmartRouteBar: React.FC<SmartRouteBarProps> = ({
  routeId,
  files,
  reason,
  activeToolId,
  onRouteToTool,
  onAddToTray,
  onDismiss,
}) => {
  const hoveredRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const scheduleDismiss = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      if (!hoveredRef.current) onDismiss();
    }, AUTO_DISMISS_MS);
  };

  useEffect(() => {
    hoveredRef.current = false;
    scheduleDismiss();
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [routeId]);

  const excludeCurrent = reason === "wrong-format" || reason === "canvas-drop" ? activeToolId : undefined;
  const recommended = getRecommendedNextTools(files, excludeCurrent).slice(0, 3);
  if (files.length === 0) return null;

  const headline = buildSmartRouteHeadline(files, reason);

  return (
    <div className="pointer-events-none absolute inset-x-4 bottom-12 z-30 flex justify-center">
      <div
        role="status"
        aria-live="polite"
        data-testid="smart-route-bar"
        onMouseEnter={() => {
          hoveredRef.current = true;
          if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
          }
        }}
        onMouseLeave={() => {
          hoveredRef.current = false;
          scheduleDismiss();
        }}
        className="om-animate-fade pointer-events-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 rounded-xl border border-accent-ink/30 bg-surface/95 px-4 py-2 text-xs shadow-popover backdrop-blur-sm"
      >
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
          <span className="truncate font-semibold text-ink" title={headline}>
            {headline}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {recommended.map((target, index) => (
            <button
              key={target.id}
              type="button"
              onClick={() => {
                onRouteToTool(target.id, [...files]);
                onDismiss();
              }}
              className={cn(
                "inline-flex h-[26px] items-center gap-1 rounded-lg px-2.5 text-2xs transition active:scale-[0.98]",
                index === 0
                  ? "border border-transparent bg-accent font-semibold text-accent-contrast shadow-sm hover:opacity-90"
                  : "border border-accent-ink/30 bg-surface font-medium text-ink hover:border-accent-ink/55 hover:bg-surface-hover",
              )}
            >
              <ArrowRight className={cn("h-3 w-3 shrink-0", index > 0 && "text-accent-ink")} />
              <span>{target.shortName}</span>
            </button>
          ))}

          <button
            type="button"
            onClick={() => {
              onAddToTray([...files]);
              onDismiss();
            }}
            className="om-btn-secondary h-[26px] px-2 py-0 text-2xs"
          >
            <Inbox className="h-3 w-3 text-accent-ink" />
            + 暂存箱
          </button>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="关闭智能路由提示"
            className="om-icon-btn h-[26px] w-[26px] text-ink-muted hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
