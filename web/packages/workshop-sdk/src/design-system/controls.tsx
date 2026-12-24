import React from "react";
import * as Switch from "@radix-ui/react-switch";
import { cva } from "class-variance-authority";
import { Minus, Square, X } from "lucide-react";
import { cn } from "./cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "soft";
export type ButtonSize = "sm" | "md";

const moteButtonVariants = cva(
  "mote-focus-ring inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-[10px] font-medium transition-all duration-150",
  {
    variants: {
      size: {
        sm: "h-8 gap-1.5 px-3 text-xs",
        md: "h-9 gap-1.5 px-3.5 text-[13px]",
      },
      variant: {
        primary: "",
        secondary: "",
        soft: "",
        danger: "",
        ghost: "",
      },
    },
    defaultVariants: {
      size: "md",
      variant: "secondary",
    },
  },
);

export interface MoteButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly icon?: React.ReactNode;
}

export const MoteButton: React.FC<MoteButtonProps> = ({
  variant = "secondary",
  size = "md",
  icon,
  className,
  children,
  style,
  disabled,
  ...rest
}) => {
  const variantStyle: React.CSSProperties = disabled
    ? {
        backgroundColor: "var(--mote-disabled-bg)",
        color: "var(--mote-disabled-fg)",
        border: "1px solid var(--mote-border)",
        boxShadow: "none",
      }
    : variant === "primary"
      ? {
          backgroundColor: "var(--mote-accent)",
          color: "var(--mote-on-accent)",
          border: "1px solid transparent",
          boxShadow: "0 1px 2px rgba(15, 23, 42, 0.12)",
        }
      : variant === "soft"
        ? {
            backgroundColor: "var(--mote-accent-soft)",
            color: "var(--mote-accent-text)",
            border: "1px solid transparent",
          }
        : variant === "danger"
          ? {
              backgroundColor: "var(--mote-danger-soft)",
              color: "var(--mote-danger)",
              border: "1px solid transparent",
            }
          : variant === "ghost"
            ? {
                backgroundColor: "transparent",
                color: "var(--mote-text-secondary)",
                border: "1px solid transparent",
              }
            : {
                backgroundColor: "var(--mote-surface)",
                color: "var(--mote-text-primary)",
                border: "1px solid var(--mote-border)",
                boxShadow: "0 1px 2px rgba(15, 23, 42, 0.03)",
              };

  return (
    <button
      type="button"
      disabled={disabled}
      className={cn(
        moteButtonVariants({ size, variant }),
        disabled
          ? "cursor-not-allowed"
          : variant === "ghost"
            ? "cursor-pointer hover:bg-[var(--mote-surface-subtle)] hover:text-[var(--mote-text-primary)] active:scale-[0.985]"
            : "cursor-pointer hover:brightness-[0.97] active:scale-[0.985]",
        className,
      )}
      style={{ ...variantStyle, ...style }}
      {...rest}
    >
      {icon && <span className="inline-flex shrink-0">{icon}</span>}
      {children}
    </button>
  );
};

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger" | "purple";

export const MoteBadge: React.FC<{
  readonly tone?: BadgeTone;
  readonly dot?: boolean;
  readonly className?: string;
  readonly children: React.ReactNode;
}> = ({ tone = "neutral", dot = false, className, children }) => {
  const palette: Record<BadgeTone, { bg: string; fg: string; dotColor: string }> = {
    neutral: {
      bg: "var(--mote-surface-subtle)",
      fg: "var(--mote-text-secondary)",
      dotColor: "var(--mote-text-tertiary)",
    },
    accent: {
      bg: "var(--mote-accent-soft)",
      fg: "var(--mote-accent-text)",
      dotColor: "var(--mote-accent)",
    },
    success: {
      bg: "var(--mote-success-soft)",
      fg: "var(--mote-success)",
      dotColor: "var(--mote-success)",
    },
    warning: {
      bg: "var(--mote-warning-soft)",
      fg: "var(--mote-warning)",
      dotColor: "var(--mote-warning)",
    },
    danger: {
      bg: "var(--mote-danger-soft)",
      fg: "var(--mote-danger)",
      dotColor: "var(--mote-danger)",
    },
    purple: {
      bg: "var(--mote-purple-soft)",
      fg: "var(--mote-purple)",
      dotColor: "var(--mote-purple)",
    },
  };
  const colors = palette[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold leading-4 whitespace-nowrap shrink-0",
        className,
      )}
      style={{ backgroundColor: colors.bg, color: colors.fg }}
    >
      {dot && (
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: colors.dotColor }}
        />
      )}
      {children}
    </span>
  );
};

