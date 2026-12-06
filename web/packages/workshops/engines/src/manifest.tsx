import { Cpu } from "lucide-react";
import { MainRouteIds, type FeatureManifest } from "@boundless/workshop-sdk";
import { EnginesPage } from "./EnginesPage";

export const enginesFeatureManifest: FeatureManifest = {
  id: MainRouteIds.engines,
  order: 60,
  defaultPinned: false,
  route: {
    id: MainRouteIds.engines,
    label: "引擎中心",
    shortLabel: "引擎中心",
    description: "SHA-256 校验按需拉取顶级开源原生引擎，自动复用本机已装工具",
    phaseStatus: "live",
    keywords: ["engine", "sidecar", "ffmpeg", "ocr", "pandoc", "yt-dlp", "sherpa", "model", "download", "引擎", "模型", "下载"],
    pinEligible: true,
    fixedSelectable: false,
    visibleInToolbox: true,
  },
  icon: Cpu,
  renderPage: () => <EnginesPage />,
};
