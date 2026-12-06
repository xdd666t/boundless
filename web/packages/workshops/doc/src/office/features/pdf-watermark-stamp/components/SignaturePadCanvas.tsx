import React, { useRef, useState } from 'react';
import { Eraser, PenTool, Undo2 } from 'lucide-react';
import { cn } from '../../../shared/utils';
import { buildRangeTrackStyle, computeAutoTrimBounds } from '../services/stampGeometry';

const INK_COLORS = [
  { label: '纯黑', value: '#111827' },
  { label: '签字蓝', value: '#1d4ed8' },
  { label: '印章红', value: '#dc2626' },
];

interface PadStroke {
  color: string;
  lineWidth: number;
  points: Array<{ x: number; y: number }>;
}

export interface SignaturePadCanvasProps {
  className?: string;
  onChangeDataUrl: (dataUrl: string | null) => void;
}

function redrawStrokesOnCanvas(canvas: HTMLCanvasElement, strokes: readonly PadStroke[]): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (stroke.points.length === 1) {
      const p = stroke.points[0];
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1.5, stroke.lineWidth / 2), 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length; i += 1) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    ctx.stroke();
  }
}

function exportAutoTrimmedPng(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const bounds = computeAutoTrimBounds(imgData.data, canvas.width, canvas.height, 8);
  if (!bounds) return null;
  const trimmed = document.createElement('canvas');
  trimmed.width = bounds.width;
  trimmed.height = bounds.height;
  try {
    const tCtx = trimmed.getContext('2d', { willReadFrequently: true });
    if (!tCtx) return canvas.toDataURL('image/png');
    tCtx.drawImage(canvas, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
    return trimmed.toDataURL('image/png');
  } finally {
    trimmed.width = 0;
    trimmed.height = 0;
  }
}

export const SignaturePadCanvas: React.FC<SignaturePadCanvasProps> = ({
  className,
  onChangeDataUrl,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<PadStroke[]>([]);
  const activeStrokeRef = useRef<PadStroke | null>(null);
  const [inkColor, setInkColor] = useState('#111827');
  const [strokeWidth, setStrokeWidth] = useState(3.5);
  const [strokeCount, setStrokeCount] = useState(0);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const syncOutput = () => {
    const canvas = canvasRef.current;
    if (!canvas || strokesRef.current.length === 0) {
      onChangeDataUrl(null);
      return;
    }
    onChangeDataUrl(exportAutoTrimmedPng(canvas));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const stroke: PadStroke = { color: inkColor, lineWidth: strokeWidth * 2, points: [getPoint(e)] };
    activeStrokeRef.current = stroke;
    strokesRef.current = [...strokesRef.current, stroke];
    setStrokeCount(strokesRef.current.length);
    redrawStrokesOnCanvas(canvas, strokesRef.current);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const stroke = activeStrokeRef.current;
    const canvas = canvasRef.current;
    if (!stroke || !canvas) return;
    stroke.points.push(getPoint(e));
    redrawStrokesOnCanvas(canvas, strokesRef.current);
  };

  const finishStroke = () => {
    if (!activeStrokeRef.current) return;
    activeStrokeRef.current = null;
    syncOutput();
  };

  const undoLastStroke = () => {
    const canvas = canvasRef.current;
    if (!canvas || strokesRef.current.length === 0) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStrokeCount(strokesRef.current.length);
    redrawStrokesOnCanvas(canvas, strokesRef.current);
    syncOutput();
  };

  const clearPad = () => {
    const canvas = canvasRef.current;
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    if (canvas) redrawStrokesOnCanvas(canvas, []);
    onChangeDataUrl(null);
  };

  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {INK_COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => setInkColor(c.value)}
              className={cn(
                'flex items-center gap-1 rounded-lg border px-2 py-1 text-3xs font-medium transition',
                inkColor === c.value ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-muted'
              )}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.value }} />
              {c.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <label className="text-3xs text-ink-subtle">粗细</label>
          <input
            type="range"
            min={1.5}
            max={8}
            step={0.5}
            aria-label="签名笔触粗细"
            value={strokeWidth}
            onChange={(e) => setStrokeWidth(Number(e.target.value))}
            className="om-range w-16"
            style={buildRangeTrackStyle(strokeWidth, 1.5, 8)}
          />
          <button
            type="button"
            disabled={strokeCount === 0}
            onClick={undoLastStroke}
            className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-3xs text-ink-muted hover:text-ink disabled:opacity-40"
            title="撤销上一笔"
          >
            <Undo2 className="h-3 w-3" />
            撤销
          </button>
          <button
            type="button"
            disabled={strokeCount === 0}
            onClick={clearPad}
            className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-3xs text-ink-muted hover:text-ink disabled:opacity-40"
          >
            <Eraser className="h-3 w-3" />
            重写
          </button>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-dashed border-line-strong bg-white">
        <canvas
          ref={canvasRef}
          width={640}
          height={220}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="h-28 w-full cursor-crosshair touch-none"
        />
        {strokeCount === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1.5 text-xs text-slate-400">
            <PenTool className="h-3.5 w-3.5" />
            在此手写您的电子签名（自动裁边透明高清输出）
          </div>
        )}
      </div>
    </div>
  );
};
