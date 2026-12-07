import { Check, Globe, X } from 'lucide-react';
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LOCALE_OPTIONS, type Locale } from '@/i18n';
import { useI18n } from '@/i18n/useI18n';

const VIEWPORT_MARGIN = 12;

export function LanguageMenu() {
  const { locale, t, setLocale } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const currentOption = LOCALE_OPTIONS.find((item) => item.code === locale) ?? LOCALE_OPTIONS[0];

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t.language.openAria}
        title={t.language.openAria}
        className={`inline-flex h-9 items-center gap-1 rounded-[var(--radius-control)] border px-2 text-[var(--text-caption)] font-medium transition-colors active:scale-[0.97] sm:h-8 sm:px-2.5 ${
          open
            ? 'border-ink-primary bg-surface text-ink-primary'
            : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:bg-surface-hover hover:text-ink-primary'
        }`}
      >
        <Globe className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden sm:inline">{currentOption?.shortLabel}</span>
      </button>

      {open && (
        <LanguagePanel
          locale={locale}
          panelTitle={t.language.panelTitle}
          closeAria={t.language.closeAria}
          triggerRef={triggerRef}
          onSelect={(next) => {
            setLocale(next);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

interface LanguagePanelProps {
  locale: Locale;
  panelTitle: string;
  closeAria: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onSelect: (locale: Locale) => void;
  onClose: () => void;
}

function LanguagePanel({
  locale,
  panelTitle,
  closeAria,
  triggerRef,
  onSelect,
  onClose,
}: LanguagePanelProps) {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );
  const [coords, setCoords] = useState<{ top: number; left: number; ready: boolean }>({
    top: -9999,
    left: -9999,
    ready: false,
  });
  const panelRef = useRef<HTMLDivElement>(null);

  const updateLayout = useCallback(() => {
    const mobile = window.innerWidth < 640;
    setIsMobile(mobile);
    if (mobile) {
      setCoords({ top: 0, left: 0, ready: true });
      return;
    }
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) {
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const popW = panel.offsetWidth;
    const popH = panel.offsetHeight;
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.right - popW, window.innerWidth - popW - VIEWPORT_MARGIN),
    );
    const top = Math.min(rect.bottom + 8, window.innerHeight - popH - VIEWPORT_MARGIN);
    setCoords({ top: Math.max(VIEWPORT_MARGIN, top), left, ready: true });
  }, [triggerRef]);

  useLayoutEffect(() => {
    updateLayout();
  }, [updateLayout]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) {
        return;
      }
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updateLayout);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updateLayout);
    };
  }, [onClose, triggerRef, updateLayout]);

  const items = (
    <div className="space-y-0.5">
      {LOCALE_OPTIONS.map((option) => {
        const active = option.code === locale;
        return (
          <button
            key={option.code}
            type="button"
            role="menuitemradio"
            aria-checked={active}
            onClick={() => onSelect(option.code)}
            className={`flex w-full items-center justify-between rounded-[var(--radius-control)] px-3 py-2.5 text-left text-[var(--text-body)] transition-colors sm:px-2.5 sm:py-1.5 sm:text-[var(--text-caption)] ${
              active
                ? 'bg-surface-subtle font-medium text-ink-primary'
                : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
            }`}
          >
            <span>{option.label}</span>
            {active && <Check className="h-3.5 w-3.5 text-ink-primary" />}
          </button>
        );
      })}
    </div>
  );

  if (isMobile) {
    return createPortal(
      <div className="fixed inset-0 z-50 flex items-end">
        <button
          type="button"
          aria-label={closeAria}
          onClick={onClose}
          className="animate-scrim-enter fixed inset-0 bg-black/45 backdrop-blur-[2px]"
        />
        <div
          ref={panelRef}
          role="menu"
          className="animate-sheet-enter relative z-10 w-full rounded-t-[20px] border-t border-line bg-surface px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-[var(--shadow-floating)]"
        >
          <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-line-strong" />
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[var(--text-body)] font-semibold text-ink-primary">
              {panelTitle}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label={closeAria}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-surface-subtle text-ink-secondary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {items}
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      ref={panelRef}
      role="menu"
      style={{
        top: coords.top,
        left: coords.left,
        width: 156,
        visibility: coords.ready ? 'visible' : 'hidden',
      }}
      className={`fixed z-50 rounded-[var(--radius-card)] border border-line bg-surface p-1.5 shadow-[var(--shadow-floating)] ${
        coords.ready ? 'animate-popover-enter' : ''
      }`}
    >
      {items}
    </div>,
    document.body,
  );
}
