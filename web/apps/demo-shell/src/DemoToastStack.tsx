import React from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import type { DemoToastItem, DemoToastTone } from "./demoTypes";

const TONE_STYLE: Record<
  DemoToastTone,
  { readonly icon: React.FC<{ size?: number }>; readonly color: string; readonly bg: string }
> = {
  info: {
    icon: Info,
    color: "var(--demo-accent-text)",
    bg: "var(--demo-info-bg)",
  },
  success: {
    icon: CheckCircle2,
    color: "var(--demo-success-fg)",
    bg: "var(--demo-success-bg)",
  },
  warning: {
    icon: AlertTriangle,
    color: "var(--demo-warning-fg)",
    bg: "var(--demo-warning-bg)",
  },
  error: {
    icon: XCircle,
    color: "var(--demo-danger-fg)",
    bg: "var(--demo-danger-bg)",
  },
};

export interface DemoToastStackProps {
  readonly items: readonly DemoToastItem[];
  readonly onDismiss: (id: string) => void;
}

export const DemoToastStack: React.FC<DemoToastStackProps> = ({ items, onDismiss }) => {
  if (items.length === 0) return null;
  return (
    <div
      data-testid="demo-toast-stack"
      className="pointer-events-none fixed bottom-4 right-4 z-[1600] flex w-[300px] max-w-[calc(100vw-32px)] flex-col items-stretch gap-2"
    >
      {items.map((item) => {
        const meta = TONE_STYLE[item.tone];
        const Icon = meta.icon;
        return (
          <div
            key={item.id}
            role="status"
            className="demo-toast-in pointer-events-auto flex w-full items-center gap-2.5 rounded-[10px] border px-3 py-2 text-[12px] font-medium"
            style={{
              backgroundColor: "var(--demo-surface)",
              borderColor: "var(--demo-border)",
              color: "var(--demo-text)",
              boxShadow: "var(--demo-shadow)",
            }}
          >
            <span
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
              style={{ backgroundColor: meta.bg, color: meta.color }}
            >
              <Icon size={12} />
            </span>
            <span className="min-w-0 flex-1 leading-snug">{item.message}</span>
            {item.action ? (
              <button
                type="button"
                data-testid={item.action.testId}
                onClick={() => {
                  item.action!.onClick();
                  onDismiss(item.id);
                }}
                className="inline-flex h-6 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-[6px] px-2 text-[11px] font-semibold transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--demo-accent)]"
                style={{
                  backgroundColor: "var(--demo-accent-solid-bg)",
                  color: "var(--demo-accent-solid-fg)",
                }}
              >
                {item.action.label}
              </button>
            ) : null}
            <button
              type="button"
              aria-label="关闭提示"
              onClick={() => onDismiss(item.id)}
              className="demo-hover-btn inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded"
              style={{ color: "var(--demo-tertiary)" }}
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
