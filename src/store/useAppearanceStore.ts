import { create } from 'zustand';
import {
  type AppearancePreferences,
  type ColorMode,
  DEFAULT_APPEARANCE,
  isColorMode,
  isThemeId,
  type ResolvedColorMode,
  resolveColorMode,
  type ThemeId,
} from '@/domain/appearance';
import { syncNativeStatusBar } from '@/native/capacitor';

export const APPEARANCE_STORAGE_KEY = 'project-schedule:appearance:v1';

interface AppearanceStoreState extends AppearancePreferences {
  resolvedMode: ResolvedColorMode;
  setTheme: (theme: ThemeId) => void;
  setMode: (mode: ColorMode) => void;
  toggleLightDark: () => void;
  syncSystemPreference: () => void;
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function loadAppearancePreferences(): AppearancePreferences {
  if (typeof window === 'undefined') {
    return DEFAULT_APPEARANCE;
  }
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_APPEARANCE;
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      theme: isThemeId(parsed.theme) ? parsed.theme : DEFAULT_APPEARANCE.theme,
      mode: isColorMode(parsed.mode) ? parsed.mode : DEFAULT_APPEARANCE.mode,
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

function saveAppearancePreferences(prefs: AppearancePreferences): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function applyAppearanceToDocument(theme: ThemeId, resolvedMode: ResolvedColorMode): void {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.mode = resolvedMode;

  const canvasColor = getComputedStyle(root).getPropertyValue('--color-canvas').trim();
  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor && canvasColor) {
    metaThemeColor.setAttribute('content', canvasColor);
  }
  syncNativeStatusBar(resolvedMode, canvasColor || undefined);
}

const initialPrefs = loadAppearancePreferences();
const initialResolved = resolveColorMode(initialPrefs.mode, getSystemPrefersDark());
applyAppearanceToDocument(initialPrefs.theme, initialResolved);

export const useAppearanceStore = create<AppearanceStoreState>((set, get) => ({
  theme: initialPrefs.theme,
  mode: initialPrefs.mode,
  resolvedMode: initialResolved,

  setTheme: (theme) => {
    const { mode, resolvedMode } = get();
    saveAppearancePreferences({ theme, mode });
    applyAppearanceToDocument(theme, resolvedMode);
    set({ theme });
  },

  setMode: (mode) => {
    const { theme } = get();
    const resolvedMode = resolveColorMode(mode, getSystemPrefersDark());
    saveAppearancePreferences({ theme, mode });
    applyAppearanceToDocument(theme, resolvedMode);
    set({ mode, resolvedMode });
  },

  toggleLightDark: () => {
    const nextMode: ColorMode = get().resolvedMode === 'dark' ? 'light' : 'dark';
    get().setMode(nextMode);
  },

  syncSystemPreference: () => {
    const { theme, mode } = get();
    if (mode !== 'system') {
      return;
    }
    const resolvedMode = resolveColorMode(mode, getSystemPrefersDark());
    applyAppearanceToDocument(theme, resolvedMode);
    set({ resolvedMode });
  },
}));
