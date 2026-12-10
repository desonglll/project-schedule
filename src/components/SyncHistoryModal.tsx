import {
  CheckCircle2,
  ChevronRight,
  GitCommitHorizontal,
  History,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  computeTaskDiff,
  hasTaskDiff,
  type TaskDiffEntry,
  type TaskRevision,
} from '@/domain/taskHistory';
import { useI18n } from '@/i18n/useI18n';
import { useTaskStore } from '@/store/useTaskStore';
import { ConfirmDialog } from './ConfirmDialog';

interface SyncHistoryModalProps {
  onClose: () => void;
}

function formatRevisionTime(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < 45) {
    return locale === 'zh-CN' ? '刚刚' : locale === 'ja' ? 'たった今' : 'just now';
  }
  if (diffSec < 3600) {
    const mins = Math.max(1, Math.floor(diffSec / 60));
    return locale === 'zh-CN'
      ? `${mins} 分钟前`
      : locale === 'ja'
        ? `${mins} 分前`
        : `${mins}m ago`;
  }
  if (diffSec < 86400) {
    const hrs = Math.floor(diffSec / 3600);
    return locale === 'zh-CN' ? `${hrs} 小时前` : locale === 'ja' ? `${hrs} 時間前` : `${hrs}h ago`;
  }
  return new Intl.DateTimeFormat(
    locale === 'zh-CN' ? 'zh-CN' : locale === 'ja' ? 'ja-JP' : 'en-US',
    {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    },
  ).format(date);
}

