import { ArrowLeft, Check, Copy, Download, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchPublicShare } from '@/api/scheduleApi';
import { describeDeadline } from '@/domain/deadline';
import {
  formatSharePlainText,
  type ShareSnapshotPayload,
  stripMarkdownForChat,
} from '@/domain/shareFormat';
import { getChildTasks, isTaskCompleted, type ScheduleTask, type TaskStatus } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { copyTextToClipboard } from '@/utils/clipboard';
import { downloadShareCardPng } from '@/utils/shareCardCanvas';
import { getStatusVisual, StatusIcon } from './TaskStatusBadge';

function ReadOnlyStatusPill({ status }: { status: TaskStatus }) {
  const { t } = useI18n();
  const visual = getStatusVisual(status);
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] px-2 py-0.5 text-[11px] font-medium ${visual.pillClass}`}
    >
      <StatusIcon status={status} />
      <span>{t.status[status]}</span>
    </span>
  );
}

interface PublicShareViewProps {
  shareId: string;
}

export function PublicShareView({ shareId }: PublicShareViewProps) {
  const { t, locale } = useI18n();
  const [loading, setLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<ShareSnapshotPayload | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchPublicShare(shareId).then((data) => {
      if (!active) return;
      setSnapshot(data);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [shareId]);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 text-ink-secondary">
        <p className="text-[14px]">{t.share.publicLoading}</p>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas px-4 text-center text-ink-primary">
        <h1 className="text-[18px] font-semibold">{t.share.publicNotFoundTitle}</h1>
        <p className="max-w-md text-[13px] text-ink-muted">{t.share.publicNotFoundHint}</p>
        <a
          href="/"
          className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] bg-accent px-4 text-[12.5px] font-medium text-accent-fg transition-colors hover:bg-accent-hover"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{t.share.publicBackHome}</span>
        </a>
      </div>
    );
  }

  const allTasks = snapshot.tasks;
  const idSet = new Set(allTasks.map((item) => item.id));
  const roots = allTasks.filter((item) => !item.parentId || !idSet.has(item.parentId));
  const doneCount = roots.filter((item) => isTaskCompleted(item)).length;
  const pct = roots.length > 0 ? Math.round((doneCount / roots.length) * 100) : 0;
  const includeSubtasks = snapshot.options?.includeSubtasks ?? true;
  const includeDetails = snapshot.options?.includeDetails ?? true;
  const now = new Date();
  const createdDate = snapshot.createdAt.slice(0, 16).replace('T', ' ');

  const handleCopyPlain = async () => {
    const text = formatSharePlainText(snapshot, {
      includeSubtasks,
      includeDetails,
      includeSkills: snapshot.options?.includeSkills ?? false,
      locale,
    });
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  const handleSavePng = () => {
    void downloadShareCardPng(snapshot, {
      includeSubtasks,
      includeDetails,
      locale,
    });
  };

  const renderTaskCard = (task: ScheduleTask) => {
    const completed = isTaskCompleted(task);
    const children = includeSubtasks ? getChildTasks(allTasks, task.id) : [];
    const scope = [task.project, task.workItem].filter(Boolean).join(' / ');
    const deadlineLabel = describeDeadline(task.deadline, now, locale).compactLabel;

    return (
      <article
        key={task.id}
        className="space-y-2.5 rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow-card)]"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <h2
              className={`text-[15px] font-semibold leading-snug ${
                completed ? 'text-ink-muted line-through' : 'text-ink-primary'
              }`}
            >
              {task.title}
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-muted">
              <span>{deadlineLabel}</span>
              {scope && (
                <span className="rounded-full border border-line bg-surface-subtle px-2 py-px text-[11px] text-ink-secondary">
                  {scope}
                </span>
              )}
            </div>
          </div>
          <ReadOnlyStatusPill status={task.status} />
        </div>

        {includeDetails && task.details?.trim() && (
          <div className="whitespace-pre-wrap rounded-[var(--radius-control)] bg-surface-subtle/60 px-3 py-2 text-[13px] leading-relaxed text-ink-secondary">
            {stripMarkdownForChat(task.details)}
          </div>
        )}

        {includeDetails && task.plan?.trim() && (
          <div className="space-y-1 rounded-[var(--radius-control)] border border-line/70 bg-surface-subtle/40 px-3 py-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-accent">
              {t.details.planLabel}
            </div>
            <div className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink-secondary">
              {stripMarkdownForChat(task.plan)}
            </div>
          </div>
        )}

        {children.length > 0 && (
          <ul className="space-y-1.5 border-t border-line/60 pt-2.5">
            {children.map((child) => {
              const childDone = isTaskCompleted(child);
              return (
                <li key={child.id} className="space-y-1 pl-1 text-[13px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border ${
                          childDone
                            ? 'border-done-fg bg-done-fg text-white'
                            : 'border-line-strong bg-surface'
                        }`}
                      >
                        {childDone && <Check className="h-2.5 w-2.5" />}
                      </span>
                      <span
                        className={childDone ? 'text-ink-muted line-through' : 'text-ink-primary'}
                      >
                        {child.title}
                      </span>
                    </span>
                    {child.status !== 'todo' && child.status !== 'done' && (
                      <ReadOnlyStatusPill status={child.status} />
                    )}
                  </div>
                  {includeDetails && child.details?.trim() && (
                    <p className="whitespace-pre-wrap pl-6 text-[12px] leading-relaxed text-ink-muted">
                      {stripMarkdownForChat(child.details)}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </article>
    );
  };

  return (
    <div className="min-h-dvh overflow-x-clip bg-canvas text-ink-primary">
      <main className="mx-auto flex w-full max-w-[780px] flex-col gap-5 px-4 py-8 sm:px-7 sm:py-12">
        <header className="space-y-3 rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow-card)] sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-subtle px-2.5 py-0.5 text-[11px] font-medium text-ink-secondary">
              <Share2 className="h-3 w-3 text-accent" />
              <span>{t.share.publicBadge}</span>
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopyPlain()}
                className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 text-[12px] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-done-fg" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{t.share.copyTextButton}</span>
              </button>
              <button
                type="button"
                onClick={handleSavePng}
                className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 text-[12px] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary"
              >
                <Download className="h-3.5 w-3.5" />
                <span>PNG</span>
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <h1 className="text-[20px] font-semibold tracking-tight text-ink-primary">
              {snapshot.title}
            </h1>
            {snapshot.subtitle && (
              <p className="text-[13px] text-ink-secondary">{snapshot.subtitle}</p>
            )}
          </div>

          <div className="space-y-1.5 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[12px] text-ink-secondary">
              <span className="font-medium tabular-nums">
                {t.share.publicTaskCount(doneCount, roots.length)} ({pct}%)
              </span>
              <span className="text-ink-muted">
                {snapshot.author ? `${t.share.publicSharedBy(snapshot.author)} · ` : ''}
                {t.share.publicCreatedAt(createdDate)}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
              <div
                className="h-full rounded-full bg-done-fg transition-[width] duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </header>

        <section className="space-y-3">{roots.map(renderTaskCard)}</section>

        <footer className="flex items-center justify-center pt-2">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-muted transition-colors hover:text-ink-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{t.share.publicBackHome}</span>
          </a>
        </footer>
      </main>
    </div>
  );
}
