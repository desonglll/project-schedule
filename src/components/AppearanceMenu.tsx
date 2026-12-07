import { Check, Monitor, Moon, Palette, Sun, X } from 'lucide-react';
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  type ColorMode,
  type ResolvedColorMode,
  THEME_CATALOG,
  type ThemeId,
} from '@/domain/appearance';
import { useAppearanceStore } from '@/store/useAppearanceStore';

const MODE_OPTIONS: { value: ColorMode; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
  { value: 'system', label: '自动', icon: Monitor },
];

const VIEWPORT_MARGIN = 12;

export function AppearanceMenu() {
  const theme = useAppearanceStore((state) => state.theme);
  const mode = useAppearanceStore((state) => state.mode);
  const resolvedMode = useAppearanceStore((state) => state.resolvedMode);
  const setTheme = useAppearanceStore((state) => state.setTheme);
  const setMode = useAppearanceStore((state) => state.setMode);
  const toggleLightDark = useAppearanceStore((state) => state.toggleLightDark);

  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const activeThemeMeta = THEME_CATALOG.find((item) => item.id === theme) ?? THEME_CATALOG[0];

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={toggleLightDark}
        aria-label={resolvedMode === 'dark' ? '切换为浅色模式' : '切换为深色模式'}
        title={resolvedMode === 'dark' ? '切换浅色模式' : '切换深色模式'}
        className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-hover hover:text-ink-primary active:scale-[0.96] sm:h-8 sm:w-8"
      >
        {resolvedMode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="切换皮肤与外观"
        title="切换皮肤样式与昼夜模式"
        className={`inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 text-[var(--text-caption)] font-medium transition-colors active:scale-[0.97] sm:h-8 ${
          open
            ? 'border-ink-primary bg-surface text-ink-primary'
            : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:bg-surface-hover hover:text-ink-primary'
        }`}
      >
        <Palette className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden sm:inline">{activeThemeMeta?.name}</span>
      </button>

      {open && (
        <AppearancePanel
          theme={theme}
          mode={mode}
          resolvedMode={resolvedMode}
          triggerRef={triggerRef}
          onSelectTheme={setTheme}
          onSelectMode={setMode}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

interface AppearancePanelProps {
  theme: ThemeId;
  mode: ColorMode;
  resolvedMode: ResolvedColorMode;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onSelectTheme: (theme: ThemeId) => void;
  onSelectMode: (mode: ColorMode) => void;
  onClose: () => void;
}

function AppearancePanel({
  theme,
  mode,
  resolvedMode,
  triggerRef,
  onSelectTheme,
  onSelectMode,
  onClose,
}: AppearancePanelProps) {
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

  const panelContent = (
    <>
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[var(--text-body)] font-semibold text-ink-primary sm:text-[var(--text-caption)]">
          外观与皮肤
        </span>
        {isMobile && (
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭外观面板"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-surface-subtle text-ink-secondary"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <fieldset className="mb-3 grid grid-cols-3 gap-1 rounded-[var(--radius-control)] border border-line bg-surface-subtle p-1">
        <legend className="sr-only">选择亮暗模式</legend>
        {MODE_OPTIONS.map((option) => {
          const Icon = option.icon;
          const active = mode === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectMode(option.value)}
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-[6px] text-[var(--text-caption)] font-medium transition-colors sm:h-7 ${
                active
                  ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {option.label}
            </button>
          );
        })}
      </fieldset>

      <div className="grid grid-cols-2 gap-2">
        {THEME_CATALOG.map((item) => {
          const active = theme === item.id;
          const palette = item.preview[resolvedMode];
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTheme(item.id)}
              aria-pressed={active}
              className={`flex flex-col gap-2 rounded-[var(--radius-control)] border p-2.5 text-left transition-all active:scale-[0.98] ${
                active
                  ? 'border-ink-primary bg-surface-subtle ring-1 ring-ink-primary/15'
                  : 'border-line bg-surface hover:border-line-strong hover:bg-surface-hover/50'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="flex items-center gap-1">
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-black/10"
                    style={{ backgroundColor: palette.canvas }}
                  />
                  <span
                    className="-ml-1.5 h-3.5 w-3.5 rounded-full border border-black/10"
                    style={{ backgroundColor: palette.surface }}
                  />
                  <span
                    className="-ml-1.5 h-3.5 w-3.5 rounded-full border border-black/10"
                    style={{ backgroundColor: palette.accent }}
                  />
                </span>
                {active && <Check className="h-3.5 w-3.5 text-ink-primary" />}
              </div>

              <div>
                <div className="text-[var(--text-caption)] font-semibold text-ink-primary">
                  {item.name}
                </div>
                <div className="mt-0.5 text-[10px] leading-tight text-ink-muted">
                  {item.tagline}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </>
  );

  if (isMobile) {
    return createPortal(
      <div className="fixed inset-0 z-50 flex items-end">
        <button
          type="button"
          aria-label="关闭外观面板"
          onClick={onClose}
          className="animate-scrim-enter fixed inset-0 bg-black/45 backdrop-blur-[2px]"
        />
        <div
          ref={panelRef}
          role="dialog"
          aria-label="外观与皮肤设置"
          className="animate-sheet-enter relative z-10 w-full rounded-t-[20px] border-t border-line bg-surface px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-[var(--shadow-floating)]"
        >
          <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-line-strong" />
          {panelContent}
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label="外观与皮肤设置"
      style={{
        top: coords.top,
        left: coords.left,
        width: 288,
        visibility: coords.ready ? 'visible' : 'hidden',
      }}
      className={`fixed z-50 rounded-[var(--radius-card)] border border-line bg-surface p-3 shadow-[var(--shadow-floating)] ${
        coords.ready ? 'animate-popover-enter' : ''
      }`}
    >
      {panelContent}
    </div>,
    document.body,
  );
}
