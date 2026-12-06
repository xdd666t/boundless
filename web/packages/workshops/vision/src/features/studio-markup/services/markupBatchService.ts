import { buildOutputFileName, type ImageAsset } from '../../../business';
import { formatBytes } from '../../../shared/utils';
import type { StudioMarkupHostPort } from '../contracts';
import type { FloatingWatermarkItem, MarkupScene } from '../types';
import { ADAPTIVE_BG_ID } from '../types';
import {
  extractAdaptiveMockupPalette,
  sampleImageToSmallImageData,
} from './adaptiveMockupPalette';
import { exportMarkupSceneToPng } from './markupExportService';
import { revokeMarkupBlobUrl } from './markupHistory';

export function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('读取图像失败'));
    img.src = url;
  });
}

function clampWatermarksForTarget(
  items: readonly FloatingWatermarkItem[],
  targetW: number,
  targetH: number
): FloatingWatermarkItem[] {
  return items.map((w) => ({
    ...w,
    x: Math.max(0, Math.min(Math.max(0, targetW - w.width), w.x)),
    y: Math.max(0, Math.min(Math.max(0, targetH - w.height), w.y)),
  }));
}

export async function runSingleMarkupExport(params: {
  action: 'apply' | 'replace' | 'copy' | 'save';
  asset: ImageAsset;
  sourceImg: HTMLImageElement;
  scene: MarkupScene;
  recommendedTheme: 'light' | 'dark';
  port: StudioMarkupHostPort;
  isStale: () => boolean;
  onReplaced: (assetId: string) => void;
}): Promise<void> {
  const { action, asset, sourceImg, scene, recommendedTheme, port, isStale, onReplaced } = params;
  const res = await exportMarkupSceneToPng(sourceImg, scene, recommendedTheme);
  if (isStale()) {
    revokeMarkupBlobUrl(res.blobUrl);
    return;
  }
  if (action === 'apply') {
    port.onApplyOutput(asset.id, {
      bytes: res.bytes, blobUrl: res.blobUrl, mimeType: res.mimeType, format: res.format,
      width: res.width, height: res.height, size: res.bytes.byteLength, durationMs: res.durationMs,
      toolId: 'markup', summary: `水印标注导出 (${res.width}×${res.height})`, createdAt: Date.now(),
    });
    port.onPushToast(`高分辨率合成完成 (${formatBytes(res.bytes.byteLength)})`, 'success');
    return;
  }
  try {
    if (action === 'replace') {
      port.onReplaceSource(asset.id, { bytes: res.bytes, format: res.format, mimeType: res.mimeType, width: res.width, height: res.height });
      onReplaced(asset.id);
      port.onPushToast('已将合成图覆盖为当前源图', 'success');
    } else if (action === 'copy') {
      await port.onCopyBytes(res.bytes, res.mimeType);
    } else {
      await port.onSaveBytes(res.bytes, buildOutputFileName(asset.name, 'png', '{name}_markup', 1), 'png');
    }
  } finally {
    revokeMarkupBlobUrl(res.blobUrl);
  }
}

function buildBatchTargetScene(
  img: HTMLImageElement,
  templateScene: MarkupScene
): { targetScene: MarkupScene; recommendedTheme: 'light' | 'dark' } {
  const small = sampleImageToSmallImageData(img, 32);
  const pal = small ? extractAdaptiveMockupPalette(small) : null;
  const nextMockup =
    templateScene.mockup.enabled && templateScene.mockup.backgroundId === ADAPTIVE_BG_ID && pal
      ? {
          ...templateScene.mockup,
          customGradient: templateScene.mockup.adaptiveVariant === 1 ? pal.complementStops : pal.primaryStops,
        }
      : templateScene.mockup;
  return {
    recommendedTheme: pal?.recommendedFrameTheme ?? 'dark',
    targetScene: {
      tiled: templateScene.tiled,
      watermarks: clampWatermarksForTarget(templateScene.watermarks, img.naturalWidth, img.naturalHeight),
      privacies: [],
      annotations: [],
      mockup: nextMockup,
    },
  };
}

export async function runBatchMarkupSync(params: {
  targets: readonly ImageAsset[];
  templateScene: MarkupScene;
  signal: AbortSignal;
  port: StudioMarkupHostPort;
  onProgress: (done: number, total: number) => void;
}): Promise<{ succeeded: number; failed: number; cancelled: boolean }> {
  const { targets, templateScene, signal, port, onProgress } = params;
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < targets.length; i += 1) {
    if (signal.aborted) return { succeeded, failed, cancelled: true };
    const asset = targets[i];
    try {
      const img = await loadImageElement(asset.originalUrl);
      if (signal.aborted) return { succeeded, failed, cancelled: true };
      const { targetScene, recommendedTheme } = buildBatchTargetScene(img, templateScene);
      const res = await exportMarkupSceneToPng(img, targetScene, recommendedTheme);
      if (signal.aborted) {
        revokeMarkupBlobUrl(res.blobUrl);
        return { succeeded, failed, cancelled: true };
      }
      port.onApplyOutput(asset.id, {
        bytes: res.bytes, blobUrl: res.blobUrl, mimeType: res.mimeType, format: res.format,
        width: res.width, height: res.height, size: res.bytes.byteLength, durationMs: res.durationMs,
        toolId: 'markup', summary: `批量水印/套壳 (${res.width}×${res.height})`, createdAt: Date.now(),
      });
      succeeded += 1;
    } catch {
      failed += 1;
    }
    onProgress(i + 1, targets.length);
  }
  return { succeeded, failed, cancelled: false };
}