export const MoteCard: React.FC<
  React.HTMLAttributes<HTMLDivElement> & {
    readonly active?: boolean;
    readonly interactive?: boolean;
  }
> = ({ className, active = false, interactive = false, style, children, ...rest }) => (
  <div
    {...rest}
    className={cn(
      "rounded-[16px] transition-all duration-150",
      interactive && "mote-card-interactive",
      className,
    )}
    style={{
      backgroundColor: "var(--mote-surface)",
      border: active ? "1.5px solid var(--mote-accent)" : "1px solid var(--mote-border)",
      boxShadow: active
        ? "0 0 0 3px var(--mote-accent-soft), var(--mote-shadow-card)"
        : "var(--mote-shadow-card)",
      ...style,
    }}
  >
    {children}
  </div>
);

export const MoteSwitch: React.FC<{
  readonly checked: boolean;
  readonly onChange: (next: boolean) => void;
  readonly disabled?: boolean;
  readonly ariaLabel: string;
}> = ({ checked, onChange, disabled = false, ariaLabel }) => (
  <Switch.Root
    checked={checked}
    onCheckedChange={onChange}
    disabled={disabled}
    aria-label={ariaLabel}
    className={cn(
      "mote-focus-ring relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200",
      disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer",
    )}
    style={{
      backgroundColor: checked ? "var(--mote-accent)" : "var(--mote-border-strong)",
    }}
  >
    <Switch.Thumb
      className="inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform duration-200"
      style={{ transform: checked ? "translateX(18px)" : "translateX(3px)" }}
    />
  </Switch.Root>
);

export const MoteInput: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className,
  style,
  ...rest
}) => (
  <input
    className={cn(
      "mote-focus-ring h-9 w-full rounded-[10px] px-3 text-[13px] transition-colors placeholder:text-[var(--mote-text-tertiary)]",
      className,
    )}
    style={{
      backgroundColor: "var(--mote-surface-subtle)",
      color: "var(--mote-text-primary)",
      border: "1px solid var(--mote-border)",
      ...style,
    }}
    {...rest}
  />
);

export const MoteProgressBar: React.FC<{
  readonly percent: number;
  readonly tone?: "accent" | "success" | "warning" | "danger";
  readonly height?: number;
}> = ({ percent, tone = "accent", height = 4 }) => {
  const clamped = Math.max(0, Math.min(100, percent));
  const colorVar =
    tone === "success"
      ? "var(--mote-success)"
      : tone === "warning"
        ? "var(--mote-warning)"
        : tone === "danger"
          ? "var(--mote-danger)"
          : "var(--mote-accent)";
  return (
    <div
      className="w-full overflow-hidden rounded-full"
      style={{ height, backgroundColor: "var(--mote-border)" }}
    >
      <div
        className="h-full rounded-full transition-all duration-300"
        style={{ width: `${clamped}%`, backgroundColor: colorVar }}
      />
    </div>
  );
};

export const WindowControls: React.FC<{
  readonly onMinimize: () => void;
  readonly onMaximize: () => void;
  readonly onClose: () => void;
}> = ({ onMinimize, onMaximize, onClose }) => (
  <div
    className="flex items-center shrink-0"
    style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
  >
    <button
      type="button"
      aria-label="最小化"
      onClick={onMinimize}
      className="h-7 w-9 inline-flex items-center justify-center rounded-[6px] cursor-pointer transition-colors hover:bg-[var(--mote-surface-subtle)]"
      style={{ color: "var(--mote-text-secondary)" }}
    >
      <Minus size={13} strokeWidth={1.75} />
    </button>
    <button
      type="button"
      aria-label="最大化或还原"
      onClick={onMaximize}
      className="h-7 w-9 inline-flex items-center justify-center rounded-[6px] cursor-pointer transition-colors hover:bg-[var(--mote-surface-subtle)]"
      style={{ color: "var(--mote-text-secondary)" }}
    >
      <Square size={11} strokeWidth={1.75} />
    </button>
    <button
      type="button"
      aria-label="关闭窗口"
      onClick={onClose}
      className="h-7 w-9 inline-flex items-center justify-center rounded-[6px] cursor-pointer transition-colors hover:bg-[var(--mote-danger)] hover:text-white"
      style={{ color: "var(--mote-text-secondary)" }}
    >
      <X size={14} strokeWidth={1.75} />
    </button>
  </div>
);
