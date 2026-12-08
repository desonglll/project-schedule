import { ArrowUpToLine, ChevronDown, Play, Trash2 } from 'lucide-react';
import {
  isTaskCompleted,
  isTaskQueued,
  type ScheduleTask,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { DeadlinePicker } from './DeadlinePicker';

interface TaskRowActionsProps {
  task: ScheduleTask;
  now: Date;
  selected: boolean;
  expanded: boolean;
  editing?: boolean;
  hasRichContent: boolean;
  onToggleExpand: () => void;
  onSetStatus: (taskId: string, status: TaskStatus) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onDeleteTask: (taskId: string) => void;
  onJumpToFront: (taskId: string) => void;
}

export function TaskRowActions({
  task,
  now,
  selected,
  expanded,
  editing = false,
  hasRichContent,
  onToggleExpand,
  onSetStatus,
  onUpdateTask,
  onDeleteTask,
  onJumpToFront,
}: TaskRowActionsProps) {
  const { t } = useI18n();
  const completed = isTaskCompleted(task);
  const queued = isTaskQueued(task);
  const inProgress = task.status === 'in_progress';

  const handleToggleInProgress = () => {
    onSetStatus(task.id, inProgress ? 'todo' : 'in_progress');
  };

  const actionBarVisibilityClass = editing
    ? 'md:pointer-events-none md:opacity-0'
    : expanded || selected
      ? 'md:pointer-events-auto md:opacity-100'
      : 'md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:focus-within:pointer-events-auto md:focus-within:opacity-100';

  return (
    <div className="relative flex items-center justify-between gap-2 md:justify-end">
      {/* Desktop: pure opacity fade-in to the left of status/date — 0px horizontal shift */}
      <div
        className={`order-2 flex shrink-0 items-center gap-0.5 md:absolute md:right-full md:top-1/2 md:order-1 md:mr-2 md:-translate-y-1/2 md:rounded-[var(--radius-control)] md:bg-surface/95 md:px-1 md:py-0.5 md:shadow-[0_0_0_1px_var(--color-line)] md:backdrop-blur-sm md:transition-opacity md:duration-150 ${actionBarVisibilityClass}`}
      >
        {!completed && !inProgress && (
          <button
            type="button"
            onClick={handleToggleInProgress}
            aria-label={t.row.switchToInProgress}
            title={`${t.row.switchToInProgress} (S)`}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-progress-bg/85 hover:text-progress-fg active:scale-[0.95] md:h-6 md:w-6"
          >
            <Play className="h-3 w-3" />
          </button>
        )}

        {!completed && !queued && (
          <button
            type="button"
            onClick={() => onJumpToFront(task.id)}
            aria-label={t.row.jump}
            title={`${t.row.jumpTitle} (P)`}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-queue-bg hover:text-queue-fg active:scale-[0.95] md:h-6 md:w-6"
          >
            <ArrowUpToLine className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={expanded}
          aria-label={expanded ? t.row.collapseDetailsAria : t.row.expandDetailsAria}
          title={`${expanded ? t.row.collapseDetailsAria : t.row.expandDetailsAria} (↵)`}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] transition-colors active:scale-[0.95] md:h-6 md:w-6 ${
            expanded
              ? 'bg-surface-hover text-ink-primary'
              : hasRichContent
                ? 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
                : 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
          }`}
        >
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
          />
        </button>

        <button
          type="button"
          onClick={() => onDeleteTask(task.id)}
          aria-label={t.row.deleteAria(task.title)}
          title={`${t.row.deleteTitle} (⌫)`}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-overdue-bg hover:text-overdue-fg active:scale-[0.95] md:h-6 md:w-6"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Status + Deadline: pinned stably to the right edge at all times */}
      <div className="order-1 flex items-center gap-1.5 md:order-2">
        {!completed && inProgress && (
          <button
            type="button"
            onClick={handleToggleInProgress}
            title={`${t.row.switchToTodo} (S)`}
            className="inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] bg-progress-bg/90 px-2 text-[var(--text-micro)] font-medium text-progress-fg transition-colors hover:bg-progress-bg active:scale-[0.97]"
          >
            <span className="animate-live-pulse h-1.5 w-1.5 rounded-full bg-progress-fg" />
            {t.status[task.status]}
          </button>
        )}

        <DeadlinePicker
          value={task.deadline}
          now={now}
          completed={completed}
          variant="badge"
          align="right"
          onChange={(nextDeadline) => onUpdateTask(task.id, { deadline: nextDeadline })}
        />
      </div>
    </div>
  );
}
