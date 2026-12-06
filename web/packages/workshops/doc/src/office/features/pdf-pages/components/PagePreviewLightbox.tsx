import React from 'react';
import { X } from 'lucide-react';
import { MoteLightbox, useRetainedValue } from '@boundless/workshop-sdk';

export interface PagePreviewState {
  url: string;
  label: string;
}

export interface PagePreviewLightboxProps {
  previewState: PagePreviewState | null;
  onClose: () => void;
}

export const PagePreviewLightbox: React.FC<PagePreviewLightboxProps> = ({
  previewState,
  onClose,
}) => {
  const open = Boolean(previewState);
  const retained = useRetainedValue(previewState, open);
  return (
    <MoteLightbox
      open={open}
      onClose={onClose}
      ariaLabel={retained?.label ?? '页面预览'}
    >
      {retained && (
        <div className="flex max-h-[90vh] max-w-[90vw] flex-col items-center gap-2">
          <div className="flex w-full items-center justify-between gap-4 rounded-xl bg-slate-900/[0.92] px-4 py-2 text-xs text-white">
            <span className="truncate font-semibold" title={retained.label}>
              {retained.label}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-white/80 hover:bg-white/10 hover:text-white"
              aria-label="关闭预览"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <img
            src={retained.url}
            alt={retained.label}
            className="max-h-[78vh] max-w-full rounded-xl bg-white object-contain shadow-2xl"
          />
        </div>
      )}
    </MoteLightbox>
  );
};
