import type { AccentColor, CustomAccentColor } from './accent-color';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface AppearanceSettingsValues {
  theme: ThemeMode;
  accentColor: AccentColor;
  customAccentColor: CustomAccentColor;
  uiFontSize: number;
  uiScale: number;
  windowHeight: number;
}

export interface AppearanceSettingsPanelProps {
  values: AppearanceSettingsValues;
  defaultAccentColor?: AccentColor;
  showWindowHeight?: boolean;
  onChange: (patch: Partial<AppearanceSettingsValues>) => void;
  onApplyWindowHeight?: (height: number) => void;
  onReset: () => void;
}
