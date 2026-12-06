import React from 'react';
import { FileCode2, FileText, Images, Presentation } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { ConvertTarget } from '../types';

const TARGETS: Array<{
  id: ConvertTarget;
  title: string;
  compactLabel: string;
  subtitle: string;
  badge: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'word', title: 'PDF → Word (.docx)', compactLabel: '转 Word', subtitle: '可编辑排版 / 高保真嵌入', badge: 'DOCX', icon: FileText },
  { id: 'ppt', title: 'PDF → PPT (.pptx)', compactLabel: '转 PPT', subtitle: '16:9/自适应 + 演讲者备注', badge: 'PPTX', icon: Presentation },
  { id: 'text', title: 'PDF → Markdown / TXT', compactLabel: '转 MD/TXT', subtitle: '结构化标题提取与按页复制', badge: 'MD/TXT', icon: FileCode2 },
  { id: 'images', title: '无损提取内嵌原图', compactLabel: '提取原图', subtitle: '自动提取文档内全部图片并去重打包', badge: '原图', icon: Images },
];

export interface ConvertTargetCardsProps {
  selected: ConvertTarget;
  compact?: boolean;
  disabled?: boolean;
  onSelect: (target: ConvertTarget) => void;
}

export const ConvertTargetCards: React.FC<ConvertTargetCardsProps> = ({
  selected,
  compact = false,
  disabled = false,
  onSelect,
}) => {
  if (compact) {
    return (
      <div
        role="tablist"
        aria-label="PDF 转换目标模式"
        className="grid grid-cols-4 gap-1 rounded-xl border border-line bg-sidebar/55 p-1"
      >
        {TARGETS.map((item) => {
          const Icon = item.icon;
          const active = selected === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={disabled}
              onClick={() => onSelect(item.id)}
              className={cn(
                'flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
                active
                  ? 'bg-accent text-accent-contrast shadow-sm'
                  : 'text-ink-muted hover:bg-surface/80 hover:text-ink'
              )}
            >
              <Icon className={cn('h-3.5 w-3.5 shrink-0', !active && 'text-accent-ink')} />
              <span>{item.compactLabel}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
      {TARGETS.map((item) => {
        const Icon = item.icon;
        const active = selected === item.id;
        return (
          <button
            key={item.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(item.id)}
            className={cn(
              'flex flex-col justify-between gap-2 rounded-2xl border p-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-55',
              active
                ? 'border-accent-ink/55 bg-accent-soft/60 shadow-sm'
                : 'border-line bg-surface hover:border-accent-ink/40'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-xl',
                  active ? 'bg-accent text-accent-contrast' : 'bg-sidebar text-accent-ink'
                )}
              >
                <Icon className="h-4 w-4" />
              </div>
              <span className="rounded-md bg-sidebar px-1.5 py-0.5 font-mono text-3xs font-semibold text-ink-subtle">
                {item.badge}
              </span>
            </div>
            <div>
              <div className="text-xs font-bold text-ink">{item.title}</div>
              <div className={cn('mt-0.5 text-3xs', active ? 'text-ink-muted' : 'text-ink-subtle')}>{item.subtitle}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
};
