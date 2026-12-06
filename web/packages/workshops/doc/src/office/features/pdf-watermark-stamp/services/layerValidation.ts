import type { OfficeFileItem } from '../../../business';
import type {
  EnabledLayersMap,
  HeaderFooterConfig,
  StampConfig,
  WatermarkConfig,
} from '../types';
import { resolveActiveStampDataUrl, validateScopeRangeText } from './stampGeometry';

export interface LayerExportCheck {
  canSubmit: boolean;
  blockingReason: string | null;
  activeLabels: string[];
  buttonLabel: string;
}

function getBlockingReasonForLayers(params: {
  totalPages: number;
  enabledLayers: EnabledLayersMap;
  watermark: WatermarkConfig;
  headerFooter: HeaderFooterConfig;
  stamp: StampConfig;
}): string | null {
  const { totalPages, enabledLayers, watermark, headerFooter, stamp } = params;
  if (enabledLayers.watermark) {
    if (watermark.kind === 'text' && !watermark.text.trim()) return '请输入水印文案';
    if (watermark.kind === 'image' && !watermark.imageDataUrl) return '请先上传水印 Logo 图片';
    const wmRangeErr = validateScopeRangeText(totalPages, watermark.scope, watermark.rangeText);
    if (wmRangeErr) return `水印页码：${wmRangeErr}`;
  }
  if (enabledLayers['header-footer'] && !headerFooter.template.trim()) {
    return '请输入页眉页脚模板内容';
  }
  if (enabledLayers.stamp) {
    if (!resolveActiveStampDataUrl(stamp)) return '请先手写签名或上传印章图片';
    if (stamp.placementMode === 'straddle' && totalPages < 2) return '跨页骑缝章至少需要 2 页 PDF';
    if (stamp.placementMode === 'single') {
      const stRangeErr = validateScopeRangeText(totalPages, stamp.scope, stamp.rangeText);
      if (stRangeErr) return `盖章页码：${stRangeErr}`;
    }
  }
  return null;
}

export function evaluateLayersForExport(params: {
  hasValidPreview: boolean;
  totalPages: number;
  enabledLayers: EnabledLayersMap;
  watermark: WatermarkConfig;
  headerFooter: HeaderFooterConfig;
  stamp: StampConfig;
}): LayerExportCheck {
  const activeLabels: string[] = [];
  if (params.enabledLayers.watermark) activeLabels.push('水印');
  if (params.enabledLayers['header-footer']) activeLabels.push('页码');
  if (params.enabledLayers.stamp) {
    activeLabels.push(params.stamp.placementMode === 'straddle' ? '骑缝章' : '签章');
  }

  let buttonLabel = '请选择至少 1 个图层';
  if (activeLabels.length > 1) {
    buttonLabel = `一键合成 ${activeLabels.length} 项（${activeLabels.join(' + ')}）`;
  } else if (params.enabledLayers.watermark) {
    buttonLabel = '应用水印并生成 PDF';
  } else if (params.enabledLayers['header-footer']) {
    buttonLabel = '添加页码并生成 PDF';
  } else if (params.enabledLayers.stamp) {
    buttonLabel = params.stamp.placementMode === 'straddle' ? '生成跨页骑缝章 PDF' : '盖章并生成 PDF';
  }

  if (!params.hasValidPreview) {
    return { canSubmit: false, blockingReason: '请先载入有效的 PDF 文档', activeLabels, buttonLabel };
  }
  if (activeLabels.length === 0) {
    return { canSubmit: false, blockingReason: '请至少启用 1 个图层', activeLabels, buttonLabel };
  }
  const blockingReason = getBlockingReasonForLayers(params);
  return { canSubmit: blockingReason === null, blockingReason, activeLabels, buttonLabel };
}

export function officeImageToDataUrl(file: OfficeFileItem): string {
  const mime =
    file.mimeType ||
    (file.extension === 'jpg' || file.extension === 'jpeg'
      ? 'image/jpeg'
      : file.extension === 'webp'
        ? 'image/webp'
        : 'image/png');
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < file.bytes.length; i += chunk) {
    bin += String.fromCharCode(...file.bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(bin)}`;
}
