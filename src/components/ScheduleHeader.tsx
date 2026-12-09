import {
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Cloud,
  Download,
  FileDown,
  FolderDown,
  HardDrive,
  History,
  Keyboard,
  Moon,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  Sun,
  Upload,
} from 'lucide-react';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { THEME_CATALOG } from '@/domain/appearance';
import { formatLocalIsoDate } from '@/domain/deadline';
import { buildMarkdownExportBundle } from '@/domain/markdownSchedule';
import { isTaskCompleted, type ScheduleTask } from '@/domain/task';
import { formatHeaderDate, LOCALE_OPTIONS } from '@/i18n';
import { useI18n } from '@/i18n/useI18n';
import {
  isIosNativeApp,
  type NativeActionSheetOption,
  showNativeActionSheet,
  triggerHaptic,
} from '@/native/capacitor';
import {
  downloadMarkdownExport,
  exportMarkdownToLocalFolder,
  supportsDirectoryExport,
} from '@/storage/markdownExportClient';
import { parseImportedTasks, serializeTasksForExport } from '@/storage/taskStorage';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import type { StorageSource, StorageSyncMode } from '@/store/useTaskStore';
import { copyTextToClipboard } from '@/utils/clipboard';
import { ConfirmDialog } from './ConfirmDialog';
import { MarkdownImportModal } from './MarkdownImportModal';
import { StorageStatusPopover } from './StorageStatusPopover';

interface ScheduleHeaderProps {
  tasks: ScheduleTask[];
  now: Date;
  lastSavedAt: string | null;
  syncMode: StorageSyncMode;
  storagePath: string | null;
  storageSource: StorageSource | null;
  onSetApiStoragePath: (nextPath: string | null, migrate?: boolean) => Promise<boolean>;
  onLinkSaveFile: () => Promise<boolean>;
  onLinkOpenFile: () => Promise<boolean>;
  onUnlinkFile: () => void;
  onImportJson: (rawJson: string) => number;
  onImportMarkdown: (rawMarkdown: string, mode?: 'append' | 'replace') => number;
  onResetStarter: () => void;
  onOpenShortcuts: () => void;
  onOpenAuth: () => void;
  onOpenSync: () => void;
  syncSummary: {
    isSyncing: boolean;
    pendingCount: number;
    autoSync: boolean;
    liveConnected: boolean;
  };
  authSummary: {
    showHeaderButton: boolean;
    authenticated: boolean;
    authRequired: boolean;
    username: string | null;
  };
  onNotify: (message: string, tone?: 'default' | 'success' | 'warning') => void;
}

