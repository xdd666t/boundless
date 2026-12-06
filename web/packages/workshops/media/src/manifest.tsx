import { Film } from "lucide-react";
import { classifyFileExt, type SmartSniffRule } from "@boundless/workshop-sdk";
import type { FeatureManifest } from "@boundless/workshop-sdk";
import { MediaPage } from "./MediaPage";

export const MEDIA_ROUTE_ID = "media";

const mediaSniffRules: readonly SmartSniffRule[] = [
  {
    id: "sniff-media-url",
    match: (text) => {
      if (
        !/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be|bilibili\.com|b23\.tv|vimeo\.com|twitter\.com|x\.com|tiktok\.com|douyin\.com|twitch\.tv|soundcloud\.com)\//i.test(
          text,
        )
      ) {
        return null;
      }
      return {
        id: "sniff-media-url",
        kind: "url_media",
        label: "流媒体视频链接",
        confidence: 98,
        preview: `可直送 yt-dlp 解析真实格式并离线下载：${text.slice(0, 72)}`,
        targetRoute: MEDIA_ROUTE_ID,
        targetSubTab: "ytdlp",
      };
    },
  },
  {
    id: "sniff-path-media",
    match: (text) => {
      if (!/^[a-zA-Z]:\\[^\n<>|"?*]+$/.test(text)) return null;
      const kind = classifyFileExt(text);
      if (kind !== "video" && kind !== "audio") return null;
      return {
        id: "sniff-path",
        kind: "path",
        label: "本机文件路径",
        confidence: 92,
        preview: "已识别为本机音视频路径",
        targetRoute: MEDIA_ROUTE_ID,
      };
    },
  },
];

export const mediaFeatureManifest: FeatureManifest = {
  id: MEDIA_ROUTE_ID,
  order: 40,
  defaultPinned: false,
  route: {
    id: MEDIA_ROUTE_ID,
    label: "音视频转写",
    shortLabel: "音视频",
    description: "FFmpeg 无损快剪与调色板 GIF、yt-dlp 本地下载与离线语音转写",
    phaseStatus: "live",
    engineCategory: "media",
    keywords: ["video", "audio", "ffmpeg", "yt-dlp", "whisper", "asr", "视频", "字幕", "转写"],
    pinEligible: true,
    fixedSelectable: false,
    visibleInToolbox: true,
  },
  icon: Film,
  renderPage: () => <MediaPage />,
  matchDroppedFiles: (_fileNames, counts) => {
    if (counts.media <= 0) return [];
    return [
      {
        id: "media-ffmpeg",
        title: `FFmpeg 可视时间轴快剪 / 压制 / GIF (${counts.media} 个)`,
        subtitle: "本地播放器实时预览、硬件加速压制、无损截断与调色板 GIF",
        targetRoute: MEDIA_ROUTE_ID,
        subTab: "ffmpeg",
        engineId: "ffmpeg",
        badge: "音视频",
      },
      {
        id: "media-transcribe",
        title: `Sherpa-ONNX 离线转写与 SRT 字幕 (${counts.media} 个)`,
        subtitle: "SenseVoice / Whisper 本地识别并生成可编辑时间轴字幕",
        targetRoute: MEDIA_ROUTE_ID,
        subTab: "sherpa",
        engineId: "sherpa-onnx",
        badge: "离线转写",
      },
    ];
  },
  matchFileTrayTargets: (_files, kinds) => {
    if (!kinds.has("video") && !kinds.has("audio")) return [];
    return [
      { route: MEDIA_ROUTE_ID, subTab: "ffmpeg", label: "送往 FFmpeg 剪辑" },
      { route: MEDIA_ROUTE_ID, subTab: "sherpa", label: "送往离线转写" },
    ];
  },
  smartSniffRules: mediaSniffRules,
};
