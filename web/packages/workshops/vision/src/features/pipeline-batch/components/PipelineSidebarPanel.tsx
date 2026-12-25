import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Download,
  FlaskConical,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Workflow,
} from 'lucide-react';
import type { ColorPreset, PipelineRecipe, PipelineStep, PipelineStepType } from '../../../business';
import { cn, extractErrorMessage, useDragReorder } from '../../../shared/utils';
import {
  estimatePipelinePreviewMeta,
  parseImportedRecipeJson,
  renderBatchFileName,
  serializeRecipeJson,
} from '../services/renameAndRecipeService';
import { PIPELINE_STEP_CATALOG } from '../types';
import { PipelineStepCard } from './PipelineStepCard';

export interface PipelineSampleMeta {
  name: string;
  width: number;
  height: number;
  format: string;
}

export interface PipelineSidebarPanelProps {
  initialTab?: 'builder' | 'recipes';
  onRememberTab?: (tab: 'builder' | 'recipes') => void;
  steps: PipelineStep[];
  renamePattern: string;
  recipes: PipelineRecipe[];
  activeRecipeId: string | null;
  colorPresets: ColorPreset[];
  targetCount: number;
  sampleAssets: readonly PipelineSampleMeta[];
  running: boolean;
  dryRunning: boolean;
  onChangeSteps: (next: PipelineStep[]) => void;
  onAddStep: (stepType: PipelineStepType) => void;
  onChangeRenamePattern: (pattern: string) => void;
  onApplyRecipe: (recipe: PipelineRecipe) => void;
  onSaveRecipe: (name: string) => Promise<void>;
  onImportRecipe: (recipe: PipelineRecipe) => Promise<void>;
  onDeleteRecipe: (id: string) => Promise<void>;
  onExportRecipeJson: (json: string, name: string) => Promise<void>;
  onRunDryRun: () => void;
  onRunBatch: () => void;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const TEMPLATE_CHIPS = ['{name}', '{index02}', '{w}', '{h}', '{date}'] as const;

const PipelineRecipesPane: React.FC<{
  recipes: PipelineRecipe[];
  activeRecipeId: string | null;
  stepsCount: number;
  onApplyRecipe: (recipe: PipelineRecipe) => void;
  onSaveRecipe: (name: string) => Promise<void>;
  onImportRecipe: (recipe: PipelineRecipe) => Promise<void>;
  onDeleteRecipe: (id: string) => Promise<void>;
  onExportRecipeJson: (json: string, name: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onSwitchToBuilder: () => void;
}> = (rp) => {
  const [newRecipeName, setNewRecipeName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => () => {
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
  }, []);

  const armDeleteConfirm = (id: string) => {
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    setConfirmDeleteId(id);
    confirmTimerRef.current = setTimeout(() => {
      confirmTimerRef.current = null;
      setConfirmDeleteId(null);
    }, 3000);
  };

  const handleSaveClick = () => {
    const trimmed = newRecipeName.trim();
    if (!trimmed) return;
    const duplicate = rp.recipes.some((r) => r.name.trim().toLowerCase() === trimmed.toLowerCase());
    if (duplicate) {
      rp.onPushToast(`已存在同名配方「${trimmed}」，请换一个名称`, 'warning');
      return;
    }
    void rp.onSaveRecipe(trimmed).then(() => setNewRecipeName(''));
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseImportedRecipeJson(text);
      await rp.onImportRecipe(parsed);
      rp.onApplyRecipe(parsed);
      rp.onPushToast(`已导入并应用配方「${parsed.name}」`, 'success');
    } catch (err) {
      rp.onPushToast(extractErrorMessage(err, '导入配方失败'), 'error');
    }
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        {rp.recipes.map((recipe) => {
          const armed = confirmDeleteId === recipe.id;
          return (
            <div key={recipe.id} className={cn('rounded-xl border p-2.5 transition', rp.activeRecipeId === recipe.id ? 'border-accent bg-accent-soft/60' : 'border-line bg-surface/80')}>
              <div className="flex items-start justify-between gap-1.5">
                <button type="button" onClick={() => { rp.onApplyRecipe(recipe); rp.onSwitchToBuilder(); }} className="min-w-0 flex-1 text-left">
                  <div className="truncate text-xs font-bold text-ink">{recipe.name}</div>
                  <div className="mt-0.5 text-3xs leading-relaxed text-ink-subtle">{recipe.description}</div>
                </button>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button type="button" title="导出配方文件" aria-label={`导出 ${recipe.name}`} onClick={() => void rp.onExportRecipeJson(serializeRecipeJson(recipe), `${recipe.name}.json`)} className="upm-icon-btn h-6 w-6">
                    <Download className="h-3 w-3" />
                  </button>
                  {!recipe.builtIn && (
                    armed ? (
                      <button
                        type="button"
                        aria-label={`确认删除 ${recipe.name}`}
                        onClick={() => {
                          if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
                          setConfirmDeleteId(null);
                          void rp.onDeleteRecipe(recipe.id);
                        }}
                        className="rounded-md bg-danger px-1.5 py-0.5 text-3xs font-semibold text-white transition hover:opacity-90"
                      >
                        确认?
                      </button>
                    ) : (
                      <button
                        type="button"
                        title="删除自定义配方"
                        aria-label={`删除 ${recipe.name}`}
                        onClick={() => armDeleteConfirm(recipe.id)}
                        className="upm-icon-btn h-6 w-6 text-danger"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="space-y-2 rounded-xl border border-line bg-surface/75 p-2.5">
        <div className="text-2xs font-semibold text-ink">保存当前编排 / 导入配方</div>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={newRecipeName}
            onChange={(e) => setNewRecipeName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSaveClick(); }}
            placeholder="新配方名称..."
            className="min-w-0 flex-1 rounded-lg border border-line bg-canvas px-2 py-1 text-2xs text-ink outline-none focus:border-accent"
          />
          <button type="button" disabled={!newRecipeName.trim() || rp.stepsCount === 0} onClick={handleSaveClick} className="upm-btn-primary shrink-0 px-2 py-1 text-2xs">
            <BookmarkPlus className="h-3.5 w-3.5" />
            保存
          </button>
        </div>
        <button type="button" onClick={() => importRef.current?.click()} className="upm-btn-secondary w-full py-1 text-2xs">
          <Upload className="h-3.5 w-3.5" />
          导入配方文件 (.json)
        </button>
        <input ref={importRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => void handleImportFile(e)} />
      </div>
    </div>
  );
};

export const PipelineSidebarPanel: React.FC<PipelineSidebarPanelProps> = (p) => {
  const [tab, setTab] = useState<'builder' | 'recipes'>(p.initialTab ?? 'builder');
  const tabTouchedRef = useRef(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!tabTouchedRef.current && p.initialTab) setTab(p.initialTab);
  }, [p.initialTab]);

  const selectTab = (next: 'builder' | 'recipes') => {
    tabTouchedRef.current = true;
    setTab(next);
    p.onRememberTab?.(next);
  };

  const enabledCount = p.steps.filter((s) => s.enabled).length;
  const firstSample = p.sampleAssets[0] ?? { name: 'photo.png', width: 1080, height: 720, format: 'png' };
  const firstMeta = estimatePipelinePreviewMeta(firstSample, p.steps);
  const previewName1 = renderBatchFileName(p.renamePattern, {
    originalName: firstSample.name,
    index: 1,
    width: firstMeta.width,
    height: firstMeta.height,
    ext: firstMeta.format,
  });

  const secondSample = p.sampleAssets[1];
  const hasIndexToken = /\{index(?:02)?\}/.test(p.renamePattern);
  const previewName2 = secondSample && hasIndexToken
    ? (() => {
        const meta2 = estimatePipelinePreviewMeta(secondSample, p.steps);
        return renderBatchFileName(p.renamePattern, {
          originalName: secondSample.name,
          index: 2,
          width: meta2.width,
          height: meta2.height,
          ext: meta2.format,
        });
      })()
    : null;

  const insertToken = (token: string) => {
    const input = renameInputRef.current;
    if (!input) {
      p.onChangeRenamePattern(`${p.renamePattern}${token}`);
      return;
    }
    const start = input.selectionStart ?? p.renamePattern.length;
    const end = input.selectionEnd ?? p.renamePattern.length;
    const next = `${p.renamePattern.slice(0, start)}${token}${p.renamePattern.slice(end)}`;
    p.onChangeRenamePattern(next);
    requestAnimationFrame(() => {
      input.focus();
      const pos = start + token.length;
      input.setSelectionRange(pos, pos);
    });
  };

  const dnd = useDragReorder({
    ids: p.steps.map((s) => s.id),
    mimeType: 'application/x-upm-pipeline-step',
    onReorder: (nextIds) => {
      const byId = new Map(p.steps.map((s) => [s.id, s]));
      p.onChangeSteps(nextIds.map((id) => byId.get(id)).filter((s): s is PipelineStep => Boolean(s)));
    },
  });

  const runBlocked = p.targetCount === 0 || enabledCount === 0 || p.running;

  return (
    <aside aria-label="流水线编排面板" className="flex w-[244px] min-[960px]:w-[276px] shrink-0 flex-col overflow-hidden border-l border-line/80 bg-sidebar/45">
      <div className="shrink-0 border-b border-line/80 p-2">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-muted/80 p-0.5">
          <button type="button" onClick={() => selectTab('builder')} className={cn('flex items-center justify-center gap-1 whitespace-nowrap rounded-md px-1 py-1.5 text-2xs font-medium transition', tab === 'builder' ? 'bg-surface font-semibold text-accent-ink shadow-soft' : 'text-ink-muted hover:text-ink')}>
            <Workflow className="h-3.5 w-3.5 shrink-0" />
            步骤编排 ({p.steps.length})
          </button>
          <button type="button" onClick={() => selectTab('recipes')} className={cn('flex items-center justify-center gap-1 whitespace-nowrap rounded-md px-1 py-1.5 text-2xs font-medium transition', tab === 'recipes' ? 'bg-surface font-semibold text-accent-ink shadow-soft' : 'text-ink-muted hover:text-ink')}>
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            大师配方 ({p.recipes.length})
          </button>
        </div>
      </div>

      <div className="nm-scroll-stable min-h-0 flex-1 space-y-3 overflow-y-auto p-2.5">
        {tab === 'builder' ? (
          <>
            <div className="space-y-1.5" {...dnd.containerHandlers}>
              {p.steps.map((step, idx) => (
                <PipelineStepCard
                  key={step.id}
                  step={step}
                  index={idx}
                  expanded={expandedId === step.id}
                  isDragging={dnd.draggingId === step.id}
                  dropIndicator={dnd.getDropIndicator(step.id)}
                  colorPresets={p.colorPresets}
                  onToggleExpand={() => setExpandedId((cur) => (cur === step.id ? null : step.id))}
                  onToggleEnabled={() => p.onChangeSteps(p.steps.map((s) => (s.id === step.id ? { ...s, enabled: !s.enabled } : s)))}
                  onRemove={() => p.onChangeSteps(p.steps.filter((s) => s.id !== step.id))}
                  onUpdateParams={(patch) => p.onChangeSteps(p.steps.map((s) => (s.id === step.id ? { ...s, params: { ...s.params, ...patch } } : s)))}
                  dragHandlers={dnd.getDragHandlers(step.id)}
                />
              ))}
            </div>

            <div className="space-y-1.5 rounded-xl border border-line bg-surface/75 p-2.5">
              <div className="flex items-center gap-1 text-2xs font-semibold text-ink"><Plus className="h-3.5 w-3.5 text-accent-ink" />添加流水线积木</div>
              <div className="grid grid-cols-2 gap-1">
                {PIPELINE_STEP_CATALOG.map((cat) => (
                  <button key={cat.stepType} type="button" onClick={() => p.onAddStep(cat.stepType)} className="rounded-lg border border-line bg-canvas px-2 py-1.5 text-left text-3xs font-medium text-ink-muted transition hover:border-accent hover:text-accent-ink">
                    + {cat.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 rounded-xl border border-line bg-surface/75 p-2.5">
              <div className="text-2xs font-semibold text-ink">批量重命名模板</div>
              <input
                ref={renameInputRef}
                type="text"
                value={p.renamePattern}
                onChange={(e) => p.onChangeRenamePattern(e.target.value)}
                placeholder="{name}_opt"
                className="w-full rounded-lg border border-line bg-canvas px-2 py-1 font-mono text-2xs text-ink outline-none focus:border-accent"
              />
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATE_CHIPS.map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => insertToken(tok)}
                    className="whitespace-nowrap rounded-md border border-line bg-canvas px-1.5 py-0.5 font-mono text-3xs text-ink-muted transition hover:border-accent hover:bg-accent-soft hover:text-accent-ink"
                  >
                    {tok}
                  </button>
                ))}
              </div>
              <div
                data-testid="pipeline-rename-preview"
                className="space-y-0.5 rounded-md bg-surface-muted/70 px-2 py-1 font-mono text-3xs text-accent-ink"
              >
                <div className="truncate" title={previewName1}>
                  {previewName2 ? `1. ${previewName1}` : `预览：${previewName1}`}
                </div>
                {previewName2 && (
                  <div className="truncate text-ink-muted" title={previewName2}>
                    2. {previewName2}
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          <PipelineRecipesPane
            recipes={p.recipes}
            activeRecipeId={p.activeRecipeId}
            stepsCount={p.steps.length}
            onApplyRecipe={p.onApplyRecipe}
            onSaveRecipe={p.onSaveRecipe}
            onImportRecipe={p.onImportRecipe}
            onDeleteRecipe={p.onDeleteRecipe}
            onExportRecipeJson={p.onExportRecipeJson}
            onPushToast={p.onPushToast}
            onSwitchToBuilder={() => selectTab('builder')}
          />
        )}
      </div>

      <div className="shrink-0 space-y-1.5 border-t border-line/80 bg-sidebar/95 p-2.5">
        {enabledCount === 0 && (
          <div className="rounded-lg bg-warning/10 px-2 py-1 text-center text-3xs text-warning">
            请至少启用 1 个处理步骤后再执行
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={runBlocked || p.dryRunning}
            onClick={p.onRunDryRun}
            className="upm-btn-secondary shrink-0 whitespace-nowrap px-2 py-1.5 text-2xs"
          >
            {p.dryRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
            试跑
          </button>
          <button
            type="button"
            disabled={runBlocked}
            onClick={p.onRunBatch}
            className="upm-btn-primary min-w-0 flex-1 whitespace-nowrap px-2 py-1.5 text-2xs"
          >
            {p.running ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <Play className="h-3.5 w-3.5 shrink-0" />}
            <span>
              {p.running
                ? '批处理中...'
                : p.targetCount > 0
                  ? `并发批处理 (${p.targetCount})`
                  : '并发批处理'}
            </span>
          </button>
        </div>
      </div>
    </aside>
  );
};
