import { useCallback } from 'react';
import { TOOL_META_MAP, type OnlineImageDragPayload, type ToolId } from '../../../business';
import { usePictureStoreApi } from '../../store/usePictureStore';
import { usePlatform } from '../../../shared/platform';

function makeSafeDragFileName(payload: OnlineImageDragPayload, ext: string): string {
  const base = payload.title
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, '_')
    .trim()
    .slice(0, 40);
  const cleanExt = ext.replace(/^\./, '').toLowerCase() || 'png';
  return `${base || payload.id}.${cleanExt}`;
}

export function useOnlineDropToTool(onDone?: () => void) {
  const bridge = usePlatform();
  const pictureStore = usePictureStoreApi();

  return useCallback(
    async (payload: OnlineImageDragPayload, toolId: ToolId) => {
      const store = pictureStore.getState();
      const toolLabel = TOOL_META_MAP[toolId].label;
      store.pushToast(`正在下载原图并送入「${toolLabel}」…`, 'info');
      try {
        const bin = await bridge.fetchOnlineImageBinary({ assetToken: payload.assetToken });
        const fileName = makeSafeDragFileName(payload, bin.ext);
        const res = await store.importFiles([
          { fileName, mimeType: bin.mimeType, bytes: bin.bytes },
        ]);
        const added = res.added[0];
        if (!added) {
          store.pushToast('拖入图片解码失败，请改用预览弹窗重试', 'warning');
          return;
        }
        store.selectAsset(added.id);
        store.setActiveTool(toolId);
        onDone?.();
        store.pushToast(
          bin.degradedToThumb
            ? `原图受限已降级预览图，并送入「${toolLabel}」工坊`
            : `已将在线素材送入「${toolLabel}」工坊`,
          bin.degradedToThumb ? 'warning' : 'success'
        );
      } catch (err) {
        store.pushToast(
          err instanceof Error ? err.message : '下载在线图片失败，无法送入工坊',
          'error'
        );
      }
    },
    [bridge, onDone, pictureStore]
  );
}
