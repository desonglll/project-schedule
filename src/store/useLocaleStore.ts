import { create } from 'zustand';
import { getMessages } from '@/i18n';
import { DEFAULT_LOCALE, isSupportedLocale, type Locale } from '@/i18n/types';

export const LOCALE_STORAGE_KEY = 'project-schedule:locale:v1';

interface LocaleStoreState {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

function loadLocale(): Locale {
  if (typeof window === 'undefined') {
    return DEFAULT_LOCALE;
  }
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function applyLocaleToDocument(locale: Locale): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.lang = locale;
  document.title = getMessages(locale).app.pageTitle;
}

const initialLocale = loadLocale();
applyLocaleToDocument(initialLocale);

export const useLocaleStore = create<LocaleStoreState>((set) => ({
  locale: initialLocale,
  setLocale: (locale) => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
      } catch {
        // Ignore storage errors
      }
    }
    applyLocaleToDocument(locale);
    set({ locale });
  },
}));
