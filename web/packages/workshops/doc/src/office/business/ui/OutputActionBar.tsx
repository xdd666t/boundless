import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArrowRight, Check, ChevronDown, Download, FolderOpen, Inbox, Shield } from 'lucide-react';
import { loadZipEngine } from '../../shared/office-engines';
import { usePlatform, type PlatformBridge } from '../../shared/platform';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { CategoryIconGlyph, FileSizeDiffBadge } from '../../shared/ui';
import { cn, formatFileSize } from '../../shared/utils';
import { useWorkflowRuntime } from '../context/WorkflowContext';
import type { OfficeFileItem, ToolDefinition, ToolId, WorkflowPreferences } from '../entities';
import { getRecommendedNextTools } from '../registry/toolRegistry';
import { applyExportNamingRule } from '../utils/outputFileName';

export interface OutputActionBarProps {
  outputs: readonly OfficeFileItem[];
  currentToolId?: ToolId;
  recommendedToolIds?: readonly ToolId[];
  beforeBytes?: number;
  zipFileName?: string;
  passivePreview?: boolean;
  workflowPrefs?: Readonly<WorkflowPreferences>;
  trayFiles?: readonly OfficeFileItem[];
  onSaveToTray?: (files: OfficeFileItem[], silent?: boolean) => void;
  onOpenTray?: () => void;
  onRelayToTool?: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onSaved?: (summary: string) => void;
  className?: string;
}

async function saveOutputsSequentially(
  bridge: PlatformBridge,
  outputs: readonly OfficeFileItem[],
  exportNames: readonly string[]
): Promise<number> {
  let savedCount = 0;
  for (let i = 0; i < outputs.length; i += 1) {
    const item = outputs[i];
    const exportName = exportNames[i] ?? item.name;
    const saved = await bridge.saveFileDialog({
      title: `保存 ${exportName}`,
      defaultFileName: exportName,
      filters: item.extension
        ? [{ name: `${item.extension.toUpperCase()} 文件`, extensions: [item.extension] }]
        : undefined,
      content: item.bytes,
    });
    if (!saved) break;
    savedCount += 1;
  }
  return savedCount;
}