export function ScheduleHeader({
  tasks,
  now,
  lastSavedAt,
  syncMode,
  storagePath,
  storageSource,
  onSetApiStoragePath,
  onLinkSaveFile,
  onLinkOpenFile,
  onUnlinkFile,
  onImportJson,
  onImportMarkdown,
  onResetStarter,
  onOpenShortcuts,
  onOpenAuth,
  onOpenSync,
  syncSummary,
  authSummary,
  onNotify,
}: ScheduleHeaderProps) {
  const { locale, t, setLocale } = useI18n();
  const theme = useAppearanceStore((state) => state.theme);
  const resolvedMode = useAppearanceStore((state) => state.resolvedMode);
  const setTheme = useAppearanceStore((state) => state.setTheme);
  const toggleLightDark = useAppearanceStore((state) => state.toggleLightDark);

  const [menuOpen, setMenuOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [mdImportOpen, setMdImportOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const iosNative = isIosNativeApp();
  const [pendingJsonImport, setPendingJsonImport] = useState<{
    fileName: string;
    rawJson: string;
    importCount: number;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canExportFolder = supportsDirectoryExport();

  const todayIso = formatLocalIsoDate(now);
  const todayFormatted = formatHeaderDate(now, locale);

  const topLevelTasks = tasks.filter((item) => !item.parentId);
  const totalCount = topLevelTasks.length;
  const doneCount = topLevelTasks.filter(isTaskCompleted).length;
  const completionPct = totalCount === 0 ? 0 : Math.round((doneCount / totalCount) * 100);

  const syncDotClass =
    syncMode === 'api' ? 'bg-progress-fg' : syncMode === 'file' ? 'bg-done-fg' : 'bg-ink-muted/70';
  const syncLabel =
    syncMode === 'api'
      ? t.app.syncApiShort
      : syncMode === 'file'
        ? t.app.syncFileShort
        : t.app.syncLocalShort;

  useEffect(() => {
    if (!iosNative) {
      return;
    }
    const handleScroll = () => {
      setScrolled(window.scrollY > 18);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [iosNative]);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handleOutsideClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const handleExport = () => {
    const json = serializeTasksForExport(tasks);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `project-schedule-${todayIso}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setMenuOpen(false);
    onNotify(t.header.exportSuccess, 'success');
  };

  const handleExportMarkdown = async () => {
    setMenuOpen(false);
    const res = await downloadMarkdownExport(tasks, now);
    onNotify(t.header.exportMarkdownSuccess(res.attachmentCount, res.kind === 'zip'), 'success');
  };

  const handleExportMarkdownFolder = async () => {
    setMenuOpen(false);
    try {
      const res = await exportMarkdownToLocalFolder(tasks, now);
      if (res) {
        onNotify(t.header.exportFolderSuccess(res.fileName, res.attachmentCount), 'success');
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      onNotify(error instanceof Error ? error.message : t.header.importError, 'warning');
    }
  };

  const handleCopyMarkdown = async () => {
    setMenuOpen(false);
    const bundle = buildMarkdownExportBundle(tasks, now);
    const ok = await copyTextToClipboard(bundle.markdown);
    onNotify(ok ? t.header.copyMarkdownSuccess : t.header.importError, ok ? 'success' : 'warning');
  };

  const handleOpenIosThemeSheet = () => {
    void showNativeActionSheet({
      title: t.appearance.panelTitle,
      options: [
        ...THEME_CATALOG.map((item) => ({
          title:
            item.id === theme
              ? `✓ ${t.appearance.themes[item.id].name}`
              : t.appearance.themes[item.id].name,
        })),
        { title: t.confirm.cancel, style: 'cancel' as const },
      ],
    }).then((idx) => {
      const chosen = idx !== null ? THEME_CATALOG[idx] : undefined;
      if (chosen) {
        triggerHaptic('selection');
        setTheme(chosen.id);
      }
    });
  };

  const handleOpenIosLanguageSheet = () => {
    void showNativeActionSheet({
      title: 'Language / 语言',
      options: [
        ...LOCALE_OPTIONS.map((opt) => ({
          title: opt.code === locale ? `✓ ${opt.label}` : opt.label,
        })),
        { title: t.confirm.cancel, style: 'cancel' as const },
      ],
    }).then((idx) => {
      const chosen = idx !== null ? LOCALE_OPTIONS[idx] : undefined;
      if (chosen) {
        triggerHaptic('selection');
        setLocale(chosen.code);
      }
    });
  };

  const handleOpenMoreMenu = () => {
    if (!iosNative) {
      setStorageOpen(false);
      setMenuOpen((prev) => !prev);
      return;
    }
    triggerHaptic('selection');
    const entries: Array<{ option: NativeActionSheetOption; action?: () => void }> = [
      { option: { title: t.auth.menuItem }, action: onOpenAuth },
      { option: { title: t.sync.menuItem }, action: onOpenSync },
      { option: { title: t.appearance.panelTitle }, action: handleOpenIosThemeSheet },
      { option: { title: 'Language / 语言' }, action: handleOpenIosLanguageSheet },
      { option: { title: t.header.copyMarkdown }, action: () => void handleCopyMarkdown() },
      { option: { title: t.header.exportMarkdown }, action: () => void handleExportMarkdown() },
      { option: { title: t.header.importMarkdown }, action: () => setMdImportOpen(true) },
      {
        option: { title: t.header.resetStarter, style: 'destructive' },
        action: () => setResetConfirmOpen(true),
      },
      { option: { title: t.confirm.cancel, style: 'cancel' } },
    ];
    void showNativeActionSheet({
      title: t.app.title,
      options: entries.map((e) => e.option),
    }).then((idx) => {
      if (idx !== null && entries[idx]?.action) {
        entries[idx].action?.();
      }
    });
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setMenuOpen(false);
    try {
      const content = await file.text();
      const preview = parseImportedTasks(content);
      setPendingJsonImport({ fileName: file.name, rawJson: content, importCount: preview.length });
    } catch (error) {
      onNotify(error instanceof Error ? error.message : t.header.importError, 'warning');
    }
  };

  const handleConfirmJsonImport = () => {
    if (!pendingJsonImport) return;
    try {
      onImportJson(pendingJsonImport.rawJson);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : t.header.importError, 'warning');
    }
  };

  return (
    <header className="flex flex-col gap-2">
      {iosNative ? (
        <>
          {/* Fixed iOS 26 Liquid Glass top bar — completely shields Dynamic Island / Status Bar during scroll */}
          <div className="ios-liquid-topbar fixed inset-x-0 top-0 z-30 pt-[env(safe-area-inset-top)]">
            <div className="mx-auto flex h-[48px] max-w-[820px] items-center justify-between gap-2 px-4">
              <span
                className={`min-w-0 truncate text-[17px] font-semibold tracking-[-0.02em] text-ink-primary transition-opacity duration-200 ${
                  scrolled ? 'opacity-100' : 'opacity-0'
                }`}
              >
                {t.app.title}
              </span>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    onOpenSync();
                  }}
                  aria-label={t.sync.buttonTitle}
                  className="ios-liquid-icon-btn relative inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-primary transition-transform active:scale-[0.9]"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncSummary.isSyncing ? 'animate-spin' : ''}`}
                  />
                  {syncSummary.liveConnected && syncSummary.pendingCount === 0 && (
                    <span
                      className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-done-fg"
                      aria-hidden="true"
                    />
                  )}
                  {syncSummary.pendingCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-queue-fg px-1 font-mono text-[9.5px] font-semibold text-white">
                      {syncSummary.pendingCount}
                    </span>
                  )}
                </button>
                {authSummary.showHeaderButton && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      onOpenAuth();
                    }}
                    className="ios-liquid-icon-btn inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12px] font-medium text-ink-primary transition-transform active:scale-[0.94]"
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${authSummary.authenticated ? 'bg-done-fg' : 'bg-ink-muted/60'}`}
                    />
                    <span className="max-w-[76px] truncate">
                      {authSummary.username ?? t.auth.signInButton}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    toggleLightDark();
                  }}
                  aria-label={
                    resolvedMode === 'dark' ? t.appearance.switchToLight : t.appearance.switchToDark
                  }
                  className="ios-liquid-icon-btn inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-primary transition-transform active:scale-[0.9]"
                >
                  {resolvedMode === 'dark' ? (
                    <Sun className="h-3.5 w-3.5" />
                  ) : (
                    <Moon className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleOpenMoreMenu}
                  aria-label={t.header.dataMenuAria}
                  className="ios-liquid-icon-btn inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-primary transition-transform active:scale-[0.9]"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Native Apple Large Title scrolling gracefully beneath the Liquid Glass navbar */}
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.03em] text-ink-primary">
            {t.app.title}
          </h1>
        </>
      ) : (
        <div className="flex items-center justify-between gap-2 sm:gap-3">
          <h1 className="min-w-0 truncate text-[1.1875rem] font-semibold tracking-[-0.025em] text-ink-primary sm:text-[var(--text-heading)]">
            {t.app.title}
          </h1>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={onOpenSync}
              title={t.sync.buttonTitle}
              aria-label={t.sync.buttonTitle}
              className="relative inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] px-1.5 text-[var(--text-micro)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary active:scale-[0.97] sm:px-2"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncSummary.isSyncing ? 'animate-spin' : ''}`} />
              {syncSummary.liveConnected && syncSummary.pendingCount === 0 && (
                <span
                  className="absolute right-1 top-1.5 h-1.5 w-1.5 rounded-full bg-done-fg sm:right-1.5"
                  aria-hidden="true"
                />
              )}
              {syncSummary.pendingCount > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-queue-bg px-1 font-mono text-[10px] font-semibold text-queue-fg">
                  {syncSummary.pendingCount}
                </span>
              )}
            </button>
            {authSummary.showHeaderButton && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] border border-line bg-surface px-2 text-[var(--text-micro)] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary active:scale-[0.97] sm:px-2.5"
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${authSummary.authenticated ? 'bg-done-fg' : 'bg-ink-muted/60'}`}
                />
                <span className="max-w-[76px] truncate sm:max-w-[104px]">
                  {authSummary.username ?? t.auth.signInButton}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={toggleLightDark}
              aria-label={
                resolvedMode === 'dark' ? t.appearance.switchToLight : t.appearance.switchToDark
              }
              title={
                resolvedMode === 'dark' ? t.appearance.switchToLight : t.appearance.switchToDark
              }
              className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary active:scale-[0.96]"
            >
              {resolvedMode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={handleOpenMoreMenu}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] transition-colors active:scale-[0.96] ${
                  menuOpen || storageOpen
                    ? 'bg-surface-hover text-ink-primary'
                    : 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
                }`}
                aria-label={t.header.dataMenuAria}
                aria-expanded={menuOpen}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {menuOpen && (
                <div className="surface-floating animate-popover-enter absolute right-0 top-10 z-40 max-h-[75dvh] w-[268px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-[var(--radius-card)] border border-line p-2 shadow-[var(--shadow-floating)]">
                  {/* Theme switcher */}
                  <div className="px-1.5 pb-2 pt-0.5">
                    <div className="mb-1.5 text-[var(--text-micro)] font-medium text-ink-muted">
                      {t.appearance.panelTitle}
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {THEME_CATALOG.map((item) => {
                        const active = theme === item.id;
                        const palette = item.preview[resolvedMode];
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setTheme(item.id)}
                            aria-pressed={active}
                            className={`flex items-center justify-between whitespace-nowrap rounded-[var(--radius-control)] px-2 py-1.5 text-[var(--text-caption)] transition-colors ${
                              active
                                ? 'bg-surface-hover font-medium text-ink-primary'
                                : 'text-ink-secondary hover:bg-surface-hover/70 hover:text-ink-primary'
                            }`}
                          >
                            <span className="flex items-center gap-1.5">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/15"
                                style={{ backgroundColor: palette.accent }}
                              />
                              <span>{t.appearance.themes[item.id].name}</span>
                            </span>
                            {active && <Check className="h-3 w-3 text-ink-primary" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Language switcher */}
                  <div className="border-t border-line/70 px-1.5 py-2">
                    <div className="grid grid-cols-3 gap-1 rounded-[var(--radius-control)] bg-surface-subtle p-0.5">
                      {LOCALE_OPTIONS.map((option) => {
                        const active = option.code === locale;
                        return (
                          <button
                            key={option.code}
                            type="button"
                            onClick={() => setLocale(option.code)}
                            aria-pressed={active}
                            className={`rounded-[6px] py-1 text-[var(--text-micro)] font-medium transition-colors ${
                              active
                                ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                                : 'text-ink-muted hover:text-ink-primary'
                            }`}
                          >
                            {option.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="my-1 border-t border-line/70" />

                  {/* Storage & Data */}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenAuth();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Cloud className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                      <span className="truncate">{t.auth.menuItem}</span>
                    </span>
                    <span className="max-w-[84px] truncate text-[var(--text-micro)] text-ink-muted">
                      {authSummary.username ??
                        (authSummary.authRequired ? t.auth.statusSignedOut : t.auth.statusNoAuth)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenSync();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <History className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                      <span className="truncate">{t.sync.menuItem}</span>
                    </span>
                    {syncSummary.pendingCount > 0 && (
                      <span className="rounded bg-queue-bg px-1.5 py-px font-mono text-[10px] text-queue-fg">
                        {syncSummary.pendingCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setStorageOpen(true);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <HardDrive className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                      <span className="truncate">{t.storage.panelTitle}</span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[var(--text-micro)] text-ink-muted">
                      <span className={`h-1.5 w-1.5 rounded-full ${syncDotClass}`} />
                      {syncLabel}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleExportMarkdown()}
                    className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover"
                  >
                    <FileDown className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                    <span className="truncate">{t.header.exportMarkdown}</span>
                  </button>
                  {canExportFolder && (
                    <button
                      type="button"
                      onClick={() => void handleExportMarkdownFolder()}
                      className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover"
                    >
                      <FolderDown className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                      <span className="truncate">{t.header.exportMarkdownFolder}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyMarkdown()}
                    className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover"
                  >
                    <ClipboardCopy className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                    <span className="truncate">{t.header.copyMarkdown}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setMdImportOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                    <span className="truncate">{t.header.importMarkdown}</span>
                  </button>

                  <div className="my-1 border-t border-line/70" />

                  <button
                    type="button"
                    onClick={handleExport}
                    className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                    <span className="truncate">{t.header.exportJson}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover"
                  >
                    <Upload className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                    <span className="truncate">{t.header.importJson}</span>
                  </button>

                  <div className="my-1 border-t border-line/70" />

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenShortcuts();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Keyboard className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                      <span className="truncate">{t.header.shortcuts}</span>
                    </span>
                    <kbd className="hidden rounded border border-line bg-surface-subtle px-1 py-px font-mono text-[var(--text-micro)] leading-none text-ink-muted sm:inline-block">
                      ?
                    </kbd>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setResetConfirmOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] text-ink-secondary transition-colors hover:bg-overdue-bg/70 hover:text-overdue-fg"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{t.header.resetStarter}</span>
                  </button>
                </div>
              )}

              <StorageStatusPopover
                syncMode={syncMode}
                storagePath={storagePath}
                storageSource={storageSource}
                lastSavedAt={lastSavedAt}
                onSetApiStoragePath={onSetApiStoragePath}
                onLinkSaveFile={onLinkSaveFile}
                onLinkOpenFile={onLinkOpenFile}
                onUnlinkFile={onUnlinkFile}
                onExportJson={handleExport}
                onNotify={onNotify}
                open={storageOpen}
                onOpenChange={setStorageOpen}
                hideTrigger
              />

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[var(--text-caption)] text-ink-secondary">
        <span>{todayFormatted}</span>
        <span aria-hidden="true" className="text-line-strong">
          ·
        </span>
        <div className="inline-flex items-center gap-2">
          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-line">
            <div
              className="h-full rounded-full bg-done-fg transition-[width] duration-400 ease-[var(--ease-spring)]"
              style={{ width: `${completionPct}%` }}
            />
          </div>
          <span className="tabular-nums text-ink-muted">
            {t.header.completedProgress(doneCount, totalCount)}
          </span>
        </div>
      </div>

      {mdImportOpen && (
        <MarkdownImportModal
          existingTaskCount={totalCount}
          onImport={onImportMarkdown}
          onClose={() => setMdImportOpen(false)}
        />
      )}

      {resetConfirmOpen && (
        <ConfirmDialog
          title={t.confirm.resetTitle}
          description={t.confirm.resetDescription(totalCount)}
          confirmLabel={t.confirm.resetConfirm}
          tone="danger"
          requiredPhrase="RESET"
          backupAction={
            totalCount > 0 ? { label: t.confirm.backupFirst, onClick: handleExport } : undefined
          }
          onConfirm={onResetStarter}
          onClose={() => setResetConfirmOpen(false)}
        />
      )}

      {pendingJsonImport && (
        <ConfirmDialog
          title={t.confirm.importJsonTitle}
          description={t.confirm.importJsonDescription(
            pendingJsonImport.fileName,
            pendingJsonImport.importCount,
            totalCount,
          )}
          confirmLabel={t.confirm.importJsonConfirm(pendingJsonImport.importCount)}
          tone="danger"
          backupAction={
            totalCount > 0 ? { label: t.confirm.backupFirst, onClick: handleExport } : undefined
          }
          onConfirm={handleConfirmJsonImport}
          onClose={() => setPendingJsonImport(null)}
        />
      )}
    </header>
  );
}
