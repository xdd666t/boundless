import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Layers,
  PenTool,
  Stamp,
  Upload,
  X,
} from 'lucide-react';
import { ToggleSwitch } from '../../../shared/ui';
import { cn } from '../../../shared/utils';
import {
  compactStampDataUrlForVault,
  deleteSavedStamp,
  loadSavedStamps,
  MAX_SAVED_STAMPS,
  upsertSavedStamp,
} from '../services/savedStampsStorage';
import {
  buildRangeTrackStyle,
  computeStraddlePreviewSlice,
  validateImageUploadFile,
  validateScopeRangeText,
} from '../services/stampGeometry';
import type { SavedStampItem, StampConfig, StampScopeMode } from '../types';
import { SignaturePadCanvas } from './SignaturePadCanvas';

export interface StampTabPanelProps {
  config: StampConfig;
  totalPages: number;
  currentPageNum: number;
  processedStampUrl: string | null;
  onChange: (next: StampConfig) => void;
  onJumpPage: (pageNum: number) => void;
  onToast?: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

const SavedStampsShelf: React.FC<{
  processedStampUrl: string | null;
  sourceKind: 'draw' | 'upload';
  onApplySaved: (dataUrl: string) => void;
  onToast?: StampTabPanelProps['onToast'];
}> = ({ processedStampUrl, sourceKind, onApplySaved, onToast }) => {
  const [stamps, setStamps] = useState<SavedStampItem[]>(() => loadSavedStamps());
  const [saving, setSaving] = useState(false);

  const handleSaveCurrent = async () => {
    if (!processedStampUrl || saving) return;
    setSaving(true);
    try {
      const compact = await compactStampDataUrlForVault(processedStampUrl);
      const next = upsertSavedStamp({
        label: sourceKind === 'draw' ? '常用手写签名' : '常用印章',
        dataUrl: compact,
      });
      setStamps(next);
      onToast?.('已存入本地常用签章夹（最多保存 4 枚）', 'success');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : '保存常用签章失败', 'warning');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-1.5 rounded-xl border border-line/80 bg-sidebar/35 px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-3xs font-semibold text-ink-muted">
          常用签章夹（{stamps.length}/{MAX_SAVED_STAMPS}）
        </span>
        <button
          type="button"
          disabled={!processedStampUrl || saving}
          onClick={() => void handleSaveCurrent()}
          className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-3xs font-medium text-accent-ink transition hover:border-accent/50 disabled:opacity-40"
        >
          <BookmarkPlus className="h-3 w-3" />
          存为常用
        </button>
      </div>
      {stamps.length > 0 ? (
        <div className="flex items-center gap-1.5">
          {stamps.map((item) => (
            <div key={item.id} className="group relative flex h-10 w-14 shrink-0 items-center justify-center rounded-lg border border-line bg-white p-1">
              <button
                type="button"
                onClick={() => onApplySaved(item.dataUrl)}
                className="flex h-full w-full items-center justify-center"
                title={`点击使用「${item.label}」`}
              >
                <img src={item.dataUrl} alt={item.label} className="max-h-full max-w-full object-contain" />
              </button>
              <button
                type="button"
                onClick={() => setStamps(deleteSavedStamp(item.id))}
                aria-label={`删除常用签章 ${item.label}`}
                className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-slate-900/80 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-3xs text-ink-subtle">手写或上传透明红章后可一键收藏，下次 1 秒复用</p>
      )}
    </div>
  );
};

const StraddleConfigSection: React.FC<{
  config: StampConfig;
  totalPages: number;
  currentPageNum: number;
  processedStampUrl: string | null;
  onPatch: (partial: Partial<StampConfig>) => void;
  onJumpPage: (pageNum: number) => void;
}> = ({ config, totalPages, currentPageNum, processedStampUrl, onPatch, onJumpPage }) => {
  const [startDraft, setStartDraft] = useState(String(config.straddleStartPage));
  const [endDraft, setEndDraft] = useState(String(config.straddleEndPage));

  useEffect(() => {
    setStartDraft((prev) => (prev === '' ? prev : String(config.straddleStartPage)));
  }, [config.straddleStartPage]);

  useEffect(() => {
    setEndDraft((prev) => (prev === '' ? prev : String(config.straddleEndPage)));
  }, [config.straddleEndPage]);

  if (totalPages < 2) {
    return (
      <div role="alert" className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-2xs font-medium text-amber-800 dark:text-amber-200">
        <AlertCircle className="h-4 w-4 shrink-0" />
        <span>跨页骑缝章至少需要 2 页 PDF，当前文档仅 1 页，请切换「指定页定位盖章」。</span>
      </div>
    );
  }

  const sliceInfo = computeStraddlePreviewSlice(currentPageNum, config.straddleStartPage, config.straddleEndPage, totalPages);

  const commitStart = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    const start = Number.isFinite(parsed) ? Math.max(1, Math.min(totalPages - 1, parsed)) : 1;
    const end = Math.max(start + 1, Math.min(totalPages, config.straddleEndPage));
    setStartDraft(String(start));
    setEndDraft(String(end));
    onPatch({ straddleStartPage: start, straddleEndPage: end });
  };

  const commitEnd = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    const end = Number.isFinite(parsed) ? Math.max(2, Math.min(totalPages, parsed)) : totalPages;
    const start = Math.min(config.straddleStartPage, end - 1);
    setStartDraft(String(start));
    setEndDraft(String(end));
    onPatch({ straddleStartPage: start, straddleEndPage: end });
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-line bg-sidebar/40 p-3">
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label htmlFor="straddle-start" className="mb-1 block text-3xs font-semibold text-ink">骑缝起始页</label>
          <input
            id="straddle-start"
            type="text"
            inputMode="numeric"
            value={startDraft}
            onChange={(e) => {
              const digits = e.target.value.replace(/[^\d]/g, '');
              setStartDraft(digits);
              if (digits !== '') {
                const v = Math.max(1, Math.min(totalPages - 1, Number.parseInt(digits, 10)));
                onPatch({ straddleStartPage: v, straddleEndPage: Math.max(v + 1, Math.min(totalPages, config.straddleEndPage)) });
              }
            }}
            onBlur={() => commitStart(startDraft)}
            className="om-input font-mono text-xs"
          />
        </div>
        <div>
          <label htmlFor="straddle-end" className="mb-1 block text-3xs font-semibold text-ink">骑缝结束页</label>
          <input
            id="straddle-end"
            type="text"
            inputMode="numeric"
            value={endDraft}
            onChange={(e) => {
              const digits = e.target.value.replace(/[^\d]/g, '');
              setEndDraft(digits);
              if (digits !== '') {
                const v = Math.max(2, Math.min(totalPages, Number.parseInt(digits, 10)));
                onPatch({ straddleStartPage: Math.min(config.straddleStartPage, v - 1), straddleEndPage: v });
              }
            }}
            onBlur={() => commitEnd(endDraft)}
            className="om-input font-mono text-xs"
          />
        </div>
      </div>

      <div>
        <div className="mb-1 flex justify-between text-3xs text-ink-muted">
          <span>距顶部纵向位置</span>
          <span className="font-mono text-ink tabular-nums">{Math.round(config.straddleTopRatio * 100)}%</span>
        </div>
        <input
          type="range"
          aria-label="骑缝章纵向位置"
          min={15}
          max={85}
          value={Math.round(config.straddleTopRatio * 100)}
          onChange={(e) => onPatch({ straddleTopRatio: Number(e.target.value) / 100 })}
          className="om-range w-full"
          style={buildRangeTrackStyle(Math.round(config.straddleTopRatio * 100), 15, 85)}
        />
      </div>

      {processedStampUrl && (
        <div className="space-y-1">
          <div className="text-3xs font-medium text-ink-subtle">
            骑缝合拢切片示意（共 {sliceInfo.sliceCount} 份，点击切片瓣直接跳页预览）
          </div>
          <div className="relative mx-auto inline-block overflow-hidden rounded-lg border border-line bg-white p-1">
            <img src={processedStampUrl} alt="骑缝切片示意" className="h-14 w-auto" />
            <div className="absolute inset-1 flex">
              {Array.from({ length: sliceInfo.sliceCount }, (_, i) => {
                const pageTarget = sliceInfo.clampedStart + i;
                const isCurrent = pageTarget === currentPageNum;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => onJumpPage(pageTarget)}
                    title={`点击预览第 ${pageTarget} 页切片`}
                    aria-label={`跳至第 ${pageTarget} 页切片`}
                    className={cn(
                      'flex flex-1 items-end justify-center border-r border-dashed border-rose-500/75 pb-0.5 font-mono text-[9px] font-bold transition last:border-r-0',
                      isCurrent ? 'bg-accent/25 text-accent-ink ring-1 ring-inset ring-accent' : 'hover:bg-accent/10 text-rose-700'
                    )}
                  >
                    P{pageTarget}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const StampTabPanel: React.FC<StampTabPanelProps> = ({
  config,
  totalPages,
  currentPageNum,
  processedStampUrl,
  onChange,
  onJumpPage,
  onToast,
}) => {
  const patch = (partial: Partial<StampConfig>) => onChange({ ...config, ...partial });
  const rangeError = validateScopeRangeText(totalPages, config.scope, config.rangeText);

  const handleUploadStamp = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateImageUploadFile(file);
    if (err) { onToast?.(err, 'warning'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') patch({ sourceKind: 'upload', uploadedDataUrl: reader.result });
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-2 gap-1.5">
        {([
          { id: 'draw', label: '手写签名画板', icon: PenTool },
          { id: 'upload', label: '上传印章图片', icon: Upload },
        ] as const).map((item) => {
          const Icon = item.icon;
          const active = config.sourceKind === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => patch({ sourceKind: item.id })}
              className={cn(
                'flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 font-semibold transition',
                active ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-muted'
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {item.label}
            </button>
          );
        })}
      </div>

      <SignaturePadCanvas
        className={config.sourceKind === 'draw' ? '' : 'hidden'}
        onChangeDataUrl={(url) => patch({ drawnDataUrl: url })}
      />

      {config.sourceKind === 'upload' && (
        <div className="space-y-2">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong bg-sidebar/50 px-3 py-3 text-ink-muted transition hover:border-accent">
            <Upload className="h-4 w-4 text-accent-ink" />
            <span>{config.uploadedDataUrl ? '已载入印章图片（点击更换）' : '上传红章 / 签名照片（支持白底自动抠透明）'}</span>
            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleUploadStamp} />
          </label>
          <ToggleSwitch
            checked={config.removeWhiteBg}
            onChange={(removeWhiteBg) => patch({ removeWhiteBg })}
            label="一键白底抠透明"
            description="自动去除印章照片白底，红章秒变高清透明背景"
          />
          {config.removeWhiteBg && (
            <div className="px-0.5">
              <div className="mb-1 flex justify-between text-3xs text-ink-muted">
                <span>去底容差（越高越温和）</span>
                <span className="font-mono text-ink tabular-nums">{config.whiteThreshold}</span>
              </div>
              <input
                type="range"
                aria-label="白底去底容差"
                min={160}
                max={248}
                value={config.whiteThreshold}
                onChange={(e) => patch({ whiteThreshold: Number(e.target.value) })}
                className="om-range w-full"
                style={buildRangeTrackStyle(config.whiteThreshold, 160, 248)}
              />
            </div>
          )}
        </div>
      )}

      <SavedStampsShelf
        processedStampUrl={processedStampUrl}
        sourceKind={config.sourceKind}
        onApplySaved={(dataUrl) => patch({ sourceKind: 'upload', uploadedDataUrl: dataUrl, removeWhiteBg: false })}
        onToast={onToast}
      />

      <div className="grid grid-cols-2 gap-1.5">
        {([
          { id: 'single', label: '指定页定位盖章', icon: Stamp },
          { id: 'straddle', label: '跨页骑缝章', icon: Layers },
        ] as const).map((m) => {
          const Icon = m.icon;
          const active = config.placementMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => patch({ placementMode: m.id })}
              className={cn(
                'flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 font-semibold transition',
                active ? 'border-accent bg-accent text-accent-contrast' : 'border-line bg-surface text-ink-muted'
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {m.label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="mb-1 flex justify-between text-3xs text-ink-muted">
            <span>印章 / 签名宽度</span>
            <span className="font-mono text-ink tabular-nums">{config.widthPt} pt</span>
          </div>
          <input
            type="range"
            aria-label="印章宽度"
            min={50}
            max={220}
            value={config.widthPt}
            onChange={(e) => patch({ widthPt: Number(e.target.value) })}
            className="om-range w-full"
            style={buildRangeTrackStyle(config.widthPt, 50, 220)}
          />
        </div>
        <div>
          <div className="mb-1 flex justify-between text-3xs text-ink-muted">
            <span>印章透明度</span>
            <span className="font-mono text-ink tabular-nums">{Math.round(config.opacity * 100)}%</span>
          </div>
          <input
            type="range"
            aria-label="印章透明度"
            min={35}
            max={100}
            value={Math.round(config.opacity * 100)}
            onChange={(e) => patch({ opacity: Number(e.target.value) / 100 })}
            className="om-range w-full"
            style={buildRangeTrackStyle(Math.round(config.opacity * 100), 35, 100)}
          />
        </div>
      </div>

      {config.placementMode === 'single' ? (
        <div className="space-y-1.5">
          <span className="block font-semibold text-ink">盖章页码范围</span>
          <div className="grid grid-cols-4 gap-1">
            {([
              { id: 'current', label: '仅当前页' },
              { id: 'last', label: '仅末页' },
              { id: 'all', label: '全部页面' },
              { id: 'custom', label: '指定页码' },
            ] as Array<{ id: StampScopeMode; label: string }>).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => patch({ scope: s.id })}
                className={cn(
                  'whitespace-nowrap rounded-lg border px-1.5 py-1 text-3xs font-medium',
                  config.scope === s.id ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-muted'
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
          {(config.scope === 'custom' || config.scope === 'range') && (
            <>
              <input
                type="text"
                value={config.rangeText}
                onChange={(e) => patch({ rangeText: e.target.value })}
                placeholder={`例如：1, ${Math.min(3, Math.max(1, totalPages))}`}
                aria-label="盖章自定义页码区间"
                className={cn('om-input font-mono text-xs', rangeError && 'border-danger focus:border-danger')}
              />
              {rangeError && (
                <p role="alert" className="inline-flex items-center gap-1 text-3xs font-medium text-danger">
                  <AlertCircle className="h-3 w-3 shrink-0" />
                  {rangeError}
                </p>
              )}
            </>
          )}
        </div>
      ) : (
        <StraddleConfigSection
          config={config}
          totalPages={totalPages}
          currentPageNum={currentPageNum}
          processedStampUrl={processedStampUrl}
          onPatch={patch}
          onJumpPage={onJumpPage}
        />
      )}
    </div>
  );
};
