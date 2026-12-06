import React, { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CalendarPlus,
  Inbox,
  RotateCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  createOfficeFileFromBytes,
  createOfficeFileFromNativeFile,
  type OfficeFileItem,
} from '../../../business';
import { usePlatform } from '../../../shared/platform';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { ToggleSwitch } from '../../../shared/ui';
import { cn } from '../../../shared/utils';
import { ACCEPTED_IMAGE_EXTS, isAcceptedImageFileName } from '../hooks/useImageToPdfHelpers';
import type { IdCardOptions, IdCardWatermarkConfig, StagedImageItem } from '../types';
import { IdCardCanvasPreview } from './IdCardCanvasPreview';

const WATERMARK_PRESETS: ReadonlyArray<{ label: string; text: string }> = [
  { label: '宽带/通信', text: '仅供办理宽带通信业务使用，他用无效' },
  { label: '入职备案', text: '仅供办理入职备案使用，他用无效' },
  { label: '租房签约', text: '仅供办理租房签约使用，他用无效' },
  { label: '银行开户', text: '仅供办理银行开户业务使用，他用无效' },
  { label: '政务社保', text: '仅供办理政务社保业务使用，他用无效' },
];

function formatTodayDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function appendOrReplaceTodayDate(text: string): string {
  const today = formatTodayDate();
  const stripped = text.replace(/\s*[·|-]?\s*\d{4}-\d{2}-\d{2}\s*$/, '').trim();
  return stripped ? `${stripped} · ${today}` : today;
}

function rangeTrackStyle(value: number, min: number, max: number): React.CSSProperties {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  return {
    background: `linear-gradient(to right, rgb(var(--color-accent)) ${pct}%, rgb(var(--color-surface-muted)) ${pct}%)`,
  };
}

function isNativeFileDrag(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files');
}

export interface IdCardModePanelProps {
  front: StagedImageItem | null;
  back: StagedImageItem | null;
  trayImages: readonly OfficeFileItem[];
  watermark: IdCardWatermarkConfig;
  idCardOptions: IdCardOptions;
  onSetSide: (side: 'front' | 'back', file: OfficeFileItem | null) => void;
  onSwapSides: () => void;
  onRotateSide: (side: 'front' | 'back') => void;
  onChangeWatermark: (patch: Partial<IdCardWatermarkConfig>) => void;
  onChangeOptions: (patch: Partial<IdCardOptions>) => void;
  onRejectFile: (fileName: string) => void;
}

