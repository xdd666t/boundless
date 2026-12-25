import React, { useEffect, useRef, useState } from "react";

export interface DemoPopoverMenuProps {
  readonly trigger: React.ReactNode;
  readonly triggerAriaLabel: string;
  readonly triggerTitle?: string;
  readonly triggerTestId?: string;
  readonly disabled?: boolean;
  readonly minWidth?: number;
  readonly children: (close: () => void) => React.ReactNode;
}

/**
 * 轻量零依赖下拉菜单原语：支持点击外部关闭、Escape 关闭与右对齐平滑弹入，
 * 方便第三方宿主无痛复用或无缝替换为 Radix / Base UI / Ant Design 菜单。
 */
export const DemoPopoverMenu: React.FC<DemoPopoverMenuProps> = ({
  trigger,
  triggerAriaLabel,
  triggerTitle,
  triggerTestId,
  disabled = false,
  minWidth = 176,
  children,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        data-testid={triggerTestId}
        data-open={open ? "true" : "false"}
        aria-label={triggerAriaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        title={triggerTitle ?? triggerAriaLabel}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="demo-hover-btn inline-flex h-7 w-7 items-center justify-center rounded-[7px] border-0 disabled:cursor-not-allowed disabled:opacity-45"
        style={{
          color: open ? "var(--demo-accent-text)" : "var(--demo-muted)",
          backgroundColor: open ? "var(--demo-hover)" : "transparent",
        }}
      >
        {trigger}
      </button>

      {open && (
        <div
          role="menu"
          className="demo-pop-in absolute right-0 top-[calc(100%+4px)] z-[1400] origin-top-right box-border rounded-[10px] border p-1"
          style={{
            minWidth,
            backgroundColor: "var(--demo-surface)",
            borderColor: "var(--demo-border)",
            boxShadow: "var(--demo-shadow)",
          }}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
};

export const DemoPopoverMenuItem: React.FC<{
  readonly onClick: () => void;
  readonly disabled?: boolean;
  readonly title?: string;
  readonly danger?: boolean;
  readonly checked?: boolean;
  readonly testId?: string;
  readonly children: React.ReactNode;
}> = ({ onClick, disabled = false, title, danger = false, checked, testId, children }) => {
  const isCheckbox = checked !== undefined;
  return (
    <button
      type="button"
      role={isCheckbox ? "menuitemcheckbox" : "menuitem"}
      aria-checked={isCheckbox ? checked : undefined}
      data-testid={testId}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className="demo-hover-btn flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-[7px] px-2.5 py-1.5 text-left text-[12px] font-normal outline-none disabled:cursor-not-allowed disabled:opacity-45"
      style={{ color: danger ? "var(--demo-danger-fg)" : "var(--demo-text)" }}
    >
      {children}
    </button>
  );
};

export const DemoPopoverMenuSeparator: React.FC = () => (
  <div
    role="separator"
    className="my-1 mx-0.5 h-px"
    style={{ backgroundColor: "var(--demo-divider)" }}
  />
);
