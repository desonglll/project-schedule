import { enMessages } from './messages/en';
import { jaMessages } from './messages/ja';
import { zhCNMessages } from './messages/zhCN';
import type { Locale, MessageCatalog } from './types';

export type { Locale, LocaleOption, MessageCatalog } from './types';
export { DEFAULT_LOCALE, isSupportedLocale, LOCALE_OPTIONS, SUPPORTED_LOCALES } from './types';

const CATALOGS: Record<Locale, MessageCatalog> = {
  en: enMessages,
  'zh-CN': zhCNMessages,
  ja: jaMessages,
};

export function getMessages(locale: Locale): MessageCatalog {
  return CATALOGS[locale] ?? enMessages;
}

export function formatHeaderDate(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }).format(date);
}
