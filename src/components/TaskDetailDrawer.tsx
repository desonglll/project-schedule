import { Check, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  isTaskCompleted,
  type ScheduleTask,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { DeadlinePicker } from './DeadlinePicker';
import { TaskStatusBadge } from './TaskStatusBadge';

const LazyTaskDetailPanel = lazy(() =>
  import('./TaskDetailPanel').then((mod) => ({ default: mod.TaskDetailPanel })),
);

interface TaskDetailDrawerProps {
  task: ScheduleTask;
  now: Date;
  onClose: () => void;
  onSetStatus: (taskId: string, status: TaskStatus) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
}

export function TaskDetailDrawer({
  task,
  now,
  onClose,
  onSetStatus,
  onUpdateTask,
}: TaskDetailDrawerProps) {
  const { t } = useI18n();
  const [titleDraft, setTitleDraft] = useState(task.title);
  const completed = isTaskCompleted(task);

  useEffect(() => {
    setTitleDraft(task.title);
  }, [task.title]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        const active = document.activeElement;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
          return;
        }
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== task.title) {
      onUpdateTask(task.id, { title: trimmed });
    } else {
      setTitleDraft(task.title);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label={t.board.closeDrawerAria}
        onClick={onClose}
        className="animate-scrim-enter fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={task.title}
        data-no-marquee="true"
        className="animate-drawer-enter relative z-10 flex h-full w-full max-w-[560px] flex-col border-l border-line bg-surface shadow-[var(--shadow-floating)]"
      >
        {/* Drawer Header */}
        <header className="flex flex-col gap-3 border-b border-line/80 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-start justify-between gap-3">
            <input
              type="text"
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              onBlur={commitTitle}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.currentTarget.blur();
                } else if (event.key === 'Escape') {
                  setTitleDraft(task.title);
                  event.currentTarget.blur();
                }
              }}
              aria-label={task.title}
              className={`min-w-0 flex-1 bg-transparent text-[16px] font-semibold leading-snug focus:outline-none ${
                completed ? 'text-ink-muted line-through' : 'text-ink-primary'
              }`}
            />
            <button
              type="button"
              onClick={onClose}
              aria-label={t.board.closeDrawerAria}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <TaskStatusBadge
              status={task.status}
              onChange={(nextStatus) => onSetStatus(task.id, nextStatus)}
            />
            <DeadlinePicker
              value={task.deadline}
              now={now}
              completed={completed}
              onChange={(nextDeadline) => onUpdateTask(task.id, { deadline: nextDeadline })}
              variant="badge"
              align="left"
            />
            {task.status === 'in_review' && (
              <button
                type="button"
                onClick={() => onSetStatus(task.id, 'done')}
                title={t.board.approveTitle}
                className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] bg-done-bg px-2.5 text-[12px] font-medium text-done-fg transition-colors hover:bg-done-fg hover:text-on-semantic"
              >
                <Check className="h-3 w-3 shrink-0" />
                <span>{t.board.approve}</span>
              </button>
            )}
          </div>
        </header>

        {/* Drawer Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5">
          <Suspense
            fallback={
              <div className="space-y-3">
                <div className="h-8 animate-pulse rounded-[var(--radius-control)] bg-surface-subtle" />
                <div className="h-24 animate-pulse rounded-[var(--radius-control)] bg-surface-subtle" />
              </div>
            }
          >
            <LazyTaskDetailPanel task={task} onUpdateTask={onUpdateTask} layout="drawer" />
          </Suspense>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
