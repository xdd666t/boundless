import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, MoreHorizontal } from 'lucide-react';
import { cn } from '../utils/cn';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';

export interface AdaptiveTabItem<T extends string = string> {
  id: T;
  label: string;
  title?: string;
  icon?: React.ReactNode;
}

export interface AdaptiveTabBarProps<T extends string = string> {
  items: ReadonlyArray<AdaptiveTabItem<T>>;
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  className?: string;
  itemClassName?: string;
  overflowButtonAriaLabel?: string;
}

const DEFAULT_GAP_PX = 2;
const DEFAULT_PADDING_PX = 4;
const OVERFLOW_TRIGGER_RESERVE_PX = 36;

export function computeAdaptiveVisibleCount(params: {
  containerWidth: number;
  tabWidths: readonly number[];
  gap?: number;
  padding?: number;
  overflowWidth?: number;
}): number {
  const {
    containerWidth,
    tabWidths,
    gap = DEFAULT_GAP_PX,
    padding = DEFAULT_PADDING_PX,
    overflowWidth = OVERFLOW_TRIGGER_RESERVE_PX,
  } = params;
  const totalCount = tabWidths.length;
  if (totalCount === 0 || containerWidth <= 0) return totalCount;
  if (tabWidths.every((w) => w <= 0)) return totalCount;

  const fullWidth =
    padding + tabWidths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, totalCount - 1);
  if (fullWidth <= containerWidth + 0.5) return totalCount;

  const availableForTabs = Math.max(0, containerWidth - padding - overflowWidth);
  let used = 0;
  let visible = 0;
  for (let i = 0; i < totalCount; i += 1) {
    const nextWidth = tabWidths[i] + gap;
    if (used + nextWidth <= availableForTabs + 0.5) {
      used += nextWidth;
      visible += 1;
    } else {
      break;
    }
  }
  return visible;
}

function measureElementWidth(el: HTMLElement): number {
  const rectWidth = el.getBoundingClientRect().width;
  return rectWidth > 0 ? rectWidth : el.offsetWidth;
}

function useAdaptiveTabCount(
  containerRef: React.RefObject<HTMLDivElement | null>,
  measureRowRef: React.RefObject<HTMLDivElement | null>,
  itemSignature: string,
  itemCount: number
): number {
  const [visibleCount, setVisibleCount] = useState(itemCount);

  const recompute = useCallback(() => {
    const container = containerRef.current;
    const measureRow = measureRowRef.current;
    if (!container || !measureRow) return;
    const containerWidth = measureElementWidth(container);
    const children = Array.from(measureRow.children) as HTMLElement[];
    const tabWidths = children.map(measureElementWidth);
    const next = computeAdaptiveVisibleCount({ containerWidth, tabWidths });
    setVisibleCount((prev) => (prev === next ? prev : next));
  }, [containerRef, measureRowRef]);

  useLayoutEffect(() => {
    setVisibleCount(itemCount);
    recompute();
  }, [itemSignature, itemCount, recompute]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', recompute);
      return () => window.removeEventListener('resize', recompute);
    }
    const observer = new ResizeObserver(() => recompute());
    observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef, recompute]);

  return Math.min(visibleCount, itemCount);
}

