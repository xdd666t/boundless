import { Image as ImageIcon } from "lucide-react";
import { classifyFileExt, type SmartSniffRule } from "@boundless/workshop-sdk";
import type { FeatureManifest } from "@boundless/workshop-sdk";
import { VisionPage } from "./VisionPage";

export const VISION_ROUTE_ID = "vision";

const visionSniffRules: readonly SmartSniffRule[] = [
  {
    id: "sniff-path-vision",
    match: (text) => {
      if (!/^[a-zA-Z]:\\[^\n<>|"?*]+$/.test(text)) return null;
      if (classifyFileExt(text) !== "image") return null;
      return {
        id: "sniff-path",
        kind: "path",
        label: "本机文件路径",
        confidence: 92,
        preview: "已识别为本机图片路径",
        targetRoute: VISION_ROUTE_ID,
      };
    },
  },
];

export const visionFeatureManifest: FeatureManifest = {
  id: VISION_ROUTE_ID,
  order: 20,
  defaultPinned: false,
  route: {
    id: VISION_ROUTE_ID,
    label: "视觉 AI 工坊",
    shortLabel: "视觉 AI",
    description: "9 大专业视觉工坊：WASM 压缩竞技、全能格式工厂、WebGL2 调色、Konva 标注套壳、GPU 超分与全网搜图",
    phaseStatus: "live",
    engineCategory: "vision",
    keywords: ["image", "picture", "upscale", "exif", "search", "图片", "超分", "压缩", "调色", "搜图", "水印", "拼图"],
    pinEligible: true,
    fixedSelectable: false,
    visibleInToolbox: true,
  },
  icon: ImageIcon,
  renderPage: () => <VisionPage />,
  matchDroppedFiles: (_fileNames, counts) => {
    if (counts.image <= 0) return [];
    return [
      {
        id: "vision-compress",
        title: `视觉工坊 · 压图 / 裁剪 / 调色 / 标注 (${counts.image} 张)`,
        subtitle: "直入视觉队列，支持卷帘对比、目标体积二分、WebGL2 调色与套壳",
        targetRoute: VISION_ROUTE_ID,
        subTab: "compress",
        badge: "视觉工坊",
      },
      {
        id: "vision-upscale",
        title: `离线 GPU AI 2×/4× 无损超分 (${counts.image} 张)`,
        subtitle: "调用 Upscayl / Real-ESRGAN Vulkan GPU 引擎批量放大并回流对比",
        targetRoute: VISION_ROUTE_ID,
        subTab: "upscale",
        engineId: "upscayl-ncnn",
        badge: "GPU 超分",
      },
    ];
  },
  matchFileTrayTargets: (_files, kinds) => {
    if (!kinds.has("image")) return [];
    return [
      { route: VISION_ROUTE_ID, subTab: "compress", label: "送往视觉工坊" },
      { route: VISION_ROUTE_ID, subTab: "upscale", label: "GPU 超分" },
    ];
  },
  smartSniffRules: visionSniffRules,
};
