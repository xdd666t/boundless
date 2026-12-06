import type {
  PptCompressLevel,
  PptImageFitMode,
  PptLayoutPreset,
  PptNotesViewMode,
  PptStudioTab,
} from '../types';

export interface PptStudioPersistedPrefs extends Record<string, unknown> {
  activeTab: PptStudioTab;
  compressLevel: PptCompressLevel;
  extractView: 'notes' | 'media';
  promptMode: PptNotesViewMode;
  imgAspect: PptLayoutPreset;
  imgFitMode: PptImageFitMode;
  imgBgColor: string;
  imgIncludeCover: boolean;
  imgIncludePageNum: boolean;
  imgShowCaption: boolean;
}

export const DEFAULT_PPT_PREFS: PptStudioPersistedPrefs = {
  activeTab: 'compress',
  compressLevel: 'balanced',
  extractView: 'notes',
  promptMode: 'full',
  imgAspect: '16x9',
  imgFitMode: 'contain',
  imgBgColor: '#ffffff',
  imgIncludeCover: false,
  imgIncludePageNum: false,
  imgShowCaption: false,
};

const VALID_TABS: readonly PptStudioTab[] = ['compress', 'extract', 'images-to-ppt'];
const VALID_LEVELS: readonly PptCompressLevel[] = ['light', 'balanced', 'extreme'];
const VALID_NOTES: readonly PptNotesViewMode[] = ['notes-only', 'full', 'outline-only'];
const VALID_BGS: readonly string[] = ['#ffffff', '#f8fafc', '#0f172a', '#334155'];

export function sanitizePptPrefs(
  raw: Record<string, unknown>,
  d: PptStudioPersistedPrefs
): PptStudioPersistedPrefs {
  const bool = (k: keyof PptStudioPersistedPrefs, fb: boolean) =>
    typeof raw[k] === 'boolean' ? (raw[k] as boolean) : fb;
  return {
    activeTab: VALID_TABS.includes(raw.activeTab as PptStudioTab) ? (raw.activeTab as PptStudioTab) : d.activeTab,
    compressLevel: VALID_LEVELS.includes(raw.compressLevel as PptCompressLevel) ? (raw.compressLevel as PptCompressLevel) : d.compressLevel,
    extractView: raw.extractView === 'notes' || raw.extractView === 'media' ? raw.extractView : d.extractView,
    promptMode: VALID_NOTES.includes(raw.promptMode as PptNotesViewMode) ? (raw.promptMode as PptNotesViewMode) : d.promptMode,
    imgAspect: raw.imgAspect === '16x9' || raw.imgAspect === '4x3' ? raw.imgAspect : d.imgAspect,
    imgFitMode: raw.imgFitMode === 'contain' || raw.imgFitMode === 'cover' ? raw.imgFitMode : d.imgFitMode,
    imgBgColor: typeof raw.imgBgColor === 'string' && VALID_BGS.includes(raw.imgBgColor) ? raw.imgBgColor : d.imgBgColor,
    imgIncludeCover: bool('imgIncludeCover', d.imgIncludeCover),
    imgIncludePageNum: bool('imgIncludePageNum', d.imgIncludePageNum),
    imgShowCaption: bool('imgShowCaption', d.imgShowCaption),
  };
}
