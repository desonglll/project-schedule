export const THEME_IDS = ['notion', 'apple', 'github', 'google'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const COLOR_MODES = ['light', 'dark', 'system'] as const;
export type ColorMode = (typeof COLOR_MODES)[number];
export type ResolvedColorMode = 'light' | 'dark';

export interface AppearancePreferences {
  theme: ThemeId;
  mode: ColorMode;
}

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tagline: string;
  preview: {
    light: { canvas: string; surface: string; accent: string };
    dark: { canvas: string; surface: string; accent: string };
  };
}

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  theme: 'notion',
  mode: 'system',
};

export const THEME_CATALOG: readonly ThemeMeta[] = [
  {
    id: 'notion',
    name: 'Notion',
    tagline: '暖纸极简 · 克制编辑感',
    preview: {
      light: { canvas: '#f7f6f3', surface: '#ffffff', accent: '#2f3437' },
      dark: { canvas: '#191919', surface: '#222222', accent: '#e6e6e4' },
    },
  },
  {
    id: 'apple',
    name: 'Apple',
    tagline: '原生通透 · 柔和圆角',
    preview: {
      light: { canvas: '#f2f2f7', surface: '#ffffff', accent: '#007aff' },
      dark: { canvas: '#09090b', surface: '#1c1c1e', accent: '#0a84ff' },
    },
  },
  {
    id: 'github',
    name: 'GitHub',
    tagline: '冷灰细框 · 工程秩序',
    preview: {
      light: { canvas: '#f6f8fa', surface: '#ffffff', accent: '#1f883d' },
      dark: { canvas: '#0d1117', surface: '#161b22', accent: '#238636' },
    },
  },
  {
    id: 'google',
    name: 'Google',
    tagline: 'Material 3 · 轻盈色调',
    preview: {
      light: { canvas: '#f8fafd', surface: '#ffffff', accent: '#0b57d0' },
      dark: { canvas: '#111318', surface: '#1b1f27', accent: '#a8c7fa' },
    },
  },
];

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value);
}

export function isColorMode(value: unknown): value is ColorMode {
  return typeof value === 'string' && (COLOR_MODES as readonly string[]).includes(value);
}

export function resolveColorMode(mode: ColorMode, prefersDark: boolean): ResolvedColorMode {
  if (mode === 'system') {
    return prefersDark ? 'dark' : 'light';
  }
  return mode;
}
