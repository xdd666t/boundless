import React, { useRef, useState } from 'react';
import { Check, FolderOpen, Inbox, UploadCloud } from 'lucide-react';
import { usePlatform } from '../../shared/platform';
import { cn, getFileExtension } from '../../shared/utils';
import { useWorkflowRuntime } from '../context/WorkflowContext';
import {
  createOfficeFileFromBytes,
  createOfficeFileFromNativeFile,
  type OfficeFileItem,
} from '../entities';
import { getCompatibleToolsForExtension } from '../registry/toolRegistry';

export interface FileDropZoneProps {
  acceptedExtensions: readonly string[];
  multiple?: boolean;
  title?: string;
  subtitle?: string;
  trayFiles?: readonly OfficeFileItem[];
  onFilesSelected: (files: OfficeFileItem[]) => void;
  onRejectedFiles?: (rejectedNames: string[]) => void;
  compact?: boolean;
  hideExtBadges?: boolean;
  primaryActionVariant?: 'primary' | 'secondary';
  className?: string;
}

function isAccepted(fileName: string, accepted: readonly string[]): boolean {
  if (accepted.length === 0) return true;
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return false;
  const ext = fileName.slice(dot + 1).toLowerCase();
  return accepted.includes(ext);
}

function isNativeFileDrag(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files');
}

