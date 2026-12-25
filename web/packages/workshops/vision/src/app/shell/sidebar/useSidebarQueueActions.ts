import { useMemo } from 'react';
import { buildOutputFileName, type ImageAsset } from '../../../business';
import { copyBytesWithToast, saveBytesWithToast } from '../../adapters/imageClipboardIo';
import { usePictureStoreApi, type PictureStore } from '../../store/usePictureStore';
import { usePlatform, useMoteVisionExtras, type MoteVisionRelayItem, type PlatformBridge } from '../../../shared/platform';
import { formatBytes } from '../../../shared/utils';

function buildRelayItem(asset: ImageAsset): MoteVisionRelayItem {
  if (asset.output) {
    return {
      name: buildOutputFileName(asset.name, asset.output.format, '{name}', 1),
      mimeType: asset.output.mimeType,
      bytes: asset.output.bytes,
    };
  }
  return {
    name: asset.name,
    mimeType: asset.mimeType,
    bytes: asset.originalBytes,
    sourcePath: asset.sourcePath,
  };
}

function copyAssetOriginalBytes(pictureStore: PictureStore, bridge: PlatformBridge, asset: ImageAsset): void {
  const { pushToast } = pictureStore.getState();
  const src = asset.pristineOriginal;
  const bytes = src ? src.bytes : asset.originalBytes;
  const mimeType = src ? src.mimeType : asset.mimeType;
  void copyBytesWithToast(bridge, pushToast, {
    bytes,
    mimeType,
    successToast: `已复制原图到剪贴板（${formatBytes(bytes.byteLength)}）`,
  });
}

function saveAssetBytes(pictureStore: PictureStore, bridge: PlatformBridge, asset: ImageAsset): void {
  const { pushToast } = pictureStore.getState();
  const out = asset.output;
  const payload = out
    ? { bytes: out.bytes, fileName: buildOutputFileName(asset.name, out.format, '{name}', 1), ext: out.format }
    : { bytes: asset.originalBytes, fileName: asset.name, ext: asset.format || 'png' };
  void saveBytesWithToast(bridge, pushToast, payload);
}

function promoteAssetOutputSource(pictureStore: PictureStore, asset: ImageAsset): void {
  if (!asset.output) return;
  const { replaceAssetSource, pushToast } = pictureStore.getState();
  replaceAssetSource(asset.id, {
    bytes: asset.output.bytes,
    format: asset.output.format,
    mimeType: asset.output.mimeType,
    width: asset.output.width || asset.width,
    height: asset.output.height || asset.height,
  });
  pushToast('已将处理结果提升为当前源图，可随时右键恢复最初原图', 'success');
}

export function useSidebarQueueActions() {
  const bridge = usePlatform();
  const extras = useMoteVisionExtras();
  const pictureStore = usePictureStoreApi();

  return useMemo(
    () => ({
      onCopyAssetResult: (asset: ImageAsset) => {
        if (!asset.output) return;
        const { pushToast } = pictureStore.getState();
        void copyBytesWithToast(bridge, pushToast, {
          bytes: asset.output.bytes,
          mimeType: asset.output.mimeType,
          successToast: `已复制处理结果到剪贴板（${formatBytes(asset.output.size)}）`,
        });
      },
      onCopyAssetOriginal: (asset: ImageAsset) => copyAssetOriginalBytes(pictureStore, bridge, asset),
      onSaveAsset: (asset: ImageAsset) => saveAssetBytes(pictureStore, bridge, asset),
      onSearchSimilarAsset: (asset: ImageAsset) => {
        pictureStore.getState().openReverseImageSearch({
          bytes: asset.originalBytes,
          mimeType: asset.mimeType,
          name: asset.name,
          width: asset.width,
          height: asset.height,
        });
      },
      onPromoteAssetOutput: (asset: ImageAsset) => promoteAssetOutputSource(pictureStore, asset),
      onClearAssetOutput: (id: string) => {
        const { clearAssetOutput, pushToast } = pictureStore.getState();
        clearAssetOutput(id);
        pushToast('已还原为未处理原图', 'info');
      },
      onRestorePristineSource: (id: string) => {
        const { assets, restorePristineSource, pushToast } = pictureStore.getState();
        const target = assets.find((a) => a.id === id);
        if (!target?.pristineOriginal) return;
        const origName = target.pristineOriginal.name;
        restorePristineSource(id);
        pushToast(`已恢复最初原图「${origName}」`, 'success');
      },
      onPinToFileTray:
        extras && extras.canOpenFileTray !== false
          ? (asset: ImageAsset) => {
            const { pushToast } = pictureStore.getState();
            void extras
              .pinToFileTray([buildRelayItem(asset)])
              .then((count) => {
                if (count > 0) pushToast(`已将「${asset.name}」存入全局暂存箱`, 'success');
              })
              .catch((err) => {
                pushToast(err instanceof Error ? err.message : '存入暂存箱失败', 'error');
              });
          }
        : undefined,
      onRelayToDocPdf: extras
        ? (asset: ImageAsset) => {
            const { pushToast } = pictureStore.getState();
            void extras
              .relayToDocWorkshop([buildRelayItem(asset)], 'image-to-pdf')
              .catch((err) => {
                pushToast(err instanceof Error ? err.message : '送往图片转 PDF 失败', 'error');
              });
          }
        : undefined,
      onRelayToDocOcr: extras
        ? (asset: ImageAsset) => {
            const { pushToast } = pictureStore.getState();
            void extras
              .relayToDocWorkshop([buildRelayItem(asset)], 'doc-ocr')
              .catch((err) => {
                pushToast(err instanceof Error ? err.message : '送往离线 OCR 失败', 'error');
              });
          }
        : undefined,
      onShowInFolder: extras
        ? (asset: ImageAsset) => {
            if (!asset.sourcePath) return;
            void extras.showInFolder(asset.sourcePath).catch(() => {});
          }
        : undefined,
    }),
    [bridge, extras, pictureStore]
  );
}
