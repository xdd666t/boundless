import React from 'react';
import { AlertCircle, Sparkles } from 'lucide-react';
import { ToggleSwitch } from '../../../shared/ui';
import { cn } from '../../../shared/utils';
import type {
  ConvertTarget,
  PptAspectMode,
  PptScalePreset,
  WordConvertMode,
} from '../types';

export interface ConvertOptionsPanelProps {
  target: ConvertTarget;
  wordMode: WordConvertMode;
  pptAspect: PptAspectMode;
  pptScale: PptScalePreset;
  includeSpeakerNotes: boolean;
  totalPages: number | null;
  pageRangeText: string;
  rangeError: string | null;
  running: boolean;
  probing: boolean;
  onChangeWordMode: (mode: WordConvertMode) => void;
  onChangePptAspect: (aspect: PptAspectMode) => void;
  onChangePptScale: (scale: PptScalePreset) => void;
  onChangeSpeakerNotes: (enabled: boolean) => void;
  onChangePageRange: (value: string) => void;
  onConvert: () => void;
}

export const ConvertOptionsPanel: React.FC<ConvertOptionsPanelProps> = ({
  target,
  wordMode,
  pptAspect,
  pptScale,
  includeSpeakerNotes,
  totalPages,
  pageRangeText,
  rangeError,
  running,
  probing,
  onChangeWordMode,
  onChangePptAspect,
  onChangePptScale,
  onChangeSpeakerNotes,
  onChangePageRange,
  onConvert,
}) => (
  <div className="space-y-2.5">
    {target === 'word' && (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {([
          {
            id: 'editable',
            title: '智能可编辑排版模式',
            tag: '文字报告/合同改字',
            desc: '智能识别原文档标题与段落排版，可在 Word 中自由二次编辑文字',
          },
          {
            id: 'visual',
            title: '高保真原版式嵌入模式',
            tag: '复杂表格/扫描件零走样',
            desc: '每页高清无损嵌入 Word 页面，100% 保持复杂表格、印章与扫描件版面',
          },
        ] as const).map((opt) => (
          <button
            key={opt.id}
            type="button"
            disabled={running}
            onClick={() => onChangeWordMode(opt.id)}
            className={cn(
              'rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-55',
              wordMode === opt.id
                ? 'border-accent-ink/55 bg-accent-soft/60'
                : 'border-line bg-surface hover:border-accent-ink/40'
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-xs font-bold text-ink">{opt.title}</span>
              <span className="rounded bg-sidebar px-1.5 py-0.5 text-3xs font-medium text-accent-ink">
                {opt.tag}
              </span>
            </div>
            <div className={cn('mt-1 text-3xs', wordMode === opt.id ? 'text-ink-muted' : 'text-ink-subtle')}>{opt.desc}</div>
          </button>
        ))}
      </div>
    )}

    {target === 'ppt' && (
      <div className="space-y-2.5 rounded-xl border border-line bg-surface px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-ink">幻灯片比例：</span>
            {([
              { id: '16x9', label: '宽屏 16:9' },
              { id: 'auto', label: '自适应 PDF 比例' },
            ] as const).map((a) => (
              <button
                key={a.id}
                type="button"
                disabled={running}
                onClick={() => onChangePptAspect(a.id)}
                className={cn(
                  'whitespace-nowrap rounded-lg border px-2.5 py-1 text-2xs font-medium disabled:cursor-not-allowed disabled:opacity-55',
                  pptAspect === a.id
                    ? 'border-accent bg-accent text-accent-contrast'
                    : 'border-line bg-sidebar/50 text-ink-muted'
                )}
              >
                {a.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-ink">画面清晰度：</span>
            {([1.5, 2] as const).map((sc) => (
              <button
                key={sc}
                type="button"
                disabled={running}
                onClick={() => onChangePptScale(sc)}
                className={cn(
                  'rounded-lg border px-2.5 py-1 font-mono text-2xs font-medium disabled:cursor-not-allowed disabled:opacity-55',
                  pptScale === sc
                    ? 'border-accent bg-accent text-accent-contrast'
                    : 'border-line bg-sidebar/50 text-ink-muted'
                )}
              >
                {sc}x
              </button>
            ))}
          </div>
        </div>
        <ToggleSwitch
          checked={includeSpeakerNotes}
          disabled={running}
          onChange={onChangeSpeakerNotes}
          label="自动写入演讲者备注"
          description="将每页 PDF 文字同步写入幻灯片演讲者备注区，方便演示汇报或检索讲稿"
        />
      </div>
    )}

    <div className="flex flex-wrap items-start justify-between gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-2.5">
      <div className="min-w-[220px] flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="pdf-convert-page-range" className="shrink-0 text-xs font-semibold text-ink">
            页码范围
          </label>
          <input
            id="pdf-convert-page-range"
            type="text"
            disabled={running || probing}
            value={pageRangeText}
            onChange={(e) => onChangePageRange(e.target.value)}
            placeholder={totalPages ? `留空转换全部 ${totalPages} 页，如 1-3, 5` : '留空转换全部，如 1-3, 5'}
            className={cn(
              'om-input max-w-xs py-1 font-mono text-xs',
              rangeError && 'border-danger focus:border-danger'
            )}
          />
          {totalPages !== null && (
            <span className="font-mono text-3xs text-ink-subtle tabular-nums">共 {totalPages} 页</span>
          )}
        </div>
        {rangeError && (
          <p role="alert" className="inline-flex items-center gap-1 text-3xs font-medium text-danger">
            <AlertCircle className="h-3 w-3 shrink-0" />
            {rangeError}
          </p>
        )}
      </div>

      <button
        type="button"
        disabled={running || probing || Boolean(rangeError)}
        onClick={onConvert}
        className="om-btn-primary shrink-0 px-5 py-2 text-xs"
      >
        <Sparkles className="h-3.5 w-3.5" />
        {running
          ? '正在转换中...'
          : target === 'images'
            ? '扫描并无损提取内嵌原图'
            : '立即开始转换'}
      </button>
    </div>
  </div>
);