const TrayQuickPicker: React.FC<{
  files: readonly OfficeFileItem[];
  multiple: boolean;
  loadedIds: ReadonlySet<string>;
  onPickSingle: (file: OfficeFileItem) => void;
  onPickAll: () => void;
  onClose: () => void;
}> = ({ files, multiple, loadedIds, onPickSingle, onPickAll, onClose }) => (
  <div className="om-animate-fade rounded-xl border border-line bg-surface p-2.5 shadow-soft">
    <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
      <span className="text-2xs font-semibold text-ink-muted">
        点击立即载入兼容的暂存箱文件
      </span>
      <div className="flex items-center gap-2">
        {multiple && files.length >= 2 && (
          <button
            type="button"
            onClick={onPickAll}
            className="text-2xs font-semibold text-accent-ink hover:underline"
          >
            全部载入 ({files.length})
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="text-2xs text-ink-subtle hover:text-ink"
        >
          收起
        </button>
      </div>
    </div>
    <div className="flex flex-wrap gap-1.5">
      {files.map((file) => {
        const isLoaded = loadedIds.has(file.id);
        return (
          <button
            key={file.id}
            type="button"
            onClick={() => onPickSingle(file)}
            className={cn(
              'inline-flex max-w-[240px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors',
              isLoaded
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-line bg-sidebar/70 text-ink hover:border-accent/55 hover:bg-accent-soft/45'
            )}
          >
            <span className="rounded bg-accent-soft px-1 py-0.5 font-mono text-3xs font-semibold uppercase text-accent-ink">
              {file.extension || 'file'}
            </span>
            <span className="truncate" title={file.name}>{file.name}</span>
            {isLoaded && <Check className="h-3 w-3 shrink-0 text-success" />}
          </button>
        );
      })}
    </div>
  </div>
);

const CompactDropStrip: React.FC<{
  title?: string;
  extBadges: readonly string[];
  isDragOver: boolean;
  trayCount: number;
  trayPickerOpen: boolean;
  onBrowse: () => void;
  onToggleTrayPicker: () => void;
  dragHandlers: Pick<
    React.HTMLAttributes<HTMLDivElement>,
    'onDragEnter' | 'onDragOver' | 'onDragLeave' | 'onDrop'
  >;
}> = ({
  title,
  extBadges,
  isDragOver,
  trayCount,
  trayPickerOpen,
  onBrowse,
  onToggleTrayPicker,
  dragHandlers,
}) => (
  <div
    {...dragHandlers}
    className={cn(
      'flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed px-3.5 py-2.5 transition-colors duration-150',
      isDragOver
        ? 'border-accent bg-accent-soft/55 shadow-soft'
        : 'border-line bg-sidebar/45 hover:border-accent/55 hover:bg-surface-hover/40'
    )}
  >
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      <div
        className={cn(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors',
          isDragOver ? 'bg-accent text-accent-contrast' : 'bg-accent-soft text-accent-ink'
        )}
      >
        <UploadCloud className="h-3.5 w-3.5" strokeWidth={2} />
      </div>
      <span
        className="truncate text-xs font-medium text-ink"
        title={isDragOver ? '松开鼠标立即追加文件' : (title ?? '拖入更多文件追加到队列')}
      >
        {isDragOver ? '松开鼠标立即追加文件' : (title ?? '拖入更多文件追加到队列')}
      </span>
      {extBadges.length > 0 && (
        <div className="hidden shrink-0 items-center gap-1 md:flex">
          {extBadges.map((badge) => (
            <span
              key={badge}
              className="rounded border border-line/90 bg-surface px-1.5 py-0.5 font-mono text-3xs text-ink-muted"
            >
              {badge}
            </span>
          ))}
        </div>
      )}
    </div>

    <div className="flex shrink-0 items-center gap-1.5">
      <button type="button" onClick={onBrowse} className="om-btn-secondary px-2.5 py-1 text-2xs">
        <FolderOpen className="h-3.5 w-3.5" />
        添加文件
      </button>
      {trayCount > 0 && (
        <button
          type="button"
          aria-expanded={trayPickerOpen}
          onClick={onToggleTrayPicker}
          className="om-btn-secondary px-2.5 py-1 text-2xs"
        >
          <Inbox className="h-3.5 w-3.5 text-accent-ink" />
          从暂存箱挑选 ({trayCount})
        </button>
      )}
    </div>
  </div>
);

const FullDropCard: React.FC<{
  title?: string;
  subtitle?: string;
  extBadges: readonly string[];
  isDragOver: boolean;
  trayCount: number;
  trayPickerOpen: boolean;
  acceptsImage: boolean;
  primaryActionVariant: 'primary' | 'secondary';
  onBrowse: () => void;
  onToggleTrayPicker: () => void;
  dragHandlers: Pick<
    React.HTMLAttributes<HTMLDivElement>,
    'onDragEnter' | 'onDragOver' | 'onDragLeave' | 'onDrop'
  >;
}> = ({
  title,
  subtitle,
  extBadges,
  isDragOver,
  trayCount,
  trayPickerOpen,
  acceptsImage,
  primaryActionVariant,
  onBrowse,
  onToggleTrayPicker,
  dragHandlers,
}) => (
  <div
    {...dragHandlers}
    className={cn(
      'group relative rounded-2xl border-[1.5px] border-dashed text-center transition-colors duration-150',
      isDragOver
        ? 'border-accent-ink/70 bg-accent-soft/55 shadow-soft'
        : 'border-line-strong/75 bg-sidebar/45 hover:border-accent-ink/55 hover:bg-surface-hover/50'
    )}
  >
    <div
      role="button"
      tabIndex={0}
      aria-label={title ?? '拖放文件到此处或点击选择'}
      onClick={onBrowse}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onBrowse();
        }
      }}
      className="flex cursor-pointer flex-col items-center justify-center rounded-t-2xl px-6 pt-10 pb-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
    >
      <div
        className={cn(
          'mb-3 flex h-11 w-11 items-center justify-center rounded-xl transition-transform duration-150 group-hover:scale-105',
          isDragOver ? 'bg-accent text-accent-contrast shadow-sm' : 'bg-accent-soft text-accent-ink'
        )}
      >
        <UploadCloud className="h-5 w-5" strokeWidth={1.9} />
      </div>
      <p className="text-sm font-semibold text-ink">
        {isDragOver ? '松开鼠标立即载入文件' : (title ?? '将文件拖拽到此处，或点击浏览本地文件')}
      </p>
      <p className="mt-1 text-xs text-ink-muted">
        {subtitle ?? '支持拖拽、点击选取或从暂存箱直接载入'}
      </p>
      {extBadges.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
          {extBadges.map((badge) => (
            <span
              key={badge}
              className="rounded-md border border-line/90 bg-surface px-2 py-0.5 font-mono text-2xs font-medium text-ink-muted"
            >
              {badge}
            </span>
          ))}
        </div>
      )}
    </div>

    <div className="px-6 pb-8">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={onBrowse}
          className={cn(
            primaryActionVariant === 'secondary' ? 'om-btn-secondary' : 'om-btn-primary',
            'px-3 py-1.5 text-xs'
          )}
        >
          <FolderOpen className="h-3.5 w-3.5" />
          选择本地文件
        </button>
        {trayCount > 0 && (
          <button
            type="button"
            aria-expanded={trayPickerOpen}
            onClick={onToggleTrayPicker}
            className="om-btn-secondary px-3 py-1.5 text-xs"
          >
            <Inbox className="h-3.5 w-3.5 text-accent-ink" />
            从暂存箱挑选 ({trayCount})
          </button>
        )}
      </div>
      <p className="mt-3 text-3xs text-ink-subtle">
        {acceptsImage
          ? '拖入文件自动匹配工具 · 空白处 Ctrl+V 贴图 · Ctrl+K 速切工坊'
          : '拖入文件自动匹配工具 · Ctrl+K 速切工坊'}
      </p>
    </div>
  </div>
);