const IdSlotBox: React.FC<{
  label: string;
  item: StagedImageItem | null;
  trayImages: readonly OfficeFileItem[];
  onPick: (file: OfficeFileItem) => void;
  onRotate: () => void;
  onClear: () => void;
  onRejectFile: (fileName: string) => void;
}> = ({ label, item, trayImages, onPick, onRotate, onClear, onRejectFile }) => {
  const bridge = usePlatform();
  const [isDragOver, setIsDragOver] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const trayBtnRef = useRef<HTMLButtonElement | null>(null);
  const isQuarterTurn = item?.rotation === 90 || item?.rotation === 270;

  const handleBrowse = async () => {
    const picked = await bridge.openFileDialog({
      title: `选择${label}`,
      multiple: false,
      binary: true,
      filters: [{ name: '图片文件', extensions: [...ACCEPTED_IMAGE_EXTS] }],
    });
    const first = picked[0];
    if (!first) return;
    if (!isAcceptedImageFileName(first.fileName) || !first.bytes) {
      onRejectFile(first.fileName);
      return;
    }
    onPick(createOfficeFileFromBytes({ name: first.fileName, bytes: first.bytes, sourceToolId: 'local' }));
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNativeFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    if (!isAcceptedImageFileName(file.name)) {
      onRejectFile(file.name);
      return;
    }
    onPick(await createOfficeFileFromNativeFile(file, 'local'));
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-1">
        <span className="text-xs font-semibold text-ink">{label}</span>
        <div className="flex items-center gap-0.5">
          {trayImages.length > 0 && (
            <>
              <button
                ref={trayBtnRef}
                type="button"
                onClick={() => setTrayOpen((v) => !v)}
                className="om-icon-btn h-6 w-6 text-accent-ink"
                title={`从暂存箱填充${label}`}
                aria-label={`从暂存箱填充${label}`}
                aria-expanded={trayOpen}
              >
                <Inbox className="h-3.5 w-3.5" />
              </button>
              <MoteAnchoredSurface
                open={trayOpen}
                anchor={trayBtnRef.current}
                ignoreOutsideRefs={[trayBtnRef]}
                onClose={() => setTrayOpen(false)}
                side="bottom"
                align="end"
                role="menu"
                ariaLabel={`选择暂存箱图片作为${label}`}
                className="om-animate-menu w-[210px] rounded-xl border border-line bg-surface p-1.5 shadow-popover"
              >
                {trayImages.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setTrayOpen(false);
                      onPick(f);
                    }}
                    className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs text-ink hover:bg-surface-hover"
                  >
                    <span className="rounded bg-accent-soft px-1 py-0.5 font-mono text-3xs uppercase text-accent-ink">
                      {f.extension}
                    </span>
                    <span className="truncate">{f.name}</span>
                  </button>
                ))}
              </MoteAnchoredSurface>
            </>
          )}
          {item && (
            <>
              <button
                type="button"
                onClick={onRotate}
                className="om-icon-btn h-6 w-6"
                title="旋转 90°"
                aria-label={`旋转${label}`}
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onClear}
                className="om-icon-btn h-6 w-6 hover:text-danger"
                title="移除"
                aria-label={`移除${label}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      <div
        role="button"
        tabIndex={0}
        aria-label={`上传或替换${label}`}
        onClick={() => void handleBrowse()}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            void handleBrowse();
          }
        }}
        onDragEnter={(e) => {
          if (!isNativeFileDrag(e)) return;
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragOver={(e) => {
          if (!isNativeFileDrag(e)) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragOver(false);
        }}
        onDrop={(e) => void handleDrop(e)}
        className={cn(
          'flex aspect-[1.58/1] w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed p-2 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent',
          isDragOver
            ? 'border-accent bg-accent-soft/50'
            : 'border-line bg-sidebar/55 hover:border-accent/60'
        )}
      >
        {item ? (
          <img
            src={item.previewUrl}
            alt={label}
            style={{
              transform: `rotate(${item.rotation}deg)`,
              maxWidth: isQuarterTurn ? '62%' : '100%',
              maxHeight: '100%',
            }}
            className="rounded object-contain transition-transform"
          />
        ) : (
          <div className="flex flex-col items-center gap-1.5 text-center text-ink-muted">
            <UploadCloud className="h-6 w-6 text-accent-ink" />
            <span className="text-xs font-medium">
              {isDragOver ? `松开载入${label}` : `拖入或点击上传${label}`}
            </span>
            <span className="text-3xs text-ink-subtle">支持 Ctrl+V 粘贴截图</span>
          </div>
        )}
      </div>
    </div>
  );
};

const IdWatermarkSection: React.FC<{
  watermark: IdCardWatermarkConfig;
  onChangeWatermark: (patch: Partial<IdCardWatermarkConfig>) => void;
}> = ({ watermark, onChangeWatermark }) => {
  const opacityPct = Math.round(watermark.opacity * 100);
  return (
    <section className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-soft">
      <div className="flex items-start gap-2">
        <ShieldAlert className="mt-2 h-4 w-4 shrink-0 text-accent-ink" />
        <ToggleSwitch
          checked={watermark.enabled}
          onChange={(next) => onChangeWatermark({ enabled: next })}
          label="叠加防盗用斜铺水印"
          description="自动排版防重叠，防止复印件被挪作他用"
          className="w-full border-transparent bg-transparent px-1 py-0.5 hover:border-transparent"
        />
      </div>

      {watermark.enabled && (
        <div className="space-y-2.5 border-t border-line/70 pt-3">
          <label className="block space-y-1">
            <span className="text-2xs font-semibold text-ink-muted">防盗水印文案</span>
            <input
              type="text"
              value={watermark.text}
              onChange={(e) => onChangeWatermark({ text: e.target.value })}
              placeholder="仅供办理 XX 业务使用，他用无效"
              className="om-input py-1.5 text-xs"
            />
          </label>

          {!watermark.text.trim() && (
            <p className="text-2xs text-amber-700 dark:text-amber-300">
              文案为空，导出时将不绘制水印
            </p>
          )}

          <div className="flex flex-wrap items-center gap-1">
            {WATERMARK_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onChangeWatermark({ text: preset.text })}
                className="rounded-md border border-line bg-sidebar/60 px-2 py-0.5 text-3xs font-medium text-ink-muted transition-colors hover:border-accent/50 hover:text-ink"
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => onChangeWatermark({ text: appendOrReplaceTodayDate(watermark.text) })}
              className="inline-flex items-center gap-1 rounded-md border border-accent/35 bg-accent-soft/60 px-2 py-0.5 text-3xs font-medium text-accent-ink transition-colors hover:bg-accent-soft"
            >
              <CalendarPlus className="h-3 w-3" />
              + 今日日期
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <label className="space-y-1">
              <div className="flex justify-between text-2xs text-ink-muted">
                <span>透明度</span>
                <span className="font-mono tabular-nums">{opacityPct}%</span>
              </div>
              <input
                type="range"
                min={8}
                max={50}
                value={opacityPct}
                onChange={(e) => onChangeWatermark({ opacity: Number(e.target.value) / 100 })}
                className="om-range w-full"
                style={rangeTrackStyle(opacityPct, 8, 50)}
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between text-2xs text-ink-muted">
                <span>倾角</span>
                <span className="font-mono tabular-nums">{watermark.angleDeg}°</span>
              </div>
              <input
                type="range"
                min={-60}
                max={60}
                value={watermark.angleDeg}
                onChange={(e) => onChangeWatermark({ angleDeg: Number(e.target.value) })}
                className="om-range w-full"
                style={rangeTrackStyle(watermark.angleDeg, -60, 60)}
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between text-2xs text-ink-muted">
                <span>字号</span>
                <span className="font-mono tabular-nums">{watermark.fontSize}px</span>
              </div>
              <input
                type="range"
                min={14}
                max={36}
                value={watermark.fontSize}
                onChange={(e) => onChangeWatermark({ fontSize: Number(e.target.value) })}
                className="om-range w-full"
                style={rangeTrackStyle(watermark.fontSize, 14, 36)}
              />
            </label>
          </div>
        </div>
      )}
    </section>
  );
};

export const IdCardModePanel: React.FC<IdCardModePanelProps> = ({
  front,
  back,
  trayImages,
  watermark,
  idCardOptions,
  onSetSide,
  onSwapSides,
  onRotateSide,
  onChangeWatermark,
  onChangeOptions,
  onRejectFile,
}) => (
  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
    <div className="space-y-4 lg:col-span-7">
      <section className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-ink">证件正反面照片</span>
          <button
            type="button"
            disabled={!front && !back}
            onClick={onSwapSides}
            className="om-btn-secondary px-2 py-1 text-2xs"
            title="互换证件正反面位置"
          >
            <ArrowLeftRight className="h-3 w-3 text-accent-ink" />
            互换正反面
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <IdSlotBox
            label="证件正面"
            item={front}
            trayImages={trayImages}
            onPick={(file) => onSetSide('front', file)}
            onRotate={() => onRotateSide('front')}
            onClear={() => onSetSide('front', null)}
            onRejectFile={onRejectFile}
          />
          <IdSlotBox
            label="证件反面"
            item={back}
            trayImages={trayImages}
            onPick={(file) => onSetSide('back', file)}
            onRotate={() => onRotateSide('back')}
            onClear={() => onSetSide('back', null)}
            onRejectFile={onRejectFile}
          />
        </div>

        <div className="grid grid-cols-1 gap-2 border-t border-line/70 pt-3 sm:grid-cols-2">
          <div className="space-y-1">
            <span className="text-2xs font-semibold text-ink-muted">打印尺寸比例</span>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => onChangeOptions({ sizeMode: 'standard-1to1' })}
                className={cn(
                  'rounded-lg border px-2 py-1.5 text-left transition-colors',
                  idCardOptions.sizeMode === 'standard-1to1'
                    ? 'border-accent bg-accent-soft text-accent-ink'
                    : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
                )}
              >
                <div className="text-2xs font-semibold">1:1 国标原尺寸</div>
                <div className="text-3xs opacity-80">85.6×54mm · 银行推荐</div>
              </button>
              <button
                type="button"
                onClick={() => onChangeOptions({ sizeMode: 'enlarged-125' })}
                className={cn(
                  'rounded-lg border px-2 py-1.5 text-left transition-colors',
                  idCardOptions.sizeMode === 'enlarged-125'
                    ? 'border-accent bg-accent-soft text-accent-ink'
                    : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
                )}
              >
                <div className="text-2xs font-semibold">1.25× 放大清晰</div>
                <div className="text-3xs opacity-80">107×67.5mm · 易阅读</div>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-line bg-sidebar/45 px-3 py-1.5">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
            <ToggleSwitch
              checked={idCardOptions.grayscaleCopy}
              onChange={(next) => onChangeOptions({ grayscaleCopy: next })}
              label="黑白复印件质感"
              description="去手机偏黄底色 · 高对比度"
              className="w-full border-transparent bg-transparent px-0 py-0.5 hover:border-transparent"
            />
          </div>
        </div>
      </section>

      <IdWatermarkSection watermark={watermark} onChangeWatermark={onChangeWatermark} />
    </div>

    <div className="lg:col-span-5">
      <IdCardCanvasPreview
        front={front}
        back={back}
        watermark={watermark}
        options={idCardOptions}
      />
    </div>
  </div>
);
