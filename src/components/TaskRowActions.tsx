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
  expanded: boolean;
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
  expanded,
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

  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5 md:justify-end">
      <div className="flex flex-wrap items-center gap-1.5">
        {!completed && (
          <button
            type="button"
            onClick={handleToggleInProgress}
            title={inProgress ? t.row.switchToTodo : t.row.switchToInProgress}
            className={`inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] border px-2.5 text-[var(--text-micro)] font-medium transition-all active:scale-[0.97] ${
              inProgress
                ? 'border-progress-line bg-progress-bg text-progress-fg'
                : 'border-line/70 bg-surface-subtle text-ink-secondary hover:border-line hover:bg-surface hover:text-ink-primary md:border-transparent'
            }`}
          >
            {inProgress ? (
              <span className="animate-live-pulse h-1.5 w-1.5 rounded-full bg-progress-fg" />
            ) : (
              <Play className="h-2.5 w-2.5 text-ink-muted" />
            )}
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

      <div className="flex shrink-0 items-center gap-1">
        {!completed && !queued && (
          <button
            type="button"
            onClick={() => onJumpToFront(task.id)}
            title={t.row.jumpTitle}
            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] border border-line/70 bg-surface-subtle px-2 text-[var(--text-micro)] font-medium text-ink-secondary transition-all hover:border-queue-line hover:bg-queue-bg hover:text-queue-fg active:scale-[0.97] md:border-transparent md:group-hover:border-line md:group-hover:bg-surface"
          >
            <ArrowUpToLine className="h-3 w-3" />
            {t.row.jump}
          </button>
        )}

        <button
          type="button"
          onClick={() => onDeleteTask(task.id)}
          aria-label={t.row.deleteAria(task.title)}
          title={t.row.deleteTitle}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted opacity-75 transition-all hover:bg-overdue-bg hover:text-overdue-fg active:scale-[0.95] focus:opacity-100 md:opacity-50 md:group-hover:opacity-100"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={expanded}
          aria-label={expanded ? t.row.collapseDetailsAria : t.row.expandDetailsAria}
          title={expanded ? t.row.collapseDetailsAria : t.row.expandDetailsAria}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] border transition-all active:scale-[0.95] ${
            expanded
              ? 'border-line-strong bg-surface-subtle text-ink-primary'
              : hasRichContent
                ? 'border-line/70 bg-surface-subtle/60 text-ink-secondary hover:border-line-strong hover:bg-surface hover:text-ink-primary'
                : 'border-transparent text-ink-muted opacity-75 hover:border-line hover:bg-surface hover:text-ink-primary md:opacity-55 md:group-hover:opacity-100'
          }`}
        >
          <ChevronDown
            className={`h-4 w-4 transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
          />
        </button>
      </div>
    </div>
  );
}
