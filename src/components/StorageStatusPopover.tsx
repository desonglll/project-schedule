import { Check, Copy, Download, HardDrive, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { STANDARD_DATA_DISPLAY_PATH } from '@/domain/version';
import { useI18n } from '@/i18n/useI18n';
import { STORAGE_KEY } from '@/storage/taskStorage';

interface StorageStatusPopoverProps {
  syncMode: 'local' | 'api';
  storagePath: string | null;
  lastSavedAt: string | null;
  onExportJson: () => void;
  onNotify: (message: string, tone?: 'default' | 'success' | 'warning') => void;
}

export function StorageStatusPopover({
  syncMode,
  storagePath,
  lastSavedAt,
  onExportJson,
  onNotify,
}: StorageStatusPopoverProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const effectiveFilePath = storagePath ?? STANDARD_DATA_DISPLAY_PATH;
  const originLabel =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'localStorage';

  useEffect(() => {
    if (!open) {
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
  }, [open]);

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

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title={t.storage.badgeTitle}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] border border-line bg-surface px-2 py-0.5 text-[var(--text-micro)] text-ink-muted transition-colors hover:border-line-strong hover:bg-surface-hover hover:text-ink-primary"
      >
        <HardDrive className="h-3 w-3 shrink-0" />
        <span className="sm:hidden">
          {syncMode === 'api' ? t.app.syncApiShort : t.app.syncLocalShort}
        </span>
        <span className="hidden sm:inline">
          {syncMode === 'api' ? t.app.syncApi : lastSavedAt ? t.app.syncSaved : t.app.syncLocal}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t.storage.panelTitle}
          className="animate-popover-enter fixed inset-x-3 bottom-3 z-40 rounded-[var(--radius-card)] border border-line bg-surface p-3.5 shadow-[var(--shadow-floating)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-8 sm:w-80"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-[var(--text-caption)] font-medium text-ink-primary">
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
            {syncMode === 'api' ? t.storage.modeApiTitle : t.storage.modeLocalTitle}
          </p>

          <div className="space-y-2 rounded-[var(--radius-control)] border border-line bg-canvas/60 p-2.5">
            <div>
              <div className="text-[11px] font-medium text-ink-muted">
                {syncMode === 'api' ? t.storage.activeFileLabel : t.storage.standardFileLabel}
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

          {syncMode === 'local' && (
            <p className="mt-2.5 text-[11px] leading-relaxed text-ink-muted">
              {t.storage.localOnlyHint}
            </p>
          )}

          <div className="mt-3 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopyPath()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 py-1.5 text-[var(--text-micro)] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-done-fg" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copied ? t.storage.copied : t.storage.copyPath}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onExportJson();
              }}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 py-1.5 text-[var(--text-micro)] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t.storage.exportBackup}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
