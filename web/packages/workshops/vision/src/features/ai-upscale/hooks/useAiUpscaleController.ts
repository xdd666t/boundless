import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildOutputFileName, type ImageAsset, type ProcessedOutput } from '../../../business';
import {
  useMoteVisionExtras,
  type UpscaleModelInfo,
  type VisionEngineAvailability,
  type VisionJobUpdate,
} from '../../../shared/platform';
import { extractErrorMessage, formatBytes } from '../../../shared/utils';
import type { AiUpscaleHostPort } from '../contracts';
import {
  computeEffectiveUpscaleFactor,
  DEFAULT_UPSCALE_SETTINGS,
  type EngineInstallProgress,
  type UpscaleActiveJob,
  type UpscaleOutputManifestItem,
  type UpscaleSettings,
} from '../types';

const FALLBACK_BUILTIN_MODELS: readonly UpscaleModelInfo[] = [
  {
    id: 'realesrgan-x4plus',
    displayName: 'Real-ESRGAN 通用写真',
    category: 'photo',
    nativeScale: 4,
    summary: '真实照片、风景与产品图全能清晰重建',
    source: 'builtin',
  },
  {
    id: 'realesrgan-x4plus-anime',
    displayName: 'Real-ESRGAN 动漫插画',
    category: 'anime',
    nativeScale: 4,
    summary: '二次元线条、扁平插画与漫画无振铃锐化',
    source: 'builtin',
  },
  {
    id: 'ultrasharp',
    displayName: '4x-UltraSharp 高清锐化',
    category: 'sharp',
    nativeScale: 4,
    summary: '适合文字截图、纹理与建筑细节增强',
    source: 'builtin',
  },
  {
    id: 'remacri',
    displayName: '4x-Remacri 质感胶片',
    category: 'photo',
    nativeScale: 4,
    summary: '保留自然微颗粒与光影过渡，减少塑料涂抹感',
    source: 'builtin',
  },
  {
    id: 'realesr-animevideov3',
    displayName: 'AnimeVideo v3 快速版',
    category: 'fast',
    nativeScale: 4,
    summary: '轻量快速模型，适合批量动漫与界面截图',
    source: 'builtin',
  },
];

function parseManifestFromDetail(detail?: string): UpscaleOutputManifestItem[] {
  if (!detail) return [];
  const trimmed = detail.trim();
  if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) return [];
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) return parsed as UpscaleOutputManifestItem[];
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as { items?: unknown; outputs?: unknown };
      if (Array.isArray(obj.items) && obj.items.length > 0) {
        return obj.items as UpscaleOutputManifestItem[];
      }
      if (Array.isArray(obj.outputs) && obj.outputs.length > 0) {
        return obj.outputs
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          .map((outputPath) => ({ outputPath }));
      }
    }
  } catch {
    // plain text detail
  }
  return [];
}

