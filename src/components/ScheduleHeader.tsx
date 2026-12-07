import {
  AlertCircle,
  ClipboardCopy,
  ClipboardPaste,
  Download,
  FileDown,
  FolderDown,
  MoreHorizontal,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { describeDeadline, formatLocalIsoDate } from '@/domain/deadline';
import { buildMarkdownExportBundle } from '@/domain/markdownSchedule';
import { isTaskCompleted, isTaskQueued, type ScheduleTask, type TaskFilter } from '@/domain/task';
import { formatHeaderDate } from '@/i18n';
import { useI18n } from '@/i18n/useI18n';
import {
  downloadMarkdownExport,
  exportMarkdownToLocalFolder,
  supportsDirectoryExport,
} from '@/storage/markdownExportClient';
import { serializeTasksForExport } from '@/storage/taskStorage';
import type { StorageSource, StorageSyncMode } from '@/store/useTaskStore';
import { AppearanceMenu } from './AppearanceMenu';
import { LanguageMenu } from './LanguageMenu';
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
  onSelectFilter: (filter: TaskFilter) => void;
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
  onSelectFilter,
  onNotify,
}: ScheduleHeaderProps) {
  const { locale, t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mdImportOpen, setMdImportOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canExportFolder = supportsDirectoryExport();

  const todayIso = formatLocalIsoDate(now);
  const todayFormatted = formatHeaderDate(now, locale);

  const totalCount = tasks.length;
  const activeTasks = tasks.filter((item) => !isTaskCompleted(item));
  const doneCount = totalCount - activeTasks.length;
  const completionPct = totalCount === 0 ? 0 : Math.round((doneCount / totalCount) * 100);
  const queuedCount = activeTasks.filter(isTaskQueued).length;
  const dueOrOverdueCount = activeTasks.filter((item) => {
    const urgency = describeDeadline(item.deadline, now, locale).urgency;
    return urgency === 'today' || urgency === 'overdue';
  }).length;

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
    try {
      await navigator.clipboard.writeText(bundle.markdown);
      onNotify(t.header.copyMarkdownSuccess, 'success');
    } catch {
      onNotify(t.header.importError, 'warning');
    }
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    try {
      const content = await file.text();
      onImportJson(content);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : t.header.importError, 'warning');
    }
    setMenuOpen(false);
  };

  const handleReset = () => {
    onResetStarter();
    setMenuOpen(false);
  };

  return (
    <header className="flex flex-col gap-3 border-b border-line pb-4 sm:gap-3.5 sm:pb-5">
      <div className="flex items-start justify-between gap-2.5 sm:gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[var(--text-heading)] font-semibold tracking-tight text-ink-primary">
              {t.app.title}
            </h1>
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
            />
          </div>
          <p className="text-[var(--text-caption)] text-ink-secondary">
            {todayFormatted}
            <span className="hidden sm:inline"> · {t.app.subtitle}</span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <LanguageMenu />
          <AppearanceMenu />
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-hover hover:text-ink-primary active:scale-[0.96] sm:h-8 sm:w-8"
              aria-label={t.header.dataMenuAria}
              aria-expanded={menuOpen}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div className="animate-popover-enter absolute right-0 top-11 z-30 w-60 rounded-[var(--radius-card)] border border-line bg-surface p-1.5 shadow-[var(--shadow-floating)] sm:top-10">
                <button
                  type="button"
                  onClick={() => void handleExportMarkdown()}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover sm:py-1.5"
                >
                  <FileDown className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                  <span className="truncate">{t.header.exportMarkdown}</span>
                </button>
                {canExportFolder && (
                  <button
                    type="button"
                    onClick={() => void handleExportMarkdownFolder()}
                    className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover sm:py-1.5"
                  >
                    <FolderDown className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                    <span className="truncate">{t.header.exportMarkdownFolder}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopyMarkdown()}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover sm:py-1.5"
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
                  className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover sm:py-1.5"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                  <span className="truncate">{t.header.importMarkdown}</span>
                </button>
                <div className="my-1 border-t border-line" />
                <button
                  type="button"
                  onClick={handleExport}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover sm:py-1.5"
                >
                  <Download className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                  <span className="truncate">{t.header.exportJson}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover sm:py-1.5"
                >
                  <Upload className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                  <span className="truncate">{t.header.importJson}</span>
                </button>
                <div className="my-1 border-t border-line" />
                <button
                  type="button"
                  onClick={handleReset}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-caption)] text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary sm:py-1.5"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.header.resetStarter}</span>
                </button>
              </div>
            )}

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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-[200px] flex-1 items-center gap-3 sm:max-w-xs">
          <div className="h-1.5 flex-1 overflow-hidden rounded-[var(--radius-pill)] bg-line/80">
            <div
              className="h-full rounded-[var(--radius-pill)] bg-done-fg transition-[width] duration-500 ease-[var(--ease-spring)]"
              style={{ width: `${completionPct}%` }}
            />
          </div>
          <span className="shrink-0 text-[var(--text-caption)] tabular-nums text-ink-secondary">
            {t.header.completedProgress(doneCount, totalCount)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {queuedCount > 0 && (
            <button
              type="button"
              onClick={() => onSelectFilter('active')}
              className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] border border-queue-line bg-queue-bg px-2.5 py-0.5 text-[var(--text-micro)] font-medium text-queue-fg transition-colors hover:brightness-97"
            >
              <span>{t.header.queuedPill}</span>
              <span className="tabular-nums">{queuedCount}</span>
            </button>
          )}
          {dueOrOverdueCount > 0 && (
            <button
              type="button"
              onClick={() => onSelectFilter('active')}
              className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] border border-overdue-line bg-overdue-bg px-2.5 py-0.5 text-[var(--text-micro)] font-medium text-overdue-fg transition-colors hover:brightness-97"
            >
              <AlertCircle className="h-3 w-3" />
              <span>{t.header.urgentPill}</span>
              <span className="tabular-nums">{dueOrOverdueCount}</span>
            </button>
          )}
        </div>
      </div>

      {mdImportOpen && (
        <MarkdownImportModal onImport={onImportMarkdown} onClose={() => setMdImportOpen(false)} />
      )}
    </header>
  );
}
