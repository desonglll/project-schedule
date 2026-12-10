import { ArrowUpToLine, Check, Play } from 'lucide-react';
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
import { TaskQuickOrganizeButton } from './TaskQuickOrganizeButton';
import { TaskRowMenu } from './TaskRowMenu';
import { TaskStatusBadge } from './TaskStatusBadge';

interface TaskRowActionsProps {
  task: ScheduleTask;
  now: Date;
  expanded: boolean;
  editing?: boolean;
  hideActions?: boolean;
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
  expanded,
  editing = false,
  hideActions = false,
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
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const completed = isTaskCompleted(task);
  const queued = isTaskQueued(task);
  const inProgress = task.status === 'in_progress';
  const inReview = task.status === 'in_review';
  const showStatusBadge =
    !completed &&
    (task.status === 'in_progress' || task.status === 'blocked' || task.status === 'in_review');
  const keepBarOpen = menuOpen || organizeOpen || statusOpen;

  const handleToggleInProgress = () => {
    onSetStatus(task.id, inProgress ? 'todo' : 'in_progress');
  };

  // On desktop, float the quick-action pill immediately to the left of the pinned
  // right-side status/deadline badges so hovering NEVER shifts or truncates the title.
  const actionBarVisibilityClass =
    editing || hideActions
      ? 'hidden'
      : keepBarOpen
        ? 'flex md:pointer-events-auto md:opacity-100'
        : 'flex md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:group-focus-within:pointer-events-auto md:group-focus-within:opacity-100';

  return (
    <div className="relative flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 md:flex-nowrap md:justify-end">
      <div
        className={`order-2 shrink-0 items-center gap-0.5 transition-opacity duration-150 md:order-1 md:absolute md:right-full md:top-1/2 md:z-20 md:mr-1.5 md:-translate-y-1/2 md:rounded-[var(--radius-control)] md:border md:border-line/85 md:bg-surface/95 md:px-1 md:py-0.5 md:shadow-[var(--shadow-card)] md:backdrop-blur-xs ${actionBarVisibilityClass}`}
      >
        <TaskQuickOrganizeButton
          task={task}
          onUpdateTask={onUpdateTask}
          onOpenChange={setOrganizeOpen}
        />

        {!completed && inReview && (
          <button
            type="button"
            onClick={() => onSetStatus(task.id, 'done')}
            aria-label={t.board.approveTitle}
            title={t.board.approveTitle}
            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] px-2 text-[var(--text-micro)] font-medium text-done-fg transition-colors hover:bg-done-bg active:scale-[0.96] md:h-6 md:px-1.5"
          >
            <Check className="h-3 w-3 shrink-0" />
            <span>{t.board.approve}</span>
          </button>
        )}

        {!completed && !inProgress && !inReview && (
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
            className="hidden h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] px-2 text-[var(--text-micro)] font-medium text-ink-secondary transition-colors hover:bg-queue-bg hover:text-queue-fg active:scale-[0.96] sm:inline-flex md:h-6 md:px-1.5"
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
          onSetStatus={(nextStatus) => onSetStatus(task.id, nextStatus)}
          onEditTitle={onEditTitle}
          onJumpToFront={() => onJumpToFront(task.id)}
          onReleaseFromQueue={() => onReleaseFromQueue(task.id)}
          onDelete={() => onDeleteTask(task.id)}
          onOpenChange={setMenuOpen}
        />
      </div>

      {/* Status + Deadline: pinned stably to the right edge at all times */}
      <div className="order-1 flex shrink-0 items-center gap-1.5 md:order-2">
        {showStatusBadge && (
          <TaskStatusBadge
            status={task.status}
            onChange={(nextStatus) => onSetStatus(task.id, nextStatus)}
            onOpenChange={setStatusOpen}
          />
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
