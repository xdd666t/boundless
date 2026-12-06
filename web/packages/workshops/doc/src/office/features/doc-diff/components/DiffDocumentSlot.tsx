import React from 'react';
import { X } from 'lucide-react';
import { FileDropZone, type OfficeFileItem } from '../../../business';

export interface DiffDocumentSlotProps {
  label: string;
  badgeColor: string;
  docName: string;
  text: string;
  pasteMode: boolean;
  multiple?: boolean;
  trayFiles: readonly OfficeFileItem[];
  onFilesSelected: (files: OfficeFileItem[]) => void;
  onTextChange: (next: string) => void;
  onClear: () => void;
  onRejected: (names: string[]) => void;
}

export const DiffDocumentSlot: React.FC<DiffDocumentSlotProps> = ({
  label,
  badgeColor,
  docName,
  text,
  pasteMode,
  multiple = false,
  trayFiles,
  onFilesSelected,
  onTextChange,
  onClear,
  onRejected,
}) => {
  const hasContent = Boolean(docName || text);
  return (
    <div className="space-y-2 rounded-2xl border border-line bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <span className={`shrink-0 rounded-md px-2 py-0.5 text-3xs font-bold ${badgeColor}`}>{label}</span>
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-2xs font-medium text-ink-muted" title={docName || '未载入文件'}>
            {docName || (text ? '已粘贴文本' : '未载入文件')}
          </span>
          {hasContent && (
            <button
              type="button"
              onClick={onClear}
              aria-label={`清除${label}`}
              title={`清除${label}`}
              className="om-icon-btn h-5 w-5 shrink-0 text-ink-subtle hover:text-rose-500"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {pasteMode ? (
        <textarea
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          placeholder={`在此直接粘贴${label}正文...`}
          className="h-32 w-full resize-y rounded-xl border border-line bg-sidebar/40 p-2.5 text-xs leading-relaxed text-ink focus:border-accent focus:outline-none"
        />
      ) : (
        <FileDropZone
          compact
          hideExtBadges
          acceptedExtensions={['docx', 'pdf', 'md', 'markdown', 'txt']}
          multiple={multiple}
          trayFiles={trayFiles}
          onFilesSelected={onFilesSelected}
          onRejectedFiles={onRejected}
          title={
            docName
              ? `已载入：${docName}（点击更换）`
              : multiple
                ? `拖入${label}（一次拖入 2 份自动填满 A + B）`
                : `拖入${label}（DOCX / PDF / MD / TXT）`
          }
          subtitle="支持跨格式无损抽词对比"
        />
      )}
    </div>
  );
};
