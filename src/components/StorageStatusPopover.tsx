import {
  Check,
  Copy,
  Download,
  FolderOpen,
  PencilLine,
  RotateCcw,
  Save,
  Unlink,
  X,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { STANDARD_DATA_DISPLAY_PATH } from '@/domain/version';
import { useI18n } from '@/i18n/useI18n';
import { supportsLocalFilePicker } from '@/storage/localFileHandle';
import { STORAGE_KEY } from '@/storage/taskStorage';
import type { StorageSource, StorageSyncMode } from '@/store/useTaskStore';

interface StorageStatusPopoverProps {
  syncMode: StorageSyncMode;
  storagePath: string | null;
  storageSource: StorageSource | null;
  lastSavedAt: string | null;
  onSetApiStoragePath: (nextPath: string | null, migrate?: boolean) => Promise<boolean>;
  onLinkSaveFile: () => Promise<boolean>;
  onLinkOpenFile: () => Promise<boolean>;
  onUnlinkFile: () => void;
  onExportJson: () => void;
  onNotify: (message: string, tone?: 'default' | 'success' | 'warning') => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}

export function StorageStatusPopover({
  syncMode,
  storagePath,
  storageSource,
  lastSavedAt,
  onSetApiStoragePath,
  onLinkSaveFile,
  onLinkOpenFile,
  onUnlinkFile,
  onExportJson,
  onNotify,
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: StorageStatusPopoverProps) {
  const { t } = useI18n();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(open) : next;
      if (controlledOpen === undefined) {
        setInternalOpen(resolved);
      }
      onOpenChange?.(resolved);
    },
    [controlledOpen, onOpenChange, open],
  );
  const [copied, setCopied] = useState(false);
  const [editingPath, setEditingPath] = useState(false);
  const [draftPath, setDraftPath] = useState('');
  const [migrateTasks, setMigrateTasks] = useState(true);
  const [saving, setSaving] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const canPickLocalFile = supportsLocalFilePicker();
  const effectiveFilePath = storagePath ?? STANDARD_DATA_DISPLAY_PATH;
  const originLabel =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'localStorage';

  useEffect(() => {
    if (!open) {
      setEditingPath(false);
      return;
    }
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [open, setOpen]);

  const badgeLabelShort =
    syncMode === 'api'
      ? t.app.syncApiShort
      : syncMode === 'file'
        ? t.app.syncFileShort
        : t.app.syncLocalShort;

  const badgeLabelFull =
    syncMode === 'api'
      ? t.app.syncApi
      : syncMode === 'file'
        ? t.app.syncFile
        : lastSavedAt
          ? t.app.syncSaved
          : t.app.syncLocal;

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(effectiveFilePath);
      setCopied(true);
      onNotify(t.toast.copiedPath, 'success');
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      onNotify(effectiveFilePath, 'default');
    }
  };

  const handleSaveApiPath = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draftPath.trim();
    if (!trimmed) {
      return;
    }
    setSaving(true);
    const ok = await onSetApiStoragePath(trimmed, migrateTasks);
    setSaving(false);
    if (ok) {
      setEditingPath(false);
    }
  };

  const handleResetApiPath = async () => {
    setSaving(true);
    const ok = await onSetApiStoragePath(null, migrateTasks);
    setSaving(false);
    if (ok) {
      setEditingPath(false);
    }
  };

  const syncDotClass =
    syncMode === 'api' ? 'bg-progress-fg' : syncMode === 'file' ? 'bg-done-fg' : 'bg-ink-muted/70';

  return (
    <div className="relative shrink-0" ref={containerRef}>
      {!hideTrigger && (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          title={t.storage.badgeTitle}
          aria-expanded={open}
          aria-haspopup="dialog"
          className={`inline-flex h-6 items-center gap-1.5 rounded-[var(--radius-pill)] px-2 text-[var(--text-micro)] transition-colors ${
            open
              ? 'bg-surface-hover text-ink-primary'
              : 'text-ink-muted hover:bg-surface-hover hover:text-ink-secondary'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${syncDotClass}`}
            aria-hidden="true"
          />
          <span className="sm:hidden">{badgeLabelShort}</span>
          <span className="hidden sm:inline">{badgeLabelFull}</span>
        </button>
      )}

      {open && (
        <>
          <button
            type="button"
            aria-label={t.storage.closeAria}
            onClick={() => setOpen(false)}
            className="animate-scrim-enter fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] sm:hidden"
          />
          <div
            role="dialog"
            aria-label={t.storage.panelTitle}
            className="surface-floating animate-popover-enter fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 max-h-[85dvh] overflow-y-auto rounded-[var(--radius-card)] border border-line p-3.5 shadow-[var(--shadow-floating)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-9 sm:w-[376px] sm:max-w-[calc(100vw-24px)]"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[var(--text-caption)] font-semibold text-ink-primary">
                {t.storage.panelTitle}
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t.storage.closeAria}
                className="inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <p className="mb-2.5 text-[var(--text-micro)] text-ink-secondary">
              {syncMode === 'api'
                ? t.storage.modeApiTitle
                : syncMode === 'file'
                  ? t.storage.modeFileTitle
                  : t.storage.modeLocalTitle}
            </p>

            <div className="space-y-2 rounded-[var(--radius-control)] border border-line bg-canvas/60 p-2.5">
              <div>
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-ink-muted">
                  <span>
                    {syncMode === 'local' ? t.storage.standardFileLabel : t.storage.activeFileLabel}
                  </span>
                  {storageSource && syncMode === 'api' && (
                    <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                      {storageSource}
                    </span>
                  )}
                </div>
                <code className="mt-0.5 block break-all font-mono text-[11px] text-ink-primary">
                  {effectiveFilePath}
                </code>
              </div>

              {syncMode === 'local' && (
                <div className="border-t border-line/80 pt-2">
                  <div className="text-[11px] font-medium text-ink-muted">
                    {t.storage.browserStorageLabel}
                  </div>
                  <code className="mt-0.5 block break-all font-mono text-[11px] text-ink-secondary">
                    {originLabel} · {STORAGE_KEY}
                  </code>
                </div>
              )}
            </div>

            {syncMode === 'api' && editingPath && (
              <form onSubmit={(e) => void handleSaveApiPath(e)} className="mt-2.5 space-y-2">
                <input
                  type="text"
                  value={draftPath}
                  onChange={(event) => setDraftPath(event.target.value)}
                  placeholder={t.storage.pathPlaceholder}
                  className="h-8 w-full rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 font-mono text-[12px] text-ink-primary placeholder:text-ink-muted focus:border-line-strong focus:outline-none"
                />
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={migrateTasks}
                    onChange={(event) => setMigrateTasks(event.target.checked)}
                    className="h-3.5 w-3.5 accent-accent"
                  />
                  <span>{t.storage.migrateCheckbox}</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="submit"
                    disabled={saving || !draftPath.trim()}
                    className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-control)] bg-accent px-2.5 text-[var(--text-micro)] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-45"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{saving ? t.storage.saving : t.storage.savePath}</span>
                  </button>
                  {storageSource === 'config' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleResetApiPath()}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 text-[var(--text-micro)] text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>{t.storage.resetDefault}</span>
                    </button>
                  )}
                </div>
              </form>
            )}

            {syncMode === 'local' && (
              <p className="mt-2.5 text-[11px] leading-relaxed text-ink-muted">
                {t.storage.localOnlyHint}
              </p>
            )}

            {syncMode !== 'api' && canPickLocalFile && (
              <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => void onLinkSaveFile()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 py-1.5 text-[var(--text-micro)] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover"
                >
                  <Save className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                  <span className="truncate">{t.storage.chooseNewFile}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onLinkOpenFile()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 py-1.5 text-[var(--text-micro)] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover"
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                  <span className="truncate">{t.storage.openExistingFile}</span>
                </button>
              </div>
            )}

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5">
              {syncMode === 'api' && !editingPath && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftPath(effectiveFilePath);
                    setEditingPath(true);
                  }}
                  className="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface px-2 py-1.5 text-[var(--text-micro)] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover"
                >
                  <PencilLine className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.storage.changePath}</span>
                </button>
              )}

              {syncMode === 'file' && (
                <button
                  type="button"
                  onClick={() => {
                    onUnlinkFile();
                    setOpen(false);
                  }}
                  className="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface px-2 py-1.5 text-[var(--text-micro)] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-hover hover:text-ink-primary"
                >
                  <Unlink className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.storage.unlinkFile}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleCopyPath()}
                className="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface px-2 py-1.5 text-[var(--text-micro)] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-done-fg" />
                ) : (
                  <Copy className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">{copied ? t.storage.copied : t.storage.copyPath}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onExportJson();
                }}
                className="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface px-2 py-1.5 text-[var(--text-micro)] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t.storage.exportBackup}</span>
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
