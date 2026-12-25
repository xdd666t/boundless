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
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const getEnabledItems = (): HTMLElement[] =>
      Array.from(
        menuRef.current?.querySelectorAll<HTMLElement>(
          '[role="menuitem"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled]), [role="menuitemradio"]:not([disabled])',
        ) ?? [],
      ).filter((el) => el.getAttribute("aria-disabled") !== "true");
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (
        event.key !== "ArrowDown" &&
        event.key !== "ArrowUp" &&
        event.key !== "Home" &&
        event.key !== "End"
      ) {
        return;
      }
      const items = getEnabledItems();
      if (items.length === 0) return;
      event.preventDefault();
      if (event.key === "Home") {
        items[0]!.focus();
        return;
      }
      if (event.key === "End") {
        items[items.length - 1]!.focus();
        return;
      }
      const activeIdx = items.indexOf(document.activeElement as HTMLElement);
      if (event.key === "ArrowDown") {
        const nextIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % items.length;
        items[nextIdx]!.focus();
      } else {
        const prevIdx = activeIdx < 0 ? items.length - 1 : (activeIdx - 1 + items.length) % items.length;
        items[prevIdx]!.focus();
      }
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
        ref={triggerRef}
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
          ref={menuRef}
          role="menu"
          className="demo-pop-in absolute right-0 top-[calc(100%+4px)] z-[1400] origin-top-right box-border rounded-[10px] border p-1"
          style={{
            minWidth,
            backgroundColor: "var(--demo-surface)",
            borderColor: "var(--demo-border)",
            boxShadow: "var(--demo-shadow)",
          }}
        >
          {children(() => {
            triggerRef.current?.focus();
            setOpen(false);
          })}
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
