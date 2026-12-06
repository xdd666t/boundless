import React from 'react';
import { cn, formatDimensions } from '../../shared/utils';

export interface SideBySideCompareViewProps {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel: string;
  afterLabel: string;
  beforeWidth: number;
  beforeHeight: number;
  afterWidth: number;
  afterHeight: number;
  checkerboard: boolean;
  backdropColor?: string | null;
}

function formatPaneBadge(label: string, width: number, height: number): string {
  const dims = formatDimensions(width, height);
  return label.includes(dims) ? label : `${label} · ${dims}`;
}

export const SideBySideCompareView: React.FC<SideBySideCompareViewProps> = ({
  beforeUrl,
  afterUrl,
  beforeLabel,
  afterLabel,
  beforeWidth,
  beforeHeight,
  afterWidth,
  afterHeight,
  checkerboard,
  backdropColor,
}) => {
  const paneBgClass = backdropColor ? '' : checkerboard ? 'upm-checkerboard' : 'bg-canvas';
  const paneStyle = backdropColor ? { backgroundColor: backdropColor } : undefined;

  return (
    <div
      data-testid="image-compare-side-by-side"
      className="grid h-full w-full grid-cols-2 gap-3 p-3 pb-14"
    >
      <div
        style={paneStyle}
        className={cn(
          'relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden rounded-xl border border-line/80 p-3',
          paneBgClass
        )}
      >
        <span className="pointer-events-none absolute left-3 top-3 z-10 rounded-md bg-slate-900/85 px-2 py-0.5 font-mono text-2xs font-medium text-white">
          {formatPaneBadge(beforeLabel, beforeWidth, beforeHeight)}
        </span>
        <img
          src={beforeUrl}
          alt={beforeLabel}
          draggable={false}
          decoding="async"
          className="max-h-full max-w-full object-contain ring-1 ring-line/55"
        />
      </div>

      <div
        style={paneStyle}
        className={cn(
          'relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden rounded-xl border border-accent/45 p-3',
          paneBgClass
        )}
      >
        <span className="pointer-events-none absolute right-3 top-3 z-10 rounded-md bg-accent/95 px-2 py-0.5 font-mono text-2xs font-medium text-accent-contrast">
          {formatPaneBadge(afterLabel, afterWidth, afterHeight)}
        </span>
        <img
          src={afterUrl}
          alt={afterLabel}
          draggable={false}
          decoding="async"
          className="max-h-full max-w-full object-contain ring-1 ring-line/55"
        />
      </div>
    </div>
  );
};
