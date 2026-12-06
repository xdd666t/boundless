import React from 'react';
import {
  Archive,
  Bookmark,
  BookOpen,
  Briefcase,
  Building2,
  Code2,
  Cpu,
  Database,
  FileSpreadsheet,
  FileText,
  Flag,
  Flame,
  Folder,
  GitCompareArrows,
  Grid2X2,
  Image,
  Layers,
  Lock,
  Minimize2,
  Palette,
  Presentation,
  Repeat,
  Rocket,
  Scissors,
  ShieldCheck,
  Sparkles,
  Stamp,
  Star,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { normalizeSpaceIcon, type SpaceIconKey } from './space-icons';

const SPACE_ICON_MAP: Record<SpaceIconKey, LucideIcon> = {
  layers: Layers,
  'file-text': FileText,
  'file-spreadsheet': FileSpreadsheet,
  presentation: Presentation,
  'shield-check': ShieldCheck,
  image: Image,
  scissors: Scissors,
  minimize: Minimize2,
  lock: Lock,
  stamp: Stamp,
  grid: Grid2X2,
  repeat: Repeat,
  'git-compare': GitCompareArrows,
  briefcase: Briefcase,
  folder: Folder,
  archive: Archive,
  sparkles: Sparkles,
  rocket: Rocket,
  wrench: Wrench,
  zap: Zap,
  star: Star,
  bookmark: Bookmark,
  book: BookOpen,
  database: Database,
  cpu: Cpu,
  code: Code2,
  palette: Palette,
  building: Building2,
  flag: Flag,
  flame: Flame,
};

export interface CategoryIconGlyphProps {
  icon?: string | null;
  fallback?: SpaceIconKey;
  className?: string;
}

export const CategoryIconGlyph: React.FC<CategoryIconGlyphProps> = ({
  icon,
  fallback = 'layers',
  className = 'h-3.5 w-3.5',
}) => {
  const resolved = normalizeSpaceIcon(icon, fallback);
  const IconComponent = SPACE_ICON_MAP[resolved] ?? Layers;
  return <IconComponent className={className} strokeWidth={1.85} />;
};