const OutputRelaySplitAction: React.FC<{
  targets: readonly ToolDefinition[];
  outputs: readonly OfficeFileItem[];
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
}> = ({ targets, outputs, onRelayToTool }) => {
  const [relayOpen, setRelayOpen] = useState(false);
  const relayBtnRef = useRef<HTMLButtonElement | null>(null);
  if (targets.length === 0) return null;

  const primary = targets[0];
  const secondary = targets.slice(1);

  if (secondary.length === 0) {
    return (
      <button
        type="button"
        onClick={() => onRelayToTool(primary.id, [...outputs])}
        title={`一键接力送到「${primary.name}」`}
        className="inline-flex items-center gap-1.5 rounded-lg border border-accent-ink/35 bg-accent-soft px-2.5 py-1.5 text-xs font-semibold text-accent-ink transition-[background-color,border-color,color,transform] duration-150 hover:border-accent-ink/55 hover:bg-accent-ink/[0.12] active:scale-[0.98]"
      >
        <ArrowRight className="h-3.5 w-3.5 shrink-0" />
        <span className="whitespace-nowrap">{primary.shortName}</span>
      </button>
    );
  }

  return (
    <>
      <div className="inline-flex items-stretch overflow-hidden rounded-lg border border-accent-ink/35 bg-accent-soft/80">
        <button
          type="button"
          onClick={() => onRelayToTool(primary.id, [...outputs])}
          title={`一键接力送到推荐工坊「${primary.name}」`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-accent-ink transition-[background-color,color,transform] duration-150 hover:bg-accent-ink/[0.12] active:scale-[0.98]"
        >
          <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          <span className="whitespace-nowrap">{primary.shortName}</span>
        </button>
        <span aria-hidden="true" className="w-px bg-accent-ink/25" />
        <button
          ref={relayBtnRef}
          type="button"
          onClick={() => setRelayOpen((prev) => !prev)}
          aria-label="更多接力工坊"
          aria-expanded={relayOpen}
          aria-haspopup="menu"
          title="选择其他兼容工坊"
          className="inline-flex w-[26px] items-center justify-center text-accent-ink transition-[background-color,color,transform] duration-150 hover:bg-accent-ink/[0.12] active:scale-[0.98]"
        >
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-150', relayOpen && 'rotate-180')} />
        </button>
      </div>

      <MoteAnchoredSurface
        open={relayOpen}
        anchor={relayBtnRef.current}
        ignoreOutsideRefs={[relayBtnRef]}
        onClose={() => setRelayOpen(false)}
        side="top"
        align="end"
        role="menu"
        ariaLabel="更多接力工坊"
        className="om-animate-menu w-[210px] rounded-xl border border-line bg-surface p-1.5 shadow-popover"
      >
        <div className="px-2 py-1 text-3xs font-semibold text-ink-subtle">其他兼容工坊</div>
        {secondary.map((target) => (
          <button
            key={target.id}
            type="button"
            role="menuitem"
            onClick={() => {
              setRelayOpen(false);
              onRelayToTool(target.id, [...outputs]);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover"
          >
            <CategoryIconGlyph icon={target.icon} className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
            <span className="flex-1 truncate font-medium">{target.shortName}</span>
            {target.badge && target.badge !== target.shortName && (
              <span className="rounded bg-accent-soft px-1.5 py-0.5 text-3xs font-medium text-accent-ink">
                {target.badge}
              </span>
            )}
          </button>
        ))}
      </MoteAnchoredSurface>
    </>
  );
};

export const OutputActionBar: React.FC<OutputActionBarProps> = ({
  outputs,
  currentToolId,
  recommendedToolIds,
  beforeBytes,
  zipFileName = 'mote-office-outputs.zip',
  passivePreview = false,
  workflowPrefs: propWorkflowPrefs,
  trayFiles: propTrayFiles,
  onSaveToTray,
  onOpenTray: propOnOpenTray,
  onRelayToTool,
  onSaved,
  className,
}) => {
  const bridge = usePlatform();
  const runtime = useWorkflowRuntime();
  const workflowPrefs = propWorkflowPrefs ?? runtime.workflowPrefs;
  const onOpenTray = propOnOpenTray ?? runtime.onOpenTray;

  const [saving, setSaving] = useState(false);
  const [lastSavedPath, setLastSavedPath] = useState<string | null>(null);
  const [locallyStagedSig, setLocallyStagedSig] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastAutoStagedSigRef = useRef('');
  const lastScrolledSigRef = useRef('');

  const batchSignature = useMemo(() => outputs.map((f) => f.id).join('|'), [outputs]);
  const namingMode = workflowPrefs?.defaultExportNaming ?? 'suffix';
  const batchDate = useMemo(() => new Date(), [batchSignature, namingMode]);

  const effectiveNames = useMemo(
    () => outputs.map((item) => applyExportNamingRule(item.name, namingMode, batchDate)),
    [outputs, namingMode, batchDate]
  );
  const effectiveZipName = useMemo(
    () => applyExportNamingRule(zipFileName, namingMode, batchDate),
    [zipFileName, namingMode, batchDate]
  );

  const trayIdSet = useMemo(() => {
    if (propTrayFiles) return new Set(propTrayFiles.map((f) => f.id));
    return runtime.trayFileIds ?? new Set<string>();
  }, [propTrayFiles, runtime.trayFileIds]);

  const allInTray =
    outputs.length > 0 &&
    (outputs.every((item) => trayIdSet.has(item.id)) ||
      (locallyStagedSig !== '' && locallyStagedSig === batchSignature));

  useEffect(() => {
    setLastSavedPath(null);
  }, [batchSignature]);

  useEffect(() => {
    if (passivePreview || !batchSignature) {
      lastScrolledSigRef.current = '';
      return;
    }
    if (lastScrolledSigRef.current !== batchSignature) {
      lastScrolledSigRef.current = batchSignature;
      containerRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }
  }, [passivePreview, batchSignature]);

  useEffect(() => {
    if (passivePreview || !workflowPrefs?.autoAddOutputToTray || !onSaveToTray || !batchSignature) return;
    if (lastAutoStagedSigRef.current === batchSignature) return;
    lastAutoStagedSigRef.current = batchSignature;
    const missing = outputs.filter((item) => !trayIdSet.has(item.id));
    if (missing.length > 0) {
      onSaveToTray(missing, true);
    }
    setLocallyStagedSig(batchSignature);
  }, [passivePreview, workflowPrefs?.autoAddOutputToTray, onSaveToTray, batchSignature, outputs, trayIdSet]);

  if (outputs.length === 0) return null;

  const totalBytes = outputs.reduce((sum, f) => sum + f.size, 0);
  const compatibleTargets = getRecommendedNextTools(outputs, currentToolId, recommendedToolIds);
  const preferZipForMultiple = workflowPrefs?.zipMultipleOutputs !== false;

  const handleSaveSingle = async () => {
    const target = outputs[0];
    if (!target || saving) return;
    const exportName = effectiveNames[0] ?? target.name;
    setSaving(true);
    try {
      const savedPath = await bridge.saveFileDialog({
        title: `保存 ${exportName}`,
        defaultFileName: exportName,
        filters: target.extension
          ? [{ name: `${target.extension.toUpperCase()} 文件`, extensions: [target.extension] }]
          : undefined,
        content: target.bytes,
      });
      if (savedPath) {
        if (savedPath.includes('\\') || savedPath.includes('/')) setLastSavedPath(savedPath);
        onSaved?.(`已保存 ${exportName}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEach = async () => {
    if (outputs.length === 0 || saving) return;
    setSaving(true);
    try {
      const savedCount = await saveOutputsSequentially(bridge, outputs, effectiveNames);
      if (savedCount > 0) onSaved?.(`已逐个保存 ${savedCount} / ${outputs.length} 个文件`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveZip = async () => {
    if (outputs.length === 0 || saving) return;
    setSaving(true);
    try {
      const { createZipArchive } = await loadZipEngine();
      const zipBytes = await createZipArchive(
        outputs.map((item, idx) => ({ name: effectiveNames[idx] ?? item.name, data: item.bytes }))
      );
      const savedPath = await bridge.saveFileDialog({
        title: '保存 ZIP 压缩包',
        defaultFileName: effectiveZipName,
        filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
        content: zipBytes,
      });
      if (savedPath) {
        if (savedPath.includes('\\') || savedPath.includes('/')) setLastSavedPath(savedPath);
        onSaved?.(`已打包导出 ${outputs.length} 个文件至 ${effectiveZipName}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTrayAction = () => {
    if (!onSaveToTray) return;
    if (allInTray) {
      if (onOpenTray) onOpenTray();
      else onSaved?.('当前产物已在暂存箱中');
      return;
    }
    const missing = outputs.filter((item) => !trayIdSet.has(item.id));
    onSaveToTray(missing.length > 0 ? missing : [...outputs]);
    setLocallyStagedSig(batchSignature);
  };

  return (
    <div
      ref={containerRef}
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 shadow-soft',
        className
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-ink">已生成 {outputs.length} 个产物</span>
        {outputs.length === 1 && effectiveNames[0] && (
          <span
            title={effectiveNames[0]}
            className="max-w-[150px] truncate rounded bg-sidebar px-1.5 py-0.5 font-mono text-2xs text-ink-muted lg:max-w-[220px]"
          >
            {effectiveNames[0]}
          </span>
        )}
        <span className="font-mono text-2xs text-ink-subtle tabular-nums">
          {formatFileSize(totalBytes)}
        </span>
        {typeof beforeBytes === 'number' && beforeBytes > 0 && (
          <FileSizeDiffBadge beforeBytes={beforeBytes} afterBytes={totalBytes} />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {outputs.length === 1 ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveSingle()}
            className="om-btn-primary px-3 py-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            保存文件
          </button>
        ) : preferZipForMultiple ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveZip()}
            className="om-btn-primary px-3 py-1.5 text-xs"
          >
            <Archive className="h-3.5 w-3.5" />
            打包 ZIP ({outputs.length})
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveEach()}
              className="om-btn-primary px-3 py-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              逐个保存 ({outputs.length})
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveZip()}
              className="om-btn-secondary px-2.5 py-1.5 text-xs"
            >
              <Archive className="h-3.5 w-3.5 text-accent-ink" />
              打包 ZIP
            </button>
          </>
        )}

        {lastSavedPath && runtime.onShowInFolder && (
          <button
            type="button"
            onClick={() => runtime.onShowInFolder?.(lastSavedPath)}
            title={`在资源管理器中定位：${lastSavedPath}`}
            className="om-btn-secondary px-2.5 py-1.5 text-xs"
          >
            <FolderOpen className="h-3.5 w-3.5 text-accent-ink" />
            定位目录
          </button>
        )}

        {onSaveToTray && (
          <button
            type="button"
            onClick={handleTrayAction}
            className={cn(
              'om-btn-secondary px-2.5 py-1.5 text-xs',
              allInTray && 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            )}
          >
            {allInTray ? (
              <Check className="h-3.5 w-3.5 text-success" />
            ) : (
              <Inbox className="h-3.5 w-3.5 text-accent-ink" />
            )}
            {allInTray ? '已在暂存箱' : '存入暂存箱'}
          </button>
        )}

        {runtime.onRelayToExternalAge && (
          <button
            type="button"
            onClick={() => runtime.onRelayToExternalAge?.([...outputs])}
            title="将产物接力送往 Mote 零信任 age 加密归档"
            className="om-btn-secondary px-2.5 py-1.5 text-xs"
          >
            <Shield className="h-3.5 w-3.5 text-accent-ink" />
            age 加密
          </button>
        )}

        {onRelayToTool && (
          <OutputRelaySplitAction
            targets={compatibleTargets}
            outputs={outputs}
            onRelayToTool={onRelayToTool}
          />
        )}
      </div>
    </div>
  );
};
