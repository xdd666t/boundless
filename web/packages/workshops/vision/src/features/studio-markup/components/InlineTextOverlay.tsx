import React, { useEffect, useRef, useState } from 'react';
import type { InlineEditTarget, MockupLayoutMetrics } from '../types';

export interface InlineTextOverlayProps {
  target: InlineEditTarget | null;
  layout: MockupLayoutMetrics;
  scale: number;
  onCommit: (target: InlineEditTarget, nextText: string) => void;
  onCancel: () => void;
}

export const InlineTextOverlay: React.FC<InlineTextOverlayProps> = ({
  target,
  layout,
  scale,
  onCommit,
  onCancel,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [value, setValue] = useState('');
  const committedRef = useRef(false);

  useEffect(() => {
    if (!target) return;
    committedRef.current = false;
    setValue(target.text);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [target?.id, target?.kind]);

  if (!target) return null;

  const left = (layout.imageX + target.x) * scale;
  const top = (layout.imageY + target.y) * scale;
  const minWidth = Math.max(110, target.width * scale);
  const height = Math.max(24, target.height * scale);
  const fontSize = Math.max(12, Math.round(target.fontSize * scale));

  const submit = () => {
    if (committedRef.current) return;
    committedRef.current = true;
    const trimmed = value.trim();
    if (trimmed) onCommit(target, trimmed);
    else onCancel();
  };

  return (
    <input
      ref={inputRef}
      type="text"
      data-testid="markup-inline-text-input"
      aria-label="画布就地编辑文字"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={submit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          submit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          committedRef.current = true;
          onCancel();
        }
      }}
      style={{
        left: `${Math.round(left)}px`,
        top: `${Math.round(top)}px`,
        minWidth: `${Math.round(minWidth)}px`,
        height: `${Math.round(height)}px`,
        fontSize: `${fontSize}px`,
        color: target.color,
        textAlign: target.align,
      }}
      className="absolute z-30 rounded border border-accent bg-slate-950/35 px-1.5 font-semibold leading-none shadow-soft outline-none backdrop-blur-[1px]"
    />
  );
};
