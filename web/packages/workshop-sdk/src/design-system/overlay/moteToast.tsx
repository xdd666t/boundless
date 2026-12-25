import React from "react";
import { Toaster, toast, type ExternalToast } from "sonner";
import { useOptionalMoteTheme } from "../theme";
import { MOTE_OVERLAY_RANK } from "./overlayStack";

export type MoteToastTone = "info" | "success" | "warning" | "error";

export interface MoteToastAction {
  readonly label: string;
  readonly onClick: () => void;
}

export interface MoteToastOptions {
  readonly id?: string | number;
  readonly description?: string;
  readonly duration?: number;
  readonly action?: MoteToastAction;
}

function toExternalToast(opts?: MoteToastOptions): ExternalToast | undefined {
  if (!opts) return undefined;
  return {
    id: opts.id,
    description: opts.description,
    duration: opts.duration,
    action: opts.action
      ? {
          label: opts.action.label,
          onClick: () => opts.action?.onClick(),
        }
      : undefined,
  };
}

/**
 * 全仓唯一轻提示命令式门面（底层由 Sonner 驱动）：
 * - 支持在 Zustand Vanilla Store / Action 等非 React 语境直接调用
 * - 原生支持语义分级、操作按钮（撤销 / 打开目录）、堆叠展开与 Promise 进度联动
 */
export const moteToast = {
  message(message: string, opts?: MoteToastOptions): string | number {
    return toast(message, toExternalToast(opts));
  },
  info(message: string, opts?: MoteToastOptions): string | number {
    return toast.info(message, toExternalToast(opts));
  },
  success(message: string, opts?: MoteToastOptions): string | number {
    return toast.success(message, toExternalToast(opts));
  },
  warning(message: string, opts?: MoteToastOptions): string | number {
    return toast.warning(message, toExternalToast(opts));
  },
  error(message: string, opts?: MoteToastOptions): string | number {
    return toast.error(message, toExternalToast(opts));
  },
  loading(message: string, opts?: MoteToastOptions): string | number {
    return toast.loading(message, toExternalToast(opts));
  },
  promise<T>(
    promise: Promise<T> | (() => Promise<T>),
    messages: {
      readonly loading: string;
      readonly success: string | ((data: T) => string);
      readonly error: string | ((error: unknown) => string);
    },
  ):
    | (string & { unwrap: () => Promise<T> })
    | (number & { unwrap: () => Promise<T> })
    | { unwrap: () => Promise<T> } {
    return toast.promise(promise, messages);
  },
  dismiss(id?: string | number): void {
    toast.dismiss(id);
  },
};

/**
 * 简洁轻提示入口（兼容既有调用点，并支持传入 tone/action/duration 等增强配置）。
 */
export function showMoteToast(
  message: string,
  opts?: MoteToastOptions & { readonly tone?: MoteToastTone },
): string | number {
  const tone = opts?.tone;
  if (tone === "success") return moteToast.success(message, opts);
  if (tone === "warning") return moteToast.warning(message, opts);
  if (tone === "error") return moteToast.error(message, opts);
  if (tone === "info") return moteToast.info(message, opts);
  return moteToast.message(message, opts);
}

/**
 * 应用根唯一轻提示宿主（由 MoteOverlayProvider 统一挂载，始终位于 z=5340）。
 */
export const MoteToaster: React.FC = () => {
  const theme = useOptionalMoteTheme();
  const resolvedDark = theme?.resolvedDark ?? false;

  return (
    <Toaster
      position="bottom-center"
      offset={{ bottom: 104, left: 16, right: 16 }}
      mobileOffset={{ bottom: 104, left: 16, right: 16 }}
      visibleToasts={2}
      closeButton
      theme={resolvedDark ? "dark" : "light"}
      style={{ zIndex: MOTE_OVERLAY_RANK.toast, bottom: 104 }}
      toastOptions={{
        duration: 2600,
        style: {
          background: "var(--mote-surface)",
          color: "var(--mote-text-primary)",
          border: "1px solid var(--mote-border-strong)",
          boxShadow: "var(--mote-shadow-float)",
          borderRadius: "12px",
          fontSize: "12.5px",
        },
        classNames: {
          toast: "mote-sonner-toast font-medium",
          description: "!text-[var(--mote-text-secondary)]",
          actionButton:
            "!bg-[var(--mote-accent)] !text-[var(--mote-on-accent)] !font-semibold !rounded-[7px] !px-2.5 !py-1",
          cancelButton:
            "!bg-[var(--mote-surface-subtle)] !text-[var(--mote-text-secondary)] !rounded-[7px]",
          closeButton:
            "mote-sonner-close !bg-transparent !border-0 !text-[var(--mote-text-secondary)] hover:!text-[var(--mote-text-primary)]",
        },
      }}
    />
  );
};
