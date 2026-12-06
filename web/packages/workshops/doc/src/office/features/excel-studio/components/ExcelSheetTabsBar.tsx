import React, { useEffect, useRef, useState } from 'react';
import { Check, MoreHorizontal, Table2 } from 'lucide-react';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { cn } from '../../../shared/utils';
import type { ParsedTableSheet } from '../types';

const TAB_GAP = 4;
const OVERFLOW_BTN_RESERVE = 36;

export function computeVisibleSheetCount(containerWidth: number, pillWidths: readonly number[]): number {
  const total = pillWidths.length;
  if (total <= 1 || containerWidth <= 0) return total;
  const fullWidth = pillWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, total - 1) * TAB_GAP;
  if (fullWidth <= containerWidth) return total;

  const available = Math.max(0, containerWidth - OVERFLOW_BTN_RESERVE);
  let used = 0;
  let count = 0;
  for (let i = 0; i < total; i += 1) {
    const nextUsed = count === 0 ? pillWidths[i] : used + TAB_GAP + pillWidths[i];
    if (nextUsed > available && count >= 1) break;
    used = nextUsed;
    count += 1;
  }
  return Math.max(1, Math.min(total - 1, count));
}

function estimatePillWidth(sheet: ParsedTableSheet): number {
  return Math.min(168, Math.max(72, sheet.name.length * 10 + String(sheet.rows.length).length * 7 + 44));
}

export interface ExcelSheetTabsBarProps {
  sheets: readonly ParsedTableSheet[];
  activeIdx: number;
  onSelect: (idx: number) => void;
}

export const ExcelSheetTabsBar: React.FC<ExcelSheetTabsBarProps> = ({
  sheets,
  activeIdx,
  onSelect,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const overflowBtnRef = useRef<HTMLButtonElement>(null);
  const [visibleCount, setVisibleCount] = useState(sheets.length);
  const [overflowOpen, setOverflowOpen] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const recalc = () => {
      const containerWidth = Math.floor(el.getBoundingClientRect().width || el.clientWidth);
      const children = measureRef.current ? Array.from(measureRef.current.children) : [];
      const widths = sheets.map((s, idx) => {
        const node = children[idx] as HTMLElement | undefined;
        const measured = node ? Math.ceil(node.getBoundingClientRect().width || node.offsetWidth) : 0;
        return measured > 0 ? measured : estimatePillWidth(s);
      });
      const next = computeVisibleSheetCount(containerWidth, widths);
      setVisibleCount((prev) => (prev === next ? prev : next));
    };
    recalc();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(recalc);
    observer.observe(el);
    return () => observer.disconnect();
  }, [sheets]);

  const safeVisibleCount = Math.min(Math.max(1, visibleCount), sheets.length);
  const visibleSheets = sheets.slice(0, safeVisibleCount);
  const overflowSheets = sheets.slice(safeVisibleCount);
  const activeInOverflow = activeIdx >= safeVisibleCount;

  useEffect(() => {
    if (overflowSheets.length === 0 && overflowOpen) setOverflowOpen(false);
  }, [overflowSheets.length, overflowOpen]);

  if (sheets.length <= 1) return null;

  return (
    <div className="relative flex items-center gap-2 rounded-xl border border-line bg-surface px-2.5 py-1.5">
      <span className="inline-flex shrink-0 items-center gap-1 text-2xs font-semibold text-ink-subtle">
        <Table2 className="h-3.5 w-3.5 text-accent-ink" />
        工作表 ({sheets.length})
      </span>

      <div ref={containerRef} className="relative flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        <div
          ref={measureRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute left-0 top-0 flex items-center gap-1 whitespace-nowrap"
        >
          {sheets.map((s, idx) => (
            <span key={`m-${idx}`} className="inline-flex max-w-[168px] items-center gap-1 rounded-lg px-2.5 py-1 text-2xs font-semibold">
              <span className="truncate">{s.name}</span>
              <span className="font-mono text-3xs">{s.rows.length}</span>
            </span>
          ))}
        </div>

        <div role="tablist" aria-label="Excel 工作表切换" className="flex min-w-0 items-center gap-1">
          {visibleSheets.map((sheet, idx) => {
            const active = idx === activeIdx;
            const label = `${sheet.name}（${sheet.rows.length} 行）`;
            return (
              <button
                key={`${sheet.name}-${idx}`}
                type="button"
                role="tab"
                aria-selected={active}
                title={label}
                onClick={() => onSelect(idx)}
                className={cn(
                  'inline-flex max-w-[168px] shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-2xs font-semibold transition-colors',
                  active
                    ? 'bg-accent text-accent-contrast shadow-sm'
                    : 'bg-sidebar/60 text-ink-muted hover:bg-surface-hover hover:text-ink'
                )}
              >
                <span className="truncate">{sheet.name}</span>
                <span className={cn('shrink-0 font-mono text-3xs tabular-nums', active ? 'opacity-85' : 'text-ink-subtle')}>
                  {sheet.rows.length}
                </span>
              </button>
            );
          })}
        </div>

        {overflowSheets.length > 0 && (
          <>
            <button
              ref={overflowBtnRef}
              type="button"
              onClick={() => setOverflowOpen((v) => !v)}
              aria-label={`更多工作表（还有 ${overflowSheets.length} 个）`}
              aria-expanded={overflowOpen}
              aria-haspopup="menu"
              title={`更多工作表（还有 ${overflowSheets.length} 个）`}
              className={cn(
                'relative inline-flex h-7 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors',
                activeInOverflow
                  ? 'border-accent-ink/45 bg-accent-soft text-accent-ink'
                  : 'border-line bg-sidebar/60 text-ink-muted hover:bg-surface-hover hover:text-ink'
              )}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
              {activeInOverflow && (
                <span
                  data-testid="sheet-overflow-active-dot"
                  aria-hidden="true"
                  className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent"
                />
              )}
            </button>

            <MoteAnchoredSurface
              open={overflowOpen}
              anchor={overflowBtnRef.current}
              ignoreOutsideRefs={[overflowBtnRef]}
              onClose={() => setOverflowOpen(false)}
              side="bottom"
              align="end"
              sideOffset={6}
              role="menu"
              ariaLabel="更多工作表"
              className="om-animate-menu max-h-64 w-[220px] overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-popover"
            >
              <div className="px-2 py-1 text-3xs font-semibold text-ink-subtle">更多工作表</div>
              <div className="space-y-0.5">
                {overflowSheets.map((sheet, offset) => {
                  const realIdx = safeVisibleCount + offset;
                  const active = realIdx === activeIdx;
                  return (
                    <button
                      key={`${sheet.name}-${realIdx}`}
                      type="button"
                      role="menuitem"
                      title={`${sheet.name}（${sheet.rows.length} 行）`}
                      onClick={() => {
                        onSelect(realIdx);
                        setOverflowOpen(false);
                      }}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-surface-hover',
                        active ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-ink'
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate">{sheet.name}</span>
                      <span className="shrink-0 font-mono text-3xs text-ink-subtle">{sheet.rows.length} 行</span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0 text-accent-ink" />}
                    </button>
                  );
                })}
              </div>
            </MoteAnchoredSurface>
          </>
        )}
      </div>
    </div>
  );
};
