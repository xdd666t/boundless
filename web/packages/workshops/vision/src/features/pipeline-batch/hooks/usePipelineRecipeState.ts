import { useCallback, useEffect, useRef, useState } from 'react';
import {
  pictureEventBus,
  type PipelineRecipe,
  type PipelineStep,
  type PipelineStepType,
} from '../../../business';
import { createDefaultPipelineStep } from '../types';

export interface UsePipelineRecipeStateArgs {
  recipes: PipelineRecipe[];
  initialRecipeId?: string;
  defaultRenamePattern: string;
  onRememberRecipeId?: (recipeId: string) => void;
  onSaveRecipe: (recipe: PipelineRecipe) => Promise<void>;
  onDeleteRecipe: (id: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

function cloneRecipeSteps(recipe: PipelineRecipe | null): PipelineStep[] {
  return recipe ? recipe.steps.map((s) => ({ ...s, params: { ...s.params } })) : [];
}

function pickInitialRecipe(
  recipes: readonly PipelineRecipe[],
  initialRecipeId?: string
): PipelineRecipe | null {
  const trimmed = initialRecipeId?.trim() ?? '';
  if (trimmed) {
    const matched = recipes.find((r) => r.id === trimmed);
    if (matched) return matched;
  }
  return recipes[0] ?? null;
}

function usePipelineRecipeSync(params: {
  recipes: PipelineRecipe[];
  initialRecipeId?: string;
  activeRecipeId: string | null;
  userTouchedRef: React.MutableRefObject<boolean>;
  rememberRef: React.MutableRefObject<((id: string) => void) | undefined>;
  toastRef: React.MutableRefObject<(text: string, type?: 'info' | 'success' | 'warning' | 'error') => void>;
  applyRecipeLocal: (recipe: PipelineRecipe | null) => void;
  applyRecipe: (recipe: PipelineRecipe) => void;
}) {
  const { recipes, initialRecipeId, activeRecipeId, userTouchedRef, rememberRef, toastRef, applyRecipeLocal, applyRecipe } = params;

  useEffect(() => {
    if (userTouchedRef.current) return;
    const trimmed = initialRecipeId?.trim() ?? '';
    if (!trimmed) return;
    const matched = recipes.find((r) => r.id === trimmed);
    if (matched) {
      if (activeRecipeId !== matched.id) applyRecipeLocal(matched);
      return;
    }
    applyRecipeLocal(recipes[0] ?? null);
    rememberRef.current?.('');
  }, [initialRecipeId, recipes, activeRecipeId, userTouchedRef, rememberRef, applyRecipeLocal]);

  useEffect(() => {
    if (!activeRecipeId || recipes.some((r) => r.id === activeRecipeId)) return;
    const fallback = recipes[0] ?? null;
    applyRecipeLocal(fallback);
    rememberRef.current?.(fallback?.id ?? '');
  }, [activeRecipeId, recipes, rememberRef, applyRecipeLocal]);

  useEffect(() => {
    const handleApply = (payload: { recipeId: string }) => {
      const target = recipes.find((r) => r.id === payload.recipeId);
      if (target) {
        applyRecipe(target);
        toastRef.current(`已加载大师配方：${target.name}`, 'info');
      }
    };
    const pending = pictureEventBus.consumeSticky('recipe:apply');
    if (pending) handleApply(pending);
    return pictureEventBus.on('recipe:apply', handleApply);
  }, [recipes, applyRecipe, toastRef]);
}

function usePipelineRecipeHandlers(params: {
  recipes: PipelineRecipe[];
  activeRecipeId: string | null;
  userTouchedRef: React.MutableRefObject<boolean>;
  rememberRef: React.MutableRefObject<((id: string) => void) | undefined>;
  toastRef: React.MutableRefObject<(text: string, type?: 'info' | 'success' | 'warning' | 'error') => void>;
  setActiveRecipeId: React.Dispatch<React.SetStateAction<string | null>>;
  setSteps: React.Dispatch<React.SetStateAction<PipelineStep[]>>;
  applyRecipeLocal: (recipe: PipelineRecipe | null) => void;
  onSaveRecipe: (recipe: PipelineRecipe) => Promise<void>;
  onDeleteRecipe: (id: string) => Promise<void>;
}) {
  const { recipes, activeRecipeId, userTouchedRef, rememberRef, toastRef, setActiveRecipeId, setSteps, applyRecipeLocal, onSaveRecipe, onDeleteRecipe } = params;

  const handleChangeSteps = useCallback((next: PipelineStep[]) => {
    userTouchedRef.current = true;
    setActiveRecipeId(null);
    setSteps(next);
  }, [userTouchedRef, setActiveRecipeId, setSteps]);

  const handleAddStep = useCallback((stepType: PipelineStepType) => {
    userTouchedRef.current = true;
    setActiveRecipeId(null);
    setSteps((prev) => [...prev, createDefaultPipelineStep(stepType)]);
  }, [userTouchedRef, setActiveRecipeId, setSteps]);

  const handleSaveCustomRecipe = useCallback(async (recipe: PipelineRecipe) => {
    await onSaveRecipe(recipe);
    userTouchedRef.current = true;
    setActiveRecipeId(recipe.id);
    rememberRef.current?.(recipe.id);
  }, [onSaveRecipe, userTouchedRef, setActiveRecipeId, rememberRef]);

  const handleDeleteCustomRecipe = useCallback(async (id: string) => {
    await onDeleteRecipe(id);
    if (activeRecipeId === id) {
      userTouchedRef.current = true;
      const fallback = recipes.find((r) => r.id !== id) ?? null;
      applyRecipeLocal(fallback);
      rememberRef.current?.(fallback?.id ?? '');
    }
    toastRef.current('已删除自定义配方', 'info');
  }, [onDeleteRecipe, activeRecipeId, recipes, userTouchedRef, applyRecipeLocal, rememberRef, toastRef]);

  return { handleChangeSteps, handleAddStep, handleSaveCustomRecipe, handleDeleteCustomRecipe };
}

export function usePipelineRecipeState(args: UsePipelineRecipeStateArgs) {
  const initial = pickInitialRecipe(args.recipes, args.initialRecipeId);
  const [activeRecipeId, setActiveRecipeId] = useState<string | null>(initial?.id ?? null);
  const [steps, setSteps] = useState<PipelineStep[]>(() => cloneRecipeSteps(initial));
  const [renamePattern, setRenamePattern] = useState<string>(initial?.renamePattern || args.defaultRenamePattern || '{name}_opt');
  const userTouchedRef = useRef(false);
  const rememberRef = useRef(args.onRememberRecipeId);
  rememberRef.current = args.onRememberRecipeId;
  const toastRef = useRef(args.onPushToast);
  toastRef.current = args.onPushToast;

  const applyRecipeLocal = useCallback((recipe: PipelineRecipe | null) => {
    setActiveRecipeId(recipe?.id ?? null);
    setSteps(cloneRecipeSteps(recipe));
    if (recipe?.renamePattern) setRenamePattern(recipe.renamePattern);
  }, []);

  const applyRecipe = useCallback((recipe: PipelineRecipe) => {
    userTouchedRef.current = true;
    applyRecipeLocal(recipe);
    rememberRef.current?.(recipe.id);
  }, [applyRecipeLocal]);

  usePipelineRecipeSync({ recipes: args.recipes, initialRecipeId: args.initialRecipeId, activeRecipeId, userTouchedRef, rememberRef, toastRef, applyRecipeLocal, applyRecipe });
  const handlers = usePipelineRecipeHandlers({
    recipes: args.recipes, activeRecipeId, userTouchedRef, rememberRef, toastRef,
    setActiveRecipeId, setSteps, applyRecipeLocal, onSaveRecipe: args.onSaveRecipe, onDeleteRecipe: args.onDeleteRecipe,
  });

  return { activeRecipeId, steps, renamePattern, setRenamePattern, applyRecipe, ...handlers };
}
