import { useCallback, useEffect, useRef } from 'react';
import { createOfficeFileFromNativeFile, type OfficeFileItem } from '../../../business';
import { isEditableEventTarget } from '../../../shared/hooks';
import { toArrayBufferCopy } from '../../../shared/utils';
import type { StagedImageItem } from '../types';

export const ACCEPTED_IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'bmp'] as const;

let stageUidCounter = 0;
function nextStageUid(): string {
  stageUidCounter += 1;
  return `img-${Date.now().toString(36)}-${stageUidCounter.toString(36)}`;
}

export function nextImageRotation(rot: 0 | 90 | 180 | 270): 0 | 90 | 180 | 270 {
  return ((rot + 90) % 360) as 0 | 90 | 180 | 270;
}

export function isAcceptedImageFileName(fileName: string): boolean {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return false;
  const ext = fileName.slice(dot + 1).toLowerCase();
  return (ACCEPTED_IMAGE_EXTS as readonly string[]).includes(ext);
}

export function sortStagedImagesNaturally(items: readonly StagedImageItem[]): StagedImageItem[] {
  return [...items].sort((a, b) =>
    a.file.name.localeCompare(b.file.name, undefined, { numeric: true, sensitivity: 'base' })
  );
}

export function probeImageUrlDimensions(
  previewUrl: string
): Promise<{ width: number; height: number } | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve(
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? { width: img.naturalWidth, height: img.naturalHeight }
          : null
      );
    };
    img.onerror = () => resolve(null);
    img.src = previewUrl;
  });
}

export function useTrackedImageStaging() {
  const urlsRef = useRef<Set<string>>(new Set());
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (unmountTimerRef.current !== null) {
      clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
    return () => {
      unmountTimerRef.current = setTimeout(() => {
        urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
        urlsRef.current.clear();
        unmountTimerRef.current = null;
      }, 0);
    };
  }, []);

  const stageFile = useCallback((file: OfficeFileItem): StagedImageItem => {
    const previewUrl = URL.createObjectURL(
      new Blob([toArrayBufferCopy(file.bytes)], { type: file.mimeType || 'image/png' })
    );
    urlsRef.current.add(previewUrl);
    return {
      id: nextStageUid(),
      file,
      previewUrl,
      rotation: 0,
      width: file.meta?.width,
      height: file.meta?.height,
    };
  }, []);

  const revokeUrl = useCallback((url?: string) => {
    if (url && urlsRef.current.has(url)) {
      URL.revokeObjectURL(url);
      urlsRef.current.delete(url);
    }
  }, []);

  return { stageFile, revokeUrl };
}

export function useImageClipboardPaste(
  onPasteImages: (files: OfficeFileItem[]) => boolean,
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void,
  enabled = true
): void {
  useEffect(() => {
    if (!enabled) return;
    const onPaste = (e: ClipboardEvent) => {
      if (isEditableEventTarget(e.target) || document.querySelector('[role="dialog"]')) return;
      const imgFiles: File[] = [];
      for (const item of Array.from(e.clipboardData?.items ?? [])) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imgFiles.push(f);
        }
      }
      if (imgFiles.length === 0) return;
      e.preventDefault();
      void Promise.all(
        imgFiles.map((f, i) =>
          createOfficeFileFromNativeFile(
            new File([f], f.name || `粘贴图片_${Date.now()}_${i + 1}.png`, {
              type: f.type || 'image/png',
            }),
            'local'
          )
        )
      ).then((created) => {
        const accepted = onPasteImages(created);
        if (accepted) onToast(`已从剪贴板粘贴 ${created.length} 张图片`, 'success');
      });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [enabled, onPasteImages, onToast]);
}
