import React, { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { MOTE_MOTION, type MoteOverlayMotion } from "./motionTokens";
import {
  focusInitialElement,
  MOTE_OVERLAY_RANK,
  MoteOverlayDismissShield,
  trapFocusOnTabKeyDown,
  useBackdropDismiss,
  useFocusRestore,
  useMoteEscapeLayer,
  useOverlayStackOrder,
  type MoteOverlayTier,
} from "./overlayStack";

export interface MoteOverlayPortalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly ariaLabel: string;
  readonly tier?: MoteOverlayTier;
  readonly motion?: MoteOverlayMotion;
  readonly dismissible?: boolean;
  readonly closeOnBackdrop?: boolean;
  readonly closeOnEscape?: boolean;
  readonly backdropKind?: "default" | "lightbox";
  readonly backdropClassName?: string;
  readonly containerClassName?: string;
  readonly srOnlyTitle?: boolean;
  readonly testId?: string;
  readonly onOpenAutoFocus?: React.ComponentProps<typeof Dialog.Content>["onOpenAutoFocus"];
  readonly onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  readonly onNudgeChange?: (nudging: boolean) => void;
  readonly children: React.ReactNode;
}

/**
 * 声明式弹层唯一底层 Portal（基于 @radix-ui/react-dialog modal=false）：
 * - 零底页重排/滚动条抖动
 * - 双程 CSS Presence 进退场（播完再卸载）
 * - 动态同层 zIndex 叠加
 * - 全局唯一 LIFO Escape 栈（含 IME 保护）
 * - 拖出防误关 + 200ms 开启保护 + 关后透明防穿透护盾
 * - Tab 焦点锁 + 关后焦点归位 + 不可关态微抖反馈
 */
export const MoteOverlayPortal: React.FC<MoteOverlayPortalProps> = ({
  open,
  onClose,
  ariaLabel,
  tier = "modal",
  motion = "modal",
  dismissible = true,
  closeOnBackdrop = true,
  closeOnEscape = true,
  backdropKind = "default",
  backdropClassName = "",
  containerClassName = "items-center justify-center p-4",
  srOnlyTitle = true,
  testId,
  onOpenAutoFocus,
  onKeyDown,
  onNudgeChange,
  children,
}) => {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const startedInsideRef = useRef(false);
  const nudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, setNudging] = useState(false);

  const stackOrder = useOverlayStackOrder(open);
  useFocusRestore(open);

  const triggerNudge = useCallback(() => {
    if (nudgeTimerRef.current !== null) clearTimeout(nudgeTimerRef.current);
    setNudging(true);
    onNudgeChange?.(true);
    nudgeTimerRef.current = setTimeout(() => {
      nudgeTimerRef.current = null;
      setNudging(false);
      onNudgeChange?.(false);
    }, MOTE_MOTION.nudgeMs);
  }, [onNudgeChange]);

  useEffect(
    () => () => {
      if (nudgeTimerRef.current !== null) {
        clearTimeout(nudgeTimerRef.current);
        nudgeTimerRef.current = null;
      }
    },
    [],
  );

  const backdropDismiss = useBackdropDismiss(open, onClose);

  const canCloseByEscape = dismissible && closeOnEscape;
  const canCloseByBackdrop = dismissible && closeOnBackdrop;

  useMoteEscapeLayer(open, () => {
    if (canCloseByEscape) {
      onClose();
    } else {
      triggerNudge();
    }
  });

  const isWithinLayer = (target: EventTarget | null): boolean => {
    const content = contentRef.current;
    return Boolean(content && target instanceof Node && content.contains(target));
  };

  const isBackdropTarget = (target: EventTarget | null): boolean => {
    const content = contentRef.current;
    if (!content || !(target instanceof Node)) return false;
    const surface = content.querySelector('[data-modal-surface="true"]');
    if (surface) {
      return !surface.contains(target);
    }
    return target === content || (target instanceof HTMLElement && target.dataset.lightboxStage === "true");
  };

  const zIndex = MOTE_OVERLAY_RANK[tier] + stackOrder;
  const backdropBg =
    backdropKind === "lightbox" ? "var(--mote-backdrop-lightbox)" : "var(--mote-backdrop)";

  return (
    <>
      <Dialog.Root
        modal={false}
        open={open}
        onOpenChange={(next) => {
          if (!next && dismissible) onClose();
        }}
      >
        <Dialog.Portal>
          <Dialog.Content
            ref={contentRef}
            data-mote-overlay-layer="true"
            data-overlay-layer={tier}
            data-overlay-motion={motion}
            data-overlay-rank={String(zIndex)}
            data-testid={testId}
            aria-modal="true"
            aria-label={ariaLabel}
            aria-describedby={undefined}
            style={{ zIndex }}
            onOpenAutoFocus={(e) => {
              onOpenAutoFocus?.(e);
              if (!e.defaultPrevented) {
                e.preventDefault();
                focusInitialElement(contentRef.current);
              }
            }}
            onEscapeKeyDown={(e) => {
              // 由全局 LIFO MoteEscapeStack 统一接管，防止 Radix 与栈双重触发
              e.preventDefault();
            }}
            onPointerDownOutside={(e) => e.preventDefault()}
            onFocusOutside={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
            onMouseDown={(e) => {
              if (!isWithinLayer(e.target)) return;
              e.stopPropagation();
              startedInsideRef.current = !isBackdropTarget(e.target);
            }}
            onClick={(e) => {
              if (!isWithinLayer(e.target)) return;
              e.stopPropagation();
              const startedInside = startedInsideRef.current;
              startedInsideRef.current = false;
              if (!startedInside && isBackdropTarget(e.target)) {
                if (canCloseByBackdrop) {
                  backdropDismiss.trigger(e);
                } else {
                  triggerNudge();
                }
              }
            }}
            onKeyDown={(e) => {
              if (!isWithinLayer(e.target)) return;
              e.stopPropagation();
              onKeyDown?.(e);
              if (!e.defaultPrevented) {
                trapFocusOnTabKeyDown(e, contentRef.current);
              }
            }}
            className={`mote-overlay-layer fixed inset-0 flex outline-none ${containerClassName}`}
          >
            <div
              aria-hidden="true"
              data-modal-backdrop="true"
              className={`mote-overlay-backdrop pointer-events-none fixed inset-0 ${backdropClassName}`}
              style={{ backgroundColor: backdropBg }}
            />
            {srOnlyTitle && <Dialog.Title className="sr-only">{ariaLabel}</Dialog.Title>}
            {children}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {backdropDismiss.localShieldActive && <MoteOverlayDismissShield />}
    </>
  );
};