export const FileDropZone: React.FC<FileDropZoneProps> = ({
  acceptedExtensions,
  multiple = true,
  title,
  subtitle,
  trayFiles = [],
  onFilesSelected,
  onRejectedFiles,
  compact = false,
  hideExtBadges = false,
  primaryActionVariant = 'primary',
  className,
}) => {
  const bridge = usePlatform();
  const { onSmartRouteFiles } = useWorkflowRuntime();
  const [isDragOver, setIsDragOver] = useState(false);
  const [trayPickerOpen, setTrayPickerOpen] = useState(false);
  const [loadedTrayIds, setLoadedTrayIds] = useState<Set<string>>(() => new Set());
  const dragCounterRef = useRef(0);

  const compatibleTrayFiles = trayFiles.filter((f) => isAccepted(f.name, acceptedExtensions));
  const acceptsImage = acceptedExtensions.some((e) =>
    ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].includes(e.toLowerCase())
  );
  const extBadges = hideExtBadges
    ? []
    : acceptedExtensions.slice(0, compact ? 3 : 14).map((e) => `.${e.toUpperCase()}`);

  const toggleTrayPicker = () => {
    setTrayPickerOpen((prev) => {
      if (prev) setLoadedTrayIds(new Set());
      return !prev;
    });
  };

  const handleBrowse = async () => {
    const results = await bridge.openFileDialog({
      title: title ?? '选择办公文件',
      multiple,
      binary: true,
      filters:
        acceptedExtensions.length > 0
          ? [{ name: '支持的文件格式', extensions: [...acceptedExtensions] }]
          : undefined,
    });
    if (results.length === 0) return;

    const accepted: OfficeFileItem[] = [];
    const routable: OfficeFileItem[] = [];
    const rejected: string[] = [];
    for (const item of results) {
      if (!item.bytes) {
        rejected.push(item.fileName);
        continue;
      }
      const officeFile = createOfficeFileFromBytes({
        name: item.fileName,
        bytes: item.bytes,
        localPath: item.filePath,
        sourceToolId: 'local',
      });
      if (isAccepted(item.fileName, acceptedExtensions)) {
        accepted.push(officeFile);
      } else if (onSmartRouteFiles && getCompatibleToolsForExtension(officeFile.extension).length > 0) {
        routable.push(officeFile);
      } else {
        rejected.push(item.fileName);
      }
    }
    if (routable.length > 0) onSmartRouteFiles?.(routable, 'wrong-format');
    if (rejected.length > 0) onRejectedFiles?.(rejected);
    if (accepted.length > 0) onFilesSelected(multiple ? accepted : [accepted[0]]);
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNativeFileDrag(e)) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNativeFileDrag(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNativeFileDrag(e)) return;
    e.preventDefault();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) setIsDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNativeFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragOver(false);

    const droppedFiles = Array.from(e.dataTransfer?.files ?? []);
    if (droppedFiles.length === 0) return;

    const accepted: OfficeFileItem[] = [];
    const routable: OfficeFileItem[] = [];
    const rejected: string[] = [];
    for (const nativeFile of droppedFiles) {
      if (isAccepted(nativeFile.name, acceptedExtensions)) {
        if (multiple || accepted.length === 0) {
          accepted.push(await createOfficeFileFromNativeFile(nativeFile, 'local'));
        }
        continue;
      }
      const ext = getFileExtension(nativeFile.name);
      if (onSmartRouteFiles && getCompatibleToolsForExtension(ext).length > 0) {
        routable.push(await createOfficeFileFromNativeFile(nativeFile, 'local'));
      } else {
        rejected.push(nativeFile.name);
      }
    }
    if (routable.length > 0) onSmartRouteFiles?.(routable, 'wrong-format');
    if (rejected.length > 0) onRejectedFiles?.(rejected);
    if (accepted.length > 0) onFilesSelected(accepted);
  };

  const dragHandlers = {
    onDragEnter: handleDragEnter,
    onDragOver: handleDragOver,
    onDragLeave: handleDragLeave,
    onDrop: (e: React.DragEvent<HTMLDivElement>) => void handleDrop(e),
  };

  return (
    <div className={cn('space-y-2', className)}>
      {compact ? (
        <CompactDropStrip
          title={title}
          extBadges={extBadges}
          isDragOver={isDragOver}
          trayCount={compatibleTrayFiles.length}
          trayPickerOpen={trayPickerOpen}
          onBrowse={() => void handleBrowse()}
          onToggleTrayPicker={toggleTrayPicker}
          dragHandlers={dragHandlers}
        />
      ) : (
        <FullDropCard
          title={title}
          subtitle={subtitle}
          extBadges={extBadges}
          isDragOver={isDragOver}
          trayCount={compatibleTrayFiles.length}
          trayPickerOpen={trayPickerOpen}
          acceptsImage={acceptsImage}
          primaryActionVariant={primaryActionVariant}
          onBrowse={() => void handleBrowse()}
          onToggleTrayPicker={toggleTrayPicker}
          dragHandlers={dragHandlers}
        />
      )}

      {trayPickerOpen && compatibleTrayFiles.length > 0 && (
        <TrayQuickPicker
          files={compatibleTrayFiles}
          multiple={multiple}
          loadedIds={loadedTrayIds}
          onPickSingle={(file) => {
            onFilesSelected([file]);
            setLoadedTrayIds((prev) => new Set(prev).add(file.id));
          }}
          onPickAll={() => {
            onFilesSelected([...compatibleTrayFiles]);
            setLoadedTrayIds(new Set(compatibleTrayFiles.map((f) => f.id)));
          }}
          onClose={() => {
            setTrayPickerOpen(false);
            setLoadedTrayIds(new Set());
          }}
        />
      )}
    </div>
  );
};
