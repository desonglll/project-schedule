import { ArrowDown, ArrowUp, ArrowUpToLine, Calendar, Play, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { type DeadlineUrgency, describeDeadline } from '@/domain/deadline';
import {
  isTaskCompleted,
  isTaskQueued,
  type ScheduleTask,
  TASK_STATUS_LABELS,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';

interface TaskRowActionsProps {
  task: ScheduleTask;
  todayIso: string;
  queuedIndex: number;
  queuedCount: number;
  onSetStatus: (taskId: string, status: TaskStatus) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onDeleteTask: (taskId: string) => void;
  onJumpToFront: (taskId: string) => void;
  onReleaseFromQueue: (taskId: string) => void;
  onMoveInQueue: (taskId: string, delta: -1 | 1) => void;
}

const DEADLINE_STYLES: Record<DeadlineUrgency, string> = {
  overdue: 'border-overdue-line bg-overdue-bg text-overdue-fg',
  today: 'border-today-line bg-today-bg text-today-fg',
  soon: 'border-line bg-surface-subtle text-ink-primary',
  upcoming: 'border-line bg-surface-subtle text-ink-secondary',
};

export function TaskRowActions({
  task,
  todayIso,
  queuedIndex,
  queuedCount,
  onSetStatus,
  onUpdateTask,
  onDeleteTask,
  onJumpToFront,
  onReleaseFromQueue,
  onMoveInQueue,
}: TaskRowActionsProps) {
  const [editingDate, setEditingDate] = useState(false);
  const dateInputRef = useRef<HTMLInputElement>(null);

  const completed = isTaskCompleted(task);
  const queued = isTaskQueued(task);
  const inProgress = task.status === 'in_progress';
  const deadlineMeta = describeDeadline(task.deadline, todayIso);

  useEffect(() => {
    if (!editingDate) {
      return;
    }
    const input = dateInputRef.current;
    if (!input) {
      return;
    }
    input.focus();
    try {
      input.showPicker?.();
    } catch {
      // Fallback when browser blocks programmatic showPicker
    }
  }, [editingDate]);

  const handleToggleInProgress = () => {
    onSetStatus(task.id, inProgress ? 'todo' : 'in_progress');
  };

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5 pl-7 sm:pl-0">
      {!completed && (
        <button
          type="button"
          onClick={handleToggleInProgress}
          title={inProgress ? '点击切回待开始' : '点击标记为进行中'}
          className={`inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-pill)] border px-2.5 text-[var(--text-micro)] font-medium transition-all active:scale-[0.97] ${
            inProgress
              ? 'border-progress-line bg-progress-bg text-progress-fg'
              : 'border-transparent bg-surface-subtle text-ink-secondary hover:border-line hover:bg-surface hover:text-ink-primary'
          }`}
        >
          {inProgress ? (
            <span className="animate-live-pulse h-1.5 w-1.5 rounded-full bg-progress-fg" />
          ) : (
            <Play className="h-2.5 w-2.5 text-ink-muted" />
          )}
          {TASK_STATUS_LABELS[task.status]}
        </button>
      )}

      {editingDate ? (
        <input
          ref={dateInputRef}
          type="date"
          value={task.deadline}
          aria-label="修改截止日期"
          onChange={(event) => {
            if (event.target.value) {
              onUpdateTask(task.id, { deadline: event.target.value });
            }
            setEditingDate(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setEditingDate(false);
            }
          }}
          onBlur={() => setEditingDate(false)}
          className="h-7 rounded-[6px] border border-line-strong bg-surface px-2 text-[var(--text-micro)] tabular-nums text-ink-primary focus:outline-none"
        />
      ) : (
        <button
          type="button"
          onClick={() => setEditingDate(true)}
          title={`截止日期：${task.deadline}（点击修改）`}
          className={`inline-flex h-7 items-center gap-1 rounded-[var(--radius-pill)] border px-2.5 text-[var(--text-micro)] tabular-nums transition-colors hover:border-line-strong ${
            completed
              ? 'border-line bg-surface-subtle text-ink-muted'
              : DEADLINE_STYLES[deadlineMeta.urgency]
          }`}
        >
          <Calendar className="h-3 w-3 shrink-0" />
          <span>{deadlineMeta.shortDateLabel}</span>
          {!completed && (
            <span className="hidden opacity-85 md:inline">· {deadlineMeta.relativeLabel}</span>
          )}
        </button>
      )}

      {!completed && !queued && (
        <button
          type="button"
          onClick={() => onJumpToFront(task.id)}
          title="置顶插队到优先队列首位"
          className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] border border-transparent bg-surface-subtle px-2 text-[var(--text-micro)] font-medium text-ink-secondary transition-all hover:border-queue-line hover:bg-queue-bg hover:text-queue-fg active:scale-[0.97] group-hover:border-line group-hover:bg-surface"
        >
          <ArrowUpToLine className="h-3 w-3" />
          插队
        </button>
      )}

      {!completed && queued && (
        <div className="inline-flex items-center gap-1">
          {queuedCount > 1 && (
            <>
              <button
                type="button"
                onClick={() => onMoveInQueue(task.id, -1)}
                disabled={queuedIndex <= 0}
                aria-label="插队顺位上移"
                title="上移一位"
                className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface text-ink-secondary transition-all hover:border-line-strong hover:text-ink-primary active:scale-[0.95] disabled:opacity-35"
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onMoveInQueue(task.id, 1)}
                disabled={queuedIndex >= queuedCount - 1}
                aria-label="插队顺位下移"
                title="下移一位"
                className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface text-ink-secondary transition-all hover:border-line-strong hover:text-ink-primary active:scale-[0.95] disabled:opacity-35"
              >
                <ArrowDown className="h-3 w-3" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onReleaseFromQueue(task.id)}
            title="取消插队，恢复按截止日期自动排序"
            className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] border border-queue-line bg-queue-bg px-2 text-[var(--text-micro)] font-medium text-queue-fg transition-all hover:bg-surface active:scale-[0.97]"
          >
            <RotateCcw className="h-3 w-3" />
            恢复排期
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={() => onDeleteTask(task.id)}
        aria-label={`删除「${task.title}」`}
        title="删除任务（支持撤销）"
        className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] text-ink-muted opacity-55 transition-all hover:bg-overdue-bg hover:text-overdue-fg active:scale-[0.95] group-hover:opacity-100 focus:opacity-100"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
