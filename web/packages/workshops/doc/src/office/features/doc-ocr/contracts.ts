import type { ToolWorkspaceProps } from "../../business";

export type DocOcrWorkspaceProps = ToolWorkspaceProps;

export interface OcrBoxBlock {
  text: string;
  score: number;
  box?: [[number, number], [number, number], [number, number], [number, number]];
}

export interface OcrPageResult {
  id: string;
  label: string;
  previewUrl: string;
  width: number;
  height: number;
  plainText: string;
  markdown: string;
  blocks: OcrBoxBlock[];
  elapsedMs: number;
}