async function probeImageDimensions(
  bytes: Uint8Array,
  mimeType: string,
  timeoutMs = 2500
): Promise<{ width: number; height: number }> {
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
  if (
    isJsdom ||
    typeof window === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return { width: 0, height: 0 };
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blobUrl = URL.createObjectURL(new Blob([copy], { type: mimeType }));
  try {
    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      const timer = window.setTimeout(() => {
        img.onload = null;
        img.onerror = null;
        resolve({ width: 0, height: 0 });
      }, timeoutMs);
      const done = (width: number, height: number) => {
        window.clearTimeout(timer);
        img.onload = null;
        img.onerror = null;
        resolve({ width, height });
      };
      img.onload = () => done(img.naturalWidth || 0, img.naturalHeight || 0);
      img.onerror = () => done(0, 0);
      img.src = blobUrl;
    });
    return dims;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

function guessMimeFromFormat(fmt: string): string {
  const lower = fmt.toLowerCase();
  if (lower === 'jpg' || lower === 'jpeg') return 'image/jpeg';
  if (lower === 'webp') return 'image/webp';
  return 'image/png';
}

function buildInitialUpscaleSettings(defaults?: Partial<UpscaleSettings>): UpscaleSettings {
  const scale =
    defaults?.scale === 2 || defaults?.scale === 3 || defaults?.scale === 4
      ? defaults.scale
      : DEFAULT_UPSCALE_SETTINGS.scale;
  const outputFormat =
    defaults?.outputFormat === 'png' || defaults?.outputFormat === 'webp' || defaults?.outputFormat === 'jpg'
      ? defaults.outputFormat
      : DEFAULT_UPSCALE_SETTINGS.outputFormat;
  const compression =
    typeof defaults?.compression === 'number' && Number.isFinite(defaults.compression)
      ? Math.max(60, Math.min(100, Math.round(defaults.compression)))
      : DEFAULT_UPSCALE_SETTINGS.compression;
  const tileSize =
    typeof defaults?.tileSize === 'number' && Number.isFinite(defaults.tileSize) && defaults.tileSize >= 0
      ? Math.round(defaults.tileSize)
      : DEFAULT_UPSCALE_SETTINGS.tileSize;
  return {
    modelId:
      typeof defaults?.modelId === 'string' && defaults.modelId.trim()
        ? defaults.modelId.trim()
        : DEFAULT_UPSCALE_SETTINGS.modelId,
    scale,
    doubleUpscale:
      typeof defaults?.doubleUpscale === 'boolean'
        ? defaults.doubleUpscale
        : DEFAULT_UPSCALE_SETTINGS.doubleUpscale,
    ttaMode:
      typeof defaults?.ttaMode === 'boolean' ? defaults.ttaMode : DEFAULT_UPSCALE_SETTINGS.ttaMode,
    outputFormat,
    compression,
    tileSize,
    gpuId:
      typeof defaults?.gpuId === 'string' && defaults.gpuId.trim()
        ? defaults.gpuId.trim()
        : DEFAULT_UPSCALE_SETTINGS.gpuId,
    customModelsDir:
      typeof defaults?.customModelsDir === 'string'
        ? defaults.customModelsDir.trim()
        : DEFAULT_UPSCALE_SETTINGS.customModelsDir,
  };
}

export function useAiUpscaleController(port: AiUpscaleHostPort) {
  const extras = useMoteVisionExtras();
  const [availability, setAvailability] = useState<VisionEngineAvailability>({
    upscaylReady: false,
    upscaylModels: [],
    upscaylModelInfo: [],
    exifToolReady: false,
  });
  const [loadingAvail, setLoadingAvail] = useState(true);
  const [customModels, setCustomModels] = useState<UpscaleModelInfo[]>([]);
  const [settings, setSettings] = useState<UpscaleSettings>(() =>
    buildInitialUpscaleSettings(port.initialUpscaleDefaults)
  );
  const [activeJob, setActiveJob] = useState<UpscaleActiveJob | null>(null);
  const [installProgress, setInstallProgress] = useState<EngineInstallProgress | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  const portRef = useRef(port);
  portRef.current = port;
  const activeJobRef = useRef<UpscaleActiveJob | null>(null);
  activeJobRef.current = activeJob;
  const installJobRef = useRef<EngineInstallProgress | null>(null);
  installJobRef.current = installProgress;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const assetPathMapRef = useRef<Map<string, { asset: ImageAsset; inputPath: string }>>(new Map());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<UpscaleSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      portRef.current.onRememberUpscaleDefaults?.(patch);
      return next;
    });
  }, []);

  const refreshAvailability = useCallback(async () => {
    if (!extras || !extras.isDesktopNative) {
      setLoadingAvail(false);
      return;
    }
    setLoadingAvail(true);
    try {
      const avail = await extras.getAvailability();
      if (!mountedRef.current) return;
      setAvailability(avail);
      const customDir = settingsRef.current.customModelsDir;
      if (customDir) {
        const custom = await extras.discoverUpscaleModels(customDir).catch(() => []);
        if (mountedRef.current) setCustomModels(custom);
      }
      const discovered = avail.upscaylModelInfo.length > 0 ? avail.upscaylModelInfo : [];
      if (discovered.length > 0 && !discovered.some((m) => m.id === settingsRef.current.modelId)) {
        updateSettings({ modelId: discovered[0]!.id });
      }
    } catch {
      // keep default state
    } finally {
      if (mountedRef.current) setLoadingAvail(false);
    }
  }, [extras, updateSettings]);

  useEffect(() => {
    void refreshAvailability();
  }, [refreshAvailability]);

  // Live elapsed timer during GPU inference
  useEffect(() => {
    if (!activeJob) {
      setElapsedSec(0);
      return;
    }
    setElapsedSec(Math.max(0, Math.floor((Date.now() - activeJob.startedAt) / 1000)));
    const timer = setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - activeJob.startedAt) / 1000)));
    }, 500);
    return () => clearInterval(timer);
  }, [activeJob]);

  const hydrateCompletedJob = useCallback(
    async (ev: VisionJobUpdate, job: UpscaleActiveJob) => {
      if (!extras) return;
      const manifest = parseManifestFromDetail(ev.detail);
      const targets: Array<{ assetId: string; outputPath: string; width?: number; height?: number }> = [];

      if (manifest.length > 0) {
        for (let i = 0; i < manifest.length; i++) {
          const item = manifest[i]!;
          if (!item.outputPath || item.error) continue;
          let matchedAssetId = job.assetIds[i] ?? '';
          if (item.inputPath) {
            for (const [id, entry] of assetPathMapRef.current.entries()) {
              if (entry.inputPath === item.inputPath) {
                matchedAssetId = id;
                break;
              }
            }
          }
          if (matchedAssetId) {
            targets.push({
              assetId: matchedAssetId,
              outputPath: item.outputPath,
              width: item.width,
              height: item.height,
            });
          }
        }
      } else if (ev.outputPath && job.assetIds[0]) {
        targets.push({ assetId: job.assetIds[0], outputPath: ev.outputPath });
      }

      const curSettings = settingsRef.current;
      const factor = computeEffectiveUpscaleFactor(curSettings.scale, curSettings.doubleUpscale);
      const durationMs = Math.max(1, Date.now() - job.startedAt);
      let appliedCount = 0;

      for (const t of targets) {
        try {
          const fileData = await extras.readLocalFileBytes(t.outputPath);
          const asset = assetPathMapRef.current.get(t.assetId)?.asset;
          const mimeType = fileData.mimeType || guessMimeFromFormat(curSettings.outputFormat);
          let width = t.width ?? 0;
          let height = t.height ?? 0;
          if (!width || !height) {
            const probed = await probeImageDimensions(fileData.bytes, mimeType);
            width = probed.width || Math.round((asset?.width ?? 0) * factor);
            height = probed.height || Math.round((asset?.height ?? 0) * factor);
          }
          const copy = new Uint8Array(fileData.bytes.byteLength);
          copy.set(fileData.bytes);
          const blobUrl = URL.createObjectURL(new Blob([copy], { type: mimeType }));
          const output: ProcessedOutput = {
            bytes: fileData.bytes,
            blobUrl,
            format: curSettings.outputFormat,
            mimeType,
            size: fileData.bytes.byteLength,
            width,
            height,
            toolId: 'upscale',
            summary: `${curSettings.modelId} ${factor}×${curSettings.doubleUpscale ? ' 双重' : ''} GPU 超分 → ${width}×${height}`,
            durationMs,
            createdAt: Date.now(),
          };
          portRef.current.onApplyOutput(t.assetId, output);
          appliedCount += 1;
        } catch (err) {
          portRef.current.onSetAssetStatus(
            t.assetId,
            'error',
            extractErrorMessage(err, '回读超分产物失败')
          );
        }
      }

      if (!mountedRef.current) return;
      if (appliedCount > 0) {
        const suffix = job.mode === 'batch' ? `共 ${appliedCount} 张完成 ${factor}× 超分` : `${factor}× GPU 超分完成 · 可拖动卷帘或开启放大镜核验细节`;
        portRef.current.onPushToast(suffix, 'success');
      } else {
        portRef.current.onPushToast('超分任务已结束，但未能读取到输出文件', 'warning');
      }
    },
    [extras]
  );

  // Subscribe to SSE job events for both engine installation & upscale inference
  useEffect(() => {
    if (!extras) return;
    return extras.subscribeJobs((ev) => {
      if (!mountedRef.current) return;
      const curInstall = installJobRef.current;
      if (curInstall && ev.id === curInstall.jobId) {
        if (ev.status === 'succeeded') {
          setInstallProgress(null);
          portRef.current.onPushToast('Upscayl Vulkan GPU 引擎已就绪', 'success');
          void refreshAvailability();
        } else if (ev.status === 'failed' || ev.status === 'cancelled') {
          setInstallProgress(null);
          portRef.current.onPushToast(ev.errorMessage || ev.error || 'Upscayl 引擎下载未完成', 'error');
        } else {
          setInstallProgress({
            jobId: ev.id,
            progress: Math.max(0, Math.min(100, Math.round(ev.progress || 0))),
            stage: ev.stage || '正在拉取 Vulkan GPU 引擎...',
          });
        }
        return;
      }

      const curJob = activeJobRef.current;
      if (!curJob || ev.id !== curJob.jobId) return;

      if (ev.status === 'succeeded') {
        setActiveJob(null);
        void hydrateCompletedJob(ev, curJob);
      } else if (ev.status === 'cancelled') {
        setActiveJob(null);
        for (const id of curJob.assetIds) {
          portRef.current.onSetAssetStatus(id, 'idle');
        }
        portRef.current.onPushToast('已中止 GPU 超分任务', 'info');
      } else if (ev.status === 'failed') {
        setActiveJob(null);
        const msg = ev.errorMessage || ev.error || 'Vulkan GPU 超分失败，请检查模型目录或尝试降低 Tile 分块';
        for (const id of curJob.assetIds) {
          portRef.current.onSetAssetStatus(id, 'error', msg);
        }
        portRef.current.onPushToast(msg, 'error');
      } else {
        setActiveJob((prev) =>
          prev && prev.jobId === ev.id
            ? {
                ...prev,
                progress: Math.max(0, Math.min(99, Math.round(ev.progress || 0))),
                stage: ev.stage || 'Vulkan GPU 推理中...',
              }
            : prev
        );
      }
    });
  }, [extras, hydrateCompletedJob, refreshAvailability]);

  const models = useMemo<UpscaleModelInfo[]>(() => {
    const merged = new Map<string, UpscaleModelInfo>();
    const baseList =
      availability.upscaylModelInfo.length > 0
        ? availability.upscaylModelInfo
        : FALLBACK_BUILTIN_MODELS;
    for (const m of baseList) merged.set(m.id, m);
    for (const m of customModels) merged.set(m.id, m);
    return Array.from(merged.values());
  }, [availability.upscaylModelInfo, customModels]);

  const selectedModel = useMemo(
    () => models.find((m) => m.id === settings.modelId) ?? models[0] ?? FALLBACK_BUILTIN_MODELS[0]!,
    [models, settings.modelId]
  );

  const runUpscale = useCallback(
    async (targets: ImageAsset[], mode: 'single' | 'batch') => {
      if (!extras) {
        portRef.current.onPushToast('当前环境未连接本地后端', 'error');
        return;
      }
      if (!availability.upscaylReady) {
        portRef.current.onPushToast('请先一键安装或绑定 Upscayl Vulkan GPU 引擎', 'warning');
        return;
      }
      if (targets.length === 0 || activeJobRef.current) return;

      const cur = settingsRef.current;
      const inputPaths: string[] = [];
      const assetIds: string[] = [];
      assetPathMapRef.current.clear();

      try {
        for (const asset of targets) {
          portRef.current.onSetAssetStatus(asset.id, 'processing');
          let diskPath = asset.sourcePath && !asset.pristineOriginal ? asset.sourcePath : '';
          if (!diskPath) {
            const staged = await extras.stageImageToDisk({
              name: asset.name,
              mimeType: asset.mimeType,
              bytes: asset.originalBytes,
            });
            diskPath = staged.path;
          }
          inputPaths.push(diskPath);
          assetIds.push(asset.id);
          assetPathMapRef.current.set(asset.id, { asset, inputPath: diskPath });
        }

        const { jobId } = await extras.submitUpscaleBatch({
          inputPaths,
          scale: cur.scale,
          doubleUpscale: cur.doubleUpscale,
          modelName: selectedModel.id,
          customModelsDir: cur.customModelsDir || undefined,
          tileSize: cur.tileSize > 0 ? cur.tileSize : undefined,
          gpuId: cur.gpuId && cur.gpuId !== 'auto' ? cur.gpuId : undefined,
          ttaMode: cur.ttaMode,
          compression: cur.outputFormat === 'png' ? 0 : cur.compression,
          outputFormat: cur.outputFormat,
        });

        const nextJob: UpscaleActiveJob = {
          jobId,
          mode,
          assetIds,
          totalCount: targets.length,
          progress: 4,
          stage: cur.doubleUpscale ? '第 1/2 轮 GPU 推理初始化...' : '正在唤醒 Vulkan GPU 管线...',
          startedAt: Date.now(),
        };
        activeJobRef.current = nextJob;
        setActiveJob(nextJob);
      } catch (err) {
        for (const asset of targets) {
          portRef.current.onSetAssetStatus(asset.id, 'idle');
        }
        portRef.current.onPushToast(extractErrorMessage(err, '提交 GPU 超分任务失败'), 'error');
      }
    },
    [availability.upscaylReady, extras, selectedModel.id]
  );

  const cancelUpscale = useCallback(async () => {
    if (!extras || !activeJobRef.current) return;
    const jobId = activeJobRef.current.jobId;
    try {
      await extras.cancelJob(jobId);
    } catch {
      // SSE or timeout handles cleanup
    }
  }, [extras]);

  const installEngine = useCallback(async () => {
    if (!extras || installJobRef.current) return;
    try {
      const { jobId } = await extras.installEngine('upscayl-ncnn');
      const nextInstall: EngineInstallProgress = { jobId, progress: 2, stage: '正在连接高速镜像源并校验 SHA-256...' };
      installJobRef.current = nextInstall;
      setInstallProgress(nextInstall);
    } catch (err) {
      portRef.current.onPushToast(extractErrorMessage(err, '触发引擎安装失败'), 'error');
    }
  }, [extras]);

  const bindLocalBinary = useCallback(async () => {
    if (!extras) return;
    try {
      const updated = await extras.pickAndBindUpscaleBinary();
      if (updated) {
        setAvailability(updated);
        portRef.current.onPushToast('已成功绑定本机 upscayl-bin 可执行文件', 'success');
      }
    } catch (err) {
      portRef.current.onPushToast(extractErrorMessage(err, '绑定本地超分引擎失败'), 'error');
    }
  }, [extras]);

  const pickCustomModelsDir = useCallback(async () => {
    if (!extras) return;
    try {
      const dir = await extras.pickDirectory('选择自定义 NCNN 模型目录（含 .param / .bin）');
      if (!dir) return;
      const discovered = await extras.discoverUpscaleModels(dir);
      const customOnly = discovered.filter((m) => m.source === 'custom');
      setCustomModels(customOnly);
      updateSettings({
        customModelsDir: dir,
        ...(customOnly[0] ? { modelId: customOnly[0].id } : {}),
      });
      portRef.current.onPushToast(
        customOnly.length > 0
          ? `已加载自定义模型目录（发现 ${customOnly.length} 个 NCNN 模型）`
          : '目录已绑定，但未检测到成对的 .param 与 .bin 文件',
        customOnly.length > 0 ? 'success' : 'warning'
      );
    } catch (err) {
      portRef.current.onPushToast(extractErrorMessage(err, '扫描自定义模型目录失败'), 'error');
    }
  }, [extras, updateSettings]);

  const clearCustomModelsDir = useCallback(() => {
    setCustomModels([]);
    updateSettings({ customModelsDir: '' });
  }, [updateSettings]);

  const pinOutputToTray = useCallback(async () => {
    if (!extras || extras.canOpenFileTray === false || !port.activeAsset) return;
    const asset = port.activeAsset;
    const out = asset.output;
    try {
      const count = await extras.pinToFileTray([
        out
          ? {
              name: buildOutputFileName(asset.name, out.format, '{name}_upscaled', 1),
              mimeType: out.mimeType,
              bytes: out.bytes,
            }
          : { name: asset.name, mimeType: asset.mimeType, bytes: asset.originalBytes, sourcePath: asset.sourcePath },
      ]);
      if (count > 0) portRef.current.onPushToast('已将超分成果存入全局暂存箱', 'success');
    } catch (err) {
      portRef.current.onPushToast(extractErrorMessage(err, '存入暂存箱失败'), 'error');
    }
  }, [extras, port.activeAsset]);

  const relayOutputToOcr = useCallback(async () => {
    if (!extras || !port.activeAsset) return;
    const asset = port.activeAsset;
    const out = asset.output;
    try {
      await extras.relayToDocWorkshop(
        [
          out
            ? {
                name: buildOutputFileName(asset.name, out.format, '{name}_upscaled', 1),
                mimeType: out.mimeType,
                bytes: out.bytes,
              }
            : { name: asset.name, mimeType: asset.mimeType, bytes: asset.originalBytes, sourcePath: asset.sourcePath },
        ],
        'doc-ocr'
      );
    } catch (err) {
      portRef.current.onPushToast(extractErrorMessage(err, '送往离线 OCR 失败'), 'error');
    }
  }, [extras, port.activeAsset]);

  return {
    extras,
    availability,
    loadingAvail,
    models,
    selectedModel,
    settings,
    activeJob,
    installProgress,
    elapsedSec,
    updateSettings,
    refreshAvailability,
    runUpscale,
    cancelUpscale,
    installEngine,
    bindLocalBinary,
    pickCustomModelsDir,
    clearCustomModelsDir,
    pinOutputToTray,
    relayOutputToOcr,
  };
}

export function formatUpscaleSummary(asset: ImageAsset): string {
  const out = asset.output;
  if (!out) return `${asset.width}×${asset.height} · ${formatBytes(asset.originalSize)}`;
  return `${asset.width}×${asset.height} → ${out.width}×${out.height} · ${formatBytes(out.size)}`;
}
