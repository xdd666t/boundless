import React from 'react';
import { Cpu, Download, FolderSearch, Loader2, Sparkles } from 'lucide-react';
import type { EngineInstallProgress } from '../types';

export interface UpscaleEngineSetupCardProps {
  compact?: boolean;
  installProgress: EngineInstallProgress | null;
  onInstallEngine: () => void;
  onBindLocalBinary: () => void;
  onOpenEngineHub: () => void;
}

export const UpscaleEngineSetupCard: React.FC<UpscaleEngineSetupCardProps> = ({
  compact = false,
  installProgress,
  onInstallEngine,
  onBindLocalBinary,
  onOpenEngineHub,
}) => {
  const installing = Boolean(installProgress);

  if (compact) {
    return (
      <div
        data-testid="upscale-engine-setup-banner"
        className="mx-3 mt-2.5 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-accent/35 bg-accent-soft/45 px-3 py-2 text-xs"
      >
        <div className="flex min-w-[220px] flex-1 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-contrast shadow-soft">
            {installing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cpu className="h-3.5 w-3.5" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-ink">
              <span className="truncate">
                {installing ? installProgress?.stage : 'Upscayl Vulkan GPU 引擎尚未安装'}
              </span>
              {installing && (
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-accent-ink">
                  {installProgress?.progress}%
                </span>
              )}
            </div>
            {installing ? (
              <div className="mt-1 h-1.5 w-full max-w-[260px] overflow-hidden rounded-full bg-surface-muted">
                <div
                  style={{ width: `${Math.max(4, installProgress?.progress ?? 0)}%` }}
                  className="h-full rounded-full bg-accent transition-all duration-200"
                />
              </div>
            ) : (
              <div className="mt-0.5 line-clamp-1 text-[10.5px] text-ink-muted">
                本地显卡离线 2×–16× 无损超分 · 零上传隐私泄露
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={installing}
            onClick={onInstallEngine}
            data-testid="upscale-install-btn"
            className="upm-btn-primary h-7 whitespace-nowrap px-2.5 py-0 text-[11px]"
          >
            {installing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
            {installing ? '拉取中...' : '一键安装 (~55 MB)'}
          </button>
          <button
            type="button"
            disabled={installing}
            onClick={onBindLocalBinary}
            className="upm-btn-secondary h-7 whitespace-nowrap px-2 py-0 text-[11px]"
          >
            <FolderSearch className="h-3 w-3" />
            绑定本地
          </button>
          <button
            type="button"
            onClick={onOpenEngineHub}
            className="upm-btn-secondary h-7 whitespace-nowrap px-2 py-0 text-[11px]"
          >
            引擎中心
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="upscale-engine-setup-card"
      className="mx-auto w-full max-w-[520px] rounded-2xl border border-line bg-surface/90 p-5 shadow-soft"
    >
      <div className="flex items-start gap-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-ink">
          <Sparkles className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-ink">启用 Upscayl Vulkan GPU 超分引擎</h3>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            采用开源 <span className="font-mono text-ink">upscayl-ncnn</span> 本地 Vulkan 推理内核，完全离线调用独立显卡/核显实现 2×/3×/4× 及双重超分，画质无损回流至卷帘与 16× 放大镜对比。
          </p>
        </div>
      </div>

      {installing && (
        <div className="mt-4 space-y-1.5 rounded-xl border border-accent/30 bg-accent-soft/35 p-3">
          <div className="flex items-center justify-between text-xs font-medium text-ink">
            <span className="flex items-center gap-1.5 truncate">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent-ink" />
              {installProgress?.stage}
            </span>
            <span className="font-mono tabular-nums text-accent-ink">{installProgress?.progress}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
            <div
              style={{ width: `${Math.max(4, installProgress?.progress ?? 0)}%` }}
              className="h-full rounded-full bg-accent transition-all duration-200"
            />
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={installing}
          onClick={onInstallEngine}
          data-testid="upscale-install-btn"
          className="upm-btn-primary py-2 text-xs"
        >
          {installing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          {installing ? '正在下载并校验引擎...' : '一键下载 Upscayl GPU 引擎 (~55 MB)'}
        </button>
        <button
          type="button"
          disabled={installing}
          onClick={onBindLocalBinary}
          className="upm-btn-secondary py-2 text-xs"
        >
          <FolderSearch className="h-3.5 w-3.5" />
          绑定已有 upscayl-bin
        </button>
        <button type="button" onClick={onOpenEngineHub} className="upm-btn-secondary py-2 text-xs">
          前往引擎中心
        </button>
      </div>
    </div>
  );
};