function DiffEntryRow({ entry }: { entry: TaskDiffEntry }) {
  const { t } = useI18n();
  const badge =
    entry.kind === 'added'
      ? { symbol: '+', cls: 'bg-done-bg text-done-fg' }
      : entry.kind === 'removed'
        ? { symbol: '-', cls: 'bg-overdue-bg text-overdue-fg' }
        : { symbol: '~', cls: 'bg-queue-bg text-queue-fg' };

  return (
    <li className="rounded-[6px] border border-line/70 bg-surface px-2.5 py-1.5 text-[12px]">
      <div className="flex items-center gap-2">
        <span
          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded font-mono text-[11px] font-bold ${badge.cls}`}
        >
          {badge.symbol}
        </span>
        <span className="min-w-0 flex-1 truncate font-medium text-ink-primary">{entry.title}</span>
      </div>
      {entry.fields && entry.fields.length > 0 && (
        <ul className="mt-1 space-y-0.5 pl-6 text-[11px] text-ink-secondary">
          {entry.fields.map((field) => (
            <li
              key={`${entry.taskId}-${field.field}`}
              className="flex flex-wrap items-center gap-1"
            >
              <span className="text-ink-muted">{t.sync.fieldLabels[field.field]}:</span>
              <span className="line-through opacity-65">{field.before}</span>
              <span className="text-ink-muted">→</span>
              <span className="font-medium text-ink-primary">{field.after}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function SyncHistoryModal({ onClose }: SyncHistoryModalProps) {
  const { locale, t } = useI18n();
  const tasks = useTaskStore((s) => s.tasks);
  const autoSync = useTaskStore((s) => s.autoSync);
  const isSyncing = useTaskStore((s) => s.isSyncing);
  const lastSyncedAt = useTaskStore((s) => s.lastSyncedAt);
  const lastSyncedTasks = useTaskStore((s) => s.lastSyncedTasks);
  const revisions = useTaskStore((s) => s.revisions);
  const historySource = useTaskStore((s) => s.historySource);
  const setAutoSync = useTaskStore((s) => s.setAutoSync);
  const syncNow = useTaskStore((s) => s.syncNow);
  const loadHistory = useTaskStore((s) => s.loadHistory);
  const restoreRevision = useTaskStore((s) => s.restoreRevision);

  const [expandedSeq, setExpandedSeq] = useState<number | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<TaskRevision | null>(null);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !restoreTarget) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, restoreTarget]);

  const pendingDiff = useMemo(() => {
    if (!lastSyncedTasks) {
      return null;
    }
    return computeTaskDiff(lastSyncedTasks, tasks);
  }, [lastSyncedTasks, tasks]);

  const pendingCount = pendingDiff
    ? pendingDiff.added + pendingDiff.modified + pendingDiff.removed
    : 0;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label={t.sync.closeAria}
        onClick={onClose}
        className="animate-scrim-enter fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.sync.modalTitle}
        className="animate-sheet-enter relative z-10 flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[20px] border border-line bg-surface shadow-[var(--shadow-floating)] sm:max-w-[560px] sm:rounded-[var(--radius-card)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-ink-secondary" />
            <h2 className="text-[var(--text-body)] font-semibold text-ink-primary">
              {t.sync.modalTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.sync.closeAria}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sync Controls */}
        <div className="space-y-3 border-b border-line bg-canvas/45 px-4 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[var(--text-caption)] font-medium text-ink-primary">
                  {t.sync.autoSyncLabel}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoSync}
                  onClick={() => setAutoSync(!autoSync)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    autoSync ? 'bg-accent' : 'bg-line-strong'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full bg-surface shadow transition-transform ${
                      autoSync ? 'translate-x-[18px]' : 'translate-x-[3px]'
                    }`}
                  />
                </button>
              </div>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                {autoSync ? t.sync.autoSyncHintOn : t.sync.autoSyncHintOff}
              </p>
            </div>

            <button
              type="button"
              disabled={isSyncing}
              onClick={() => void syncNow()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] bg-accent px-3 text-[var(--text-micro)] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-55"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? t.sync.syncing : t.sync.syncNow}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span>
              {lastSyncedAt
                ? t.sync.lastSynced(formatRevisionTime(lastSyncedAt, locale))
                : t.sync.neverSynced}
            </span>
            {pendingCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-queue-fg">
                <span>{t.sync.pendingTitle(pendingCount)}</span>
                {pendingDiff && (
                  <span>
                    {pendingDiff.added > 0 ? `+${pendingDiff.added} ` : ''}
                    {pendingDiff.modified > 0 ? `~${pendingDiff.modified} ` : ''}
                    {pendingDiff.removed > 0 ? `-${pendingDiff.removed}` : ''}
                  </span>
                )}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-done-fg">
                <CheckCircle2 className="h-3 w-3" />
                <span>{t.sync.upToDate}</span>
              </span>
            )}
          </div>

          {pendingDiff && hasTaskDiff(pendingDiff) && (
            <ul className="max-h-36 space-y-1 overflow-y-auto pt-1">
              {pendingDiff.entries.map((entry) => (
                <DiffEntryRow key={`pending-${entry.kind}-${entry.taskId}`} entry={entry} />
              ))}
            </ul>
          )}
        </div>

        {/* Git-style Revision Timeline */}
        <div className="flex-1 overflow-y-auto p-4">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-[var(--text-micro)] font-semibold uppercase tracking-[0.05em] text-ink-muted">
              {t.sync.historyTitle}
            </span>
            <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary">
              {historySource === 'server' ? t.sync.historySourceServer : t.sync.historySourceLocal}
            </span>
          </div>

          {revisions.length === 0 ? (
            <p className="rounded-[var(--radius-control)] border border-dashed border-line px-3 py-6 text-center text-[var(--text-micro)] text-ink-muted">
              {t.sync.historyEmpty}
            </p>
          ) : (
            <ol className="relative space-y-2 before:absolute before:bottom-3 before:left-[11px] before:top-3 before:w-px before:bg-line">
              {revisions.map((rev, idx) => {
                const isExpanded = expandedSeq === rev.seq;
                const isLatest = idx === 0;
                return (
                  <li key={rev.seq} className="relative pl-7">
                    <span
                      className={`absolute left-[5px] top-3 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-surface ${
                        isLatest ? 'bg-accent' : 'bg-line-strong'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="rounded-[var(--radius-control)] border border-line/85 bg-surface-subtle/60 transition-colors hover:border-line-strong/80">
                      <button
                        type="button"
                        onClick={() => setExpandedSeq(isExpanded ? null : rev.seq)}
                        aria-expanded={isExpanded}
                        className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <ChevronRight
                              className={`h-3 w-3 shrink-0 text-ink-muted transition-transform ${
                                isExpanded ? 'rotate-90' : ''
                              }`}
                            />
                            <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                            <span className="font-mono text-[11px] font-semibold text-ink-secondary">
                              #{rev.seq}
                            </span>
                            <span className="min-w-0 truncate text-[var(--text-caption)] font-medium text-ink-primary">
                              {rev.message}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 pl-5 text-[11px] text-ink-muted">
                            <span>{formatRevisionTime(rev.createdAt, locale)}</span>
                            <span className="rounded bg-surface px-1.5 py-px text-[10px] text-ink-secondary">
                              {t.sync.sourceLabels[rev.source]}
                            </span>
                            <span className="font-mono text-[10px]">
                              {rev.summary.added > 0 && (
                                <span className="mr-1 text-done-fg">+{rev.summary.added}</span>
                              )}
                              {rev.summary.modified > 0 && (
                                <span className="mr-1 text-queue-fg">~{rev.summary.modified}</span>
                              )}
                              {rev.summary.removed > 0 && (
                                <span className="text-overdue-fg">-{rev.summary.removed}</span>
                              )}
                            </span>
                          </div>
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="space-y-2 border-t border-line/70 px-3 py-2.5">
                          {rev.changes.length > 0 && (
                            <ul className="space-y-1">
                              {rev.changes.map((entry) => (
                                <DiffEntryRow
                                  key={`${rev.seq}-${entry.kind}-${entry.taskId}`}
                                  entry={entry}
                                />
                              ))}
                            </ul>
                          )}
                          {!isLatest && (
                            <div className="flex justify-end pt-0.5">
                              <button
                                type="button"
                                onClick={() => setRestoreTarget(rev)}
                                className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] border border-line bg-surface px-2.5 text-[11px] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>{t.sync.restoreButton}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>

      {restoreTarget && (
        <ConfirmDialog
          title={t.sync.restoreConfirmTitle(restoreTarget.seq)}
          description={t.sync.restoreConfirmDescription(restoreTarget.seq, restoreTarget.taskCount)}
          confirmLabel={t.sync.restoreConfirmLabel}
          tone="default"
          onConfirm={() => {
            void restoreRevision(restoreTarget.seq);
          }}
          onClose={() => setRestoreTarget(null)}
        />
      )}
    </div>,
    document.body,
  );
}
