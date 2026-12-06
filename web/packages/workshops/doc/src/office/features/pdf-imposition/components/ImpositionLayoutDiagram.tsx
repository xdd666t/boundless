import React from 'react';
import { computeGridSlotsAndCutLines, getImpositionSheetSpec } from '../services/impositionGeometry';
import type { ImpositionOptions } from '../types';

export interface ImpositionLayoutDiagramProps {
  options: ImpositionOptions;
}

export const ImpositionLayoutDiagram: React.FC<ImpositionLayoutDiagramProps> = ({ options }) => {
  const spec = getImpositionSheetSpec(options.layout);
  const { slots, cutLines } = computeGridSlotsAndCutLines(spec, options.marginPt, options.gapPt);
  const isLandscape = spec.sheetWidth > spec.sheetHeight;

  return (
    <div
      className="flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-line bg-sidebar/45 px-2.5 py-2"
      aria-label="A4 拼版实时几何示意图"
    >
      <svg
        viewBox={`0 0 ${spec.sheetWidth} ${spec.sheetHeight}`}
        className={isLandscape ? 'h-[62px] w-[88px]' : 'h-[78px] w-[56px]'}
        role="img"
        aria-label={`${isLandscape ? 'A4 横向' : 'A4 纵向'} ${spec.perSheet}合1 实时预览`}
      >
        <rect
          x={2}
          y={2}
          width={spec.sheetWidth - 4}
          height={spec.sheetHeight - 4}
          rx={10}
          fill="#ffffff"
          stroke="rgb(var(--color-border-strong))"
          strokeWidth={8}
        />
        {slots.map((slot, idx) => {
          const svgY = spec.sheetHeight - (slot.y + slot.height);
          const cx = slot.x + slot.width / 2;
          const cy = svgY + slot.height / 2;
          const fontSize = spec.perSheet === 4 ? 54 : 62;
          return (
            <g key={idx}>
              <rect
                x={slot.x}
                y={svgY}
                width={slot.width}
                height={slot.height}
                rx={8}
                fill="rgb(var(--color-accent-soft))"
                stroke="rgb(var(--color-accent))"
                strokeWidth={5}
                strokeOpacity={0.65}
              />
              <text
                x={cx}
                y={cy}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={fontSize}
                fontWeight={700}
                fill="rgb(var(--color-accent-ink))"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                #{idx + 1}
              </text>
              {options.printFileNameLabel && (
                <rect
                  x={slot.x + 12}
                  y={svgY + slot.height - 28}
                  width={Math.min(slot.width * 0.55, 110)}
                  height={16}
                  rx={4}
                  fill="rgb(var(--color-ink-subtle))"
                  fillOpacity={0.55}
                />
              )}
            </g>
          );
        })}
        {options.drawCutLines &&
          cutLines.map((line, idx) => (
            <line
              key={idx}
              x1={line.x1}
              y1={spec.sheetHeight - line.y1}
              x2={line.x2}
              y2={spec.sheetHeight - line.y2}
              stroke="#64748b"
              strokeWidth={5}
              strokeDasharray="16 12"
            />
          ))}
      </svg>
      <span className="font-mono text-[10px] text-ink-subtle tabular-nums">
        {isLandscape ? 'A4 横' : 'A4 纵'} · {options.marginPt}/{options.gapPt}pt
      </span>
    </div>
  );
};
