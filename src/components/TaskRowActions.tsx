import { ArrowUpToLine, Play } from 'lucide-react';
import { useState } from 'react';
import {
  isTaskCompleted,
  isTaskQueued,
  type ScheduleTask,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { DeadlinePicker } from './DeadlinePicker';
import { TaskRowMenu } from './TaskRowMenu';

interface TaskRowActionsProps {
  task: ScheduleTask;
  now: Date;
  selected: boolean;
  expanded: boolean;
  editing?: boolean;
  onToggleExpand: () => void;
  onEditTitle: () => void;
  onSetStatus: (taskId: string, status: TaskStatus) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onDeleteTask: (taskId: string) => void;
  onJumpToFront: (taskId: string) => void;
  onReleaseFromQueue: (taskId: string) => void;
}

export function TaskRowActions({
  task,
  now,
  selected,
  expanded,
  editing = false,
  onToggleExpand,
  onEditTitle,
  onSetStatus,
  onUpdateTask,
  onDeleteTask,
  onJumpToFront,
  onReleaseFromQueue,
}: TaskRowActionsProps) {
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const completed = isTaskCompleted(task);
  const queued = isTaskQueued(task);
  const inProgress = task.status === 'in_progress';

  const handleToggleInProgress = () => {
    onSetStatus(task.id, inProgress ? 'todo' : 'in_progress');
  };

  const actionBarVisibilityClass = editing
    ? 'md:pointer-events-none md:opacity-0'
    : expanded || selected || menuOpen
      ? 'md:pointer-events-auto md:opacity-100'
      : 'md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:focus-within:pointer-events-auto md:focus-within:opacity-100';

  return (
    <div className="relative flex items-center justify-between gap-2 md:justify-end">
      {/* Desktop: clean labeled Start + Jump + More menu fading in left of date — 0px shift */}
      <div
        className={`order-2 flex shrink-0 items-center gap-0.5 md:absolute md:right-full md:top-1/2 md:order-1 md:mr-2 md:w-max md:-translate-y-1/2 md:whitespace-nowrap md:rounded-[var(--radius-control)] md:bg-surface/95 md:px-1 md:py-0.5 md:shadow-[0_0_0_1px_var(--color-line)] md:backdrop-blur-sm md:transition-opacity md:duration-150 ${actionBarVisibilityClass}`}
      >
        {!completed && !inProgress && (
          <button
            type="button"
            onClick={handleToggleInProgress}
            aria-label={t.row.switchToInProgress}
            title={`${t.row.switchToInProgress} (S)`}
            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] px-2 text-[var(--text-micro)] font-medium text-ink-secondary transition-colors hover:bg-progress-bg/90 hover:text-progress-fg active:scale-[0.96] md:h-6 md:px-1.5"
          >
            <Play className="h-3 w-3 shrink-0" />
            <span>{t.row.start}</span>
          </button>
        )}

        {!completed && !queued && (
          <button
            type="button"
            onClick={() => onJumpToFront(task.id)}
            aria-label={t.row.jump}
            title={`${t.row.jumpTitle} (P)`}
            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] px-2 text-[var(--text-micro)] font-medium text-ink-secondary transition-colors hover:bg-queue-bg hover:text-queue-fg active:scale-[0.96] md:h-6 md:px-1.5"
          >
            <ArrowUpToLine className="h-3 w-3 shrink-0" />
            <span>{t.row.jump}</span>
          </button>
        )}

        <TaskRowMenu
          task={task}
          expanded={expanded}
          onToggleExpand={onToggleExpand}
          onToggleInProgress={handleToggleInProgress}
          onEditTitle={onEditTitle}
          onJumpToFront={() => onJumpToFront(task.id)}
          onReleaseFromQueue={() => onReleaseFromQueue(task.id)}
          onDelete={() => onDeleteTask(task.id)}
          onOpenChange={setMenuOpen}
        />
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
