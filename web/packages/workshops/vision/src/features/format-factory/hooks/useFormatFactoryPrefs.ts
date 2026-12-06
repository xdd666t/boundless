import { useCallback, useEffect, useRef, useState } from 'react';
import { pictureEventBus } from '../../../business';
import type { FormatFactoryDefaultsPatch, FormatFactoryHostPort } from '../contracts';
import {
  DEFAULT_CONVERT_OPTIONS,
  type BatchConvertOptions,
  type ConvertTargetFormat,
  type FormatFactoryTab,
} from '../types';

const VALID_TABS = new Set<FormatFactoryTab>(['convert', 'icons', 'pdf-base64']);
const VALID_TARGET_FORMATS = new Set<ConvertTargetFormat>([
  'webp', 'jpg', 'png', 'avif', 'jxl', 'qoi', 'ico', 'tiff', 'bmp', 'svg',
]);
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function resolveInitialTab(raw?: FormatFactoryTab): FormatFactoryTab {
  return raw && VALID_TABS.has(raw) ? raw : 'convert';
}

function buildInitialOptions(defaults?: FormatFactoryDefaultsPatch): BatchConvertOptions {
  const targetFormat =
    defaults?.targetFormat && VALID_TARGET_FORMATS.has(defaults.targetFormat as ConvertTargetFormat)
      ? (defaults.targetFormat as ConvertTargetFormat)
      : DEFAULT_CONVERT_OPTIONS.targetFormat;
  const quality =
    typeof defaults?.quality === 'number' && Number.isFinite(defaults.quality)
      ? Math.max(15, Math.min(100, Math.round(defaults.quality)))
      : DEFAULT_CONVERT_OPTIONS.quality;
  const lossless =
    typeof defaults?.lossless === 'boolean' ? defaults.lossless : DEFAULT_CONVERT_OPTIONS.lossless;
  const backgroundColor =
    typeof defaults?.backgroundColor === 'string' && HEX_COLOR_RE.test(defaults.backgroundColor.trim())
      ? defaults.backgroundColor.trim().toLowerCase()
      : DEFAULT_CONVERT_OPTIONS.backgroundColor;
  const svgScale =
    typeof defaults?.svgScale === 'number' && Number.isFinite(defaults.svgScale)
      ? Math.max(1, Math.min(4, Math.round(defaults.svgScale)))
      : DEFAULT_CONVERT_OPTIONS.svgScale;
  return { ...DEFAULT_CONVERT_OPTIONS, targetFormat, quality, lossless, backgroundColor, svgScale };
}

function useDebouncedFormatRemember(onRemember?: (patch: FormatFactoryDefaultsPatch) => void) {
  const cbRef = useRef(onRemember);
  cbRef.current = onRemember;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<FormatFactoryDefaultsPatch>({});

  useEffect(() => () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (Object.keys(pendingRef.current).length > 0) {
      const payload = pendingRef.current;
      pendingRef.current = {};
      cbRef.current?.(payload);
    }
  }, []);

  return useCallback((patch: FormatFactoryDefaultsPatch, immediate = false) => {
    if (!cbRef.current) return;
    if (patch.targetFormat !== undefined) pendingRef.current.targetFormat = patch.targetFormat;
    if (patch.quality !== undefined) pendingRef.current.quality = patch.quality;
    if (patch.lossless !== undefined) pendingRef.current.lossless = patch.lossless;
    if (patch.backgroundColor !== undefined) pendingRef.current.backgroundColor = patch.backgroundColor;
    if (patch.svgScale !== undefined) pendingRef.current.svgScale = patch.svgScale;
    if (Object.keys(pendingRef.current).length === 0) return;
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (immediate) {
      const payload = pendingRef.current;
      pendingRef.current = {};
      cbRef.current(payload);
      return;
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const payload = pendingRef.current;
      pendingRef.current = {};
      cbRef.current?.(payload);
    }, 260);
  }, []);
}