export function AdaptiveTabBar<T extends string = string>({
  items,
  activeId,
  onChange,
  ariaLabel = '视图切换',
  className,
  itemClassName,
  overflowButtonAriaLabel = '更多标签',
}: AdaptiveTabBarProps<T>): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const measureRowRef = useRef<HTMLDivElement | null>(null);
  const overflowBtnRef = useRef<HTMLButtonElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const itemSignature = items.map((item) => `${item.id}:${item.label}`).join('|');
  const visibleCount = useAdaptiveTabCount(containerRef, measureRowRef, itemSignature, items.length);
  const visibleItems = items.slice(0, visibleCount);
  const overflowItems = items.slice(visibleCount);
  const activeOverflowItem = overflowItems.find((item) => item.id === activeId) ?? null;

  useEffect(() => {
    if (overflowItems.length === 0 && menuOpen) setMenuOpen(false);
  }, [overflowItems.length, menuOpen]);

  const tabBaseClass = cn(
    'flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-2xs font-medium transition',
    itemClassName
  );

  return (
    <div
      ref={containerRef}
      data-testid="adaptive-tab-bar"
      data-overflow-count={overflowItems.length}
      className={cn('relative flex min-w-0 flex-1 items-center', className)}
    >
      {/* Hidden off-flow row used solely to measure natural width of every tab */}
      <div
        ref={measureRowRef}
        aria-hidden="true"
        className="pointer-events-none invisible fixed -left-[9999px] -top-[9999px] flex flex-nowrap items-center gap-0.5 p-0.5"
      >
        {items.map((item) => (
          <span key={item.id} className={cn(tabBaseClass, 'font-semibold')}>
            {item.icon}
            <span>{item.label}</span>
          </span>
        ))}
      </div>

      <div
        role="tablist"
        aria-label={ariaLabel}
        className="inline-flex max-w-full flex-nowrap items-center gap-0.5 rounded-lg bg-surface-muted/80 p-0.5"
      >
        {visibleItems.map((item) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              title={item.title ?? item.label}
              onClick={() => onChange(item.id)}
              className={cn(
                tabBaseClass,
                active
                  ? 'bg-surface font-semibold text-accent-ink shadow-soft'
                  : 'text-ink-muted hover:text-ink'
              )}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}

        {overflowItems.length > 0 && (
          <button
            ref={overflowBtnRef}
            type="button"
            data-testid="adaptive-tab-overflow-trigger"
            data-active-overflow={activeOverflowItem ? 'true' : 'false'}
            aria-label={
              activeOverflowItem
                ? `${overflowButtonAriaLabel}（当前：${activeOverflowItem.label}）`
                : overflowButtonAriaLabel
            }
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title={
              activeOverflowItem
                ? `更多标签（当前：${activeOverflowItem.label}）`
                : overflowButtonAriaLabel
            }
            onClick={() => setMenuOpen((prev) => !prev)}
            className={cn(
              'relative inline-flex shrink-0 items-center justify-center gap-1 rounded-md px-1.5 py-1 text-2xs font-medium transition',
              activeOverflowItem || menuOpen
                ? 'bg-surface font-semibold text-accent-ink shadow-soft'
                : 'text-ink-muted hover:text-ink'
            )}
          >
            <MoreHorizontal className="h-3.5 w-3.5 shrink-0" />
            {activeOverflowItem && (
              <span
                data-testid="adaptive-tab-overflow-dot"
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
              />
            )}
          </button>
        )}
      </div>

      <MoteAnchoredSurface
        open={menuOpen && overflowItems.length > 0}
        anchor={overflowBtnRef.current}
        ignoreOutsideRefs={[overflowBtnRef]}
        onClose={() => setMenuOpen(false)}
        side="bottom"
        align="end"
        sideOffset={6}
        role="menu"
        ariaLabel={overflowButtonAriaLabel}
        className="nm-animate-menu min-w-[144px] rounded-xl border border-line bg-surface p-1 shadow-popover"
      >
        {overflowItems.map((item) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              aria-current={active ? 'page' : undefined}
              title={item.title ?? item.label}
              onClick={() => {
                setMenuOpen(false);
                onChange(item.id);
              }}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition',
                active
                  ? 'bg-accent-soft font-semibold text-accent-ink'
                  : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
              )}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                {item.icon}
                <span className="truncate">{item.label}</span>
              </span>
              {active && <Check className="h-3.5 w-3.5 shrink-0 text-accent-ink" />}
            </button>
          );
        })}
      </MoteAnchoredSurface>
    </div>
  );
}
