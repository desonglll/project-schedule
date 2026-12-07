import { getMessages, type Locale, type MessageCatalog } from '@/i18n';
import { useLocaleStore } from '@/store/useLocaleStore';

export function useI18n(): {
  locale: Locale;
  t: MessageCatalog;
  setLocale: (locale: Locale) => void;
} {
  const locale = useLocaleStore((state) => state.locale);
  const setLocale = useLocaleStore((state) => state.setLocale);
  return {
    locale,
    t: getMessages(locale),
    setLocale,
  };
}