function useSyncFormatFactoryHydration(params: {
  port: FormatFactoryHostPort;
  tabTouchedRef: React.MutableRefObject<boolean>;
  optsTouchedRef: React.MutableRefObject<boolean>;
  rememberSubTabRef: React.MutableRefObject<((tab: FormatFactoryTab) => void) | undefined>;
  setTabState: React.Dispatch<React.SetStateAction<FormatFactoryTab>>;
  setOptions: React.Dispatch<React.SetStateAction<BatchConvertOptions>>;
}) {
  const { port, tabTouchedRef, optsTouchedRef, rememberSubTabRef, setTabState, setOptions } = params;
  useEffect(() => {
    if (!tabTouchedRef.current && port.initialSubTab) setTabState(resolveInitialTab(port.initialSubTab));
  }, [port.initialSubTab, tabTouchedRef, setTabState]);

  useEffect(() => {
    if (!optsTouchedRef.current && port.initialFormatDefaults) setOptions(buildInitialOptions(port.initialFormatDefaults));
  }, [
    port.initialFormatDefaults?.targetFormat,
    port.initialFormatDefaults?.quality,
    port.initialFormatDefaults?.lossless,
    port.initialFormatDefaults?.backgroundColor,
    port.initialFormatDefaults?.svgScale,
    optsTouchedRef,
    setOptions,
  ]);

  useEffect(() => {
    const applySubTab = (p: { toolId: string; subTab: string }) => {
      if (p.toolId === 'format' && VALID_TABS.has(p.subTab as FormatFactoryTab)) {
        tabTouchedRef.current = true;
        setTabState(p.subTab as FormatFactoryTab);
        rememberSubTabRef.current?.(p.subTab as FormatFactoryTab);
      }
    };
    const pending = pictureEventBus.consumeSticky('tool:navigate-subtab');
    if (pending) applySubTab(pending);
    return pictureEventBus.on('tool:navigate-subtab', applySubTab);
  }, [tabTouchedRef, rememberSubTabRef, setTabState]);
}

export function useFormatFactoryPrefs(port: FormatFactoryHostPort) {
  const [tab, setTabState] = useState<FormatFactoryTab>(() => resolveInitialTab(port.initialSubTab));
  const [options, setOptions] = useState<BatchConvertOptions>(() => buildInitialOptions(port.initialFormatDefaults));
  const tabTouchedRef = useRef(false);
  const optsTouchedRef = useRef(false);
  const rememberSubTabRef = useRef(port.onRememberSubTab);
  rememberSubTabRef.current = port.onRememberSubTab;
  const scheduleRemember = useDebouncedFormatRemember(port.onRememberFormatDefaults);

  useSyncFormatFactoryHydration({ port, tabTouchedRef, optsTouchedRef, rememberSubTabRef, setTabState, setOptions });

  const selectTab = useCallback((next: FormatFactoryTab) => {
    tabTouchedRef.current = true;
    setTabState(next);
    rememberSubTabRef.current?.(next);
  }, []);

  const updateOptions = useCallback(
    (patch: Partial<BatchConvertOptions>) => {
      optsTouchedRef.current = true;
      setOptions((prev) => ({ ...prev, ...patch }));
      const mem: FormatFactoryDefaultsPatch = {};
      if (patch.targetFormat !== undefined) mem.targetFormat = patch.targetFormat;
      if (patch.quality !== undefined) mem.quality = patch.quality;
      if (patch.lossless !== undefined) mem.lossless = patch.lossless;
      if (patch.backgroundColor !== undefined) mem.backgroundColor = patch.backgroundColor;
      if (patch.svgScale !== undefined) mem.svgScale = patch.svgScale;
      if (Object.keys(mem).length > 0) {
        scheduleRemember(mem, patch.targetFormat !== undefined || patch.lossless !== undefined || patch.svgScale !== undefined);
      }
    },
    [scheduleRemember]
  );

  return { tab, selectTab, options, setOptions, updateOptions };
}
