import type { LocalFileRef } from "@boundless/workshop-sdk";

export interface MediaAvailability {
  readonly ffmpegReady: boolean;
  readonly ffmpegPath: string;
  readonly ffprobePath: string;
  readonly hwEncoders: readonly string[];
  readonly ytdlpReady: boolean;
  readonly ytdlpPath: string;
  readonly sherpaReady: boolean;
  readonly sherpaPath: string;
  readonly senseVoiceReady: boolean;
  readonly senseVoiceDir: string;
  readonly sileroVadReady: boolean;
  readonly sileroVadPath: string;
}

export interface MediaTrack {
  readonly index: number;
  readonly type: "video" | "audio" | "subtitle";
  readonly codec: string;
  readonly language: string;
  readonly title: string;
}

export interface MediaProbe {
  readonly path: string;
  readonly fileName: string;
  readonly formatName: string;
  readonly durationSec: number;
  readonly sizeBytes: number;
  readonly bitrateKbps: number;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly videoCodec: string;
  readonly audioCodec: string;
  readonly sampleRate: number;
  readonly channels: number;
  readonly audioTracks: readonly MediaTrack[];
  readonly subtitleTracks: readonly MediaTrack[];
}

export interface TimelinePreview {
  readonly path: string;
  readonly durationSec: number;
  readonly frames: readonly string[];
  readonly waveform: readonly number[];
}

export interface TranscriptSegment {
  readonly index: number;
  readonly startSec: number;
  readonly endSec: number;
  readonly text: string;
}

export interface TranscriptDocument {
  readonly sourcePath: string;
  readonly srtPath: string;
  readonly jsonPath: string;
  readonly segments: readonly TranscriptSegment[];
  readonly plainText: string;
}

export interface YTDLPFormatOption {
  readonly formatId: string;
  readonly ext: string;
  readonly resolution: string;
  readonly height: number;
  readonly fps: number;
  readonly vcodec: string;
  readonly acodec: string;
  readonly filesizeBytes: number;
  readonly tbr: number;
  readonly note: string;
  readonly hasVideo: boolean;
  readonly hasAudio: boolean;
}

export interface YTDLPPlaylistItem {
  readonly index: number;
  readonly id: string;
  readonly title: string;
  readonly durationSec: number;
  readonly url: string;
}

export interface YTDLPProbe {
  readonly url: string;
  readonly title: string;
  readonly uploader: string;
  readonly durationSec: number;
  readonly thumbnail: string;
  readonly webpageUrl: string;
  readonly isPlaylist: boolean;
  readonly formats: readonly YTDLPFormatOption[];
  readonly subtitles: readonly string[];
  readonly playlistEntries: readonly YTDLPPlaylistItem[];
}

export interface QueuedMediaItem {
  readonly ref: LocalFileRef;
  readonly probe?: MediaProbe;
}

export function formatMediaDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "00:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatPreciseTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00.0";
  const total = Math.floor(sec);
  const tenths = Math.floor((sec - total) * 10);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${tenths}`;
}

export function isAudioOnlyExt(nameOrExt: string): boolean {
  const clean = nameOrExt.includes(".")
    ? nameOrExt.slice(nameOrExt.lastIndexOf(".") + 1).toLowerCase()
    : nameOrExt.toLowerCase();
  return ["mp3", "wav", "flac", "m4a", "ogg", "aac", "opus", "wma"].includes(clean);
}
