import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  Calendar,
  Check,
  GripVertical,
  Pencil,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { type DeadlineUrgency, describeDeadline } from '@/domain/deadline';
import {
  isTaskCompleted,
  isTaskQueued,
  type ScheduleTask,
  TASK_STATUS_LABELS,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';

interface TaskRowProps {
  task: ScheduleTask;
  todayIso: string;
  queuedIndex?: number;
  queuedCount?: number;
  sortable?: boolean;
  onToggleComplete: (taskId: string) => void;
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

export function TaskRow({
  task,
  todayIso,
  queuedIndex = -1,
  queuedCount = 0,
  sortable = false,
  onToggleComplete,
  onSetStatus,
  onUpdateTask,
  onDeleteTask,
  onJumpToFront,
  onReleaseFromQueue,
  onMoveInQueue,
}: TaskRowProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);
  const [editingDate, setEditingDate] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);

  const completed = isTaskCompleted(task);
  const queued = isTaskQueued(task);
  const deadlineMeta = describeDeadline(task.deadline, todayIso);

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: !sortable || completed,
  });

  const sortableStyle = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  useEffect(() => {
    setDraftTitle(task.title);
  }, [task.title]);

  useEffect(() => {
    if (editingTitle) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [editingTitle]);

  useEffect(() => {
    if (editingDate) {
      dateInputRef.current?.focus();
    }
  }, [editingDate]);

  const commitTitle = () => {
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== task.title) {
      onUpdateTask(task.id, { title: trimmed });
    } else {
      setDraftTitle(task.title);
    }
    setEditingTitle(false);
  };

  const handleTitleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      commitTitle();
    } else if (event.key === 'Escape') {
      setDraftTitle(task.title);
      setEditingTitle(false);
    }
  };

  const handleToggleInProgress = () => {
    if (task.status === 'in_progress') {
      onSetStatus(task.id, 'todo');
    } else {
      onSetStatus(task.id, 'in_progress');
    }
  };

  return (
    <li
      ref={setNodeRef}
      style={sortableStyle}
      className={`group flex flex-col gap-2.5 px-3.5 py-3 transition-colors sm:flex-row sm:items-center sm:justify-between ${
        isDragging
          ? 'relative z-10 rounded-[var(--radius-control)] border border-line-strong bg-surface shadow-[var(--shadow-floating)]'
          : 'hover:bg-surface-hover/70'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
        {sortable && !completed && (
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label="拖拽调整任务顺位"
            className="mt-0.5 cursor-grab touch-none rounded p-0.5 text-ink-muted opacity-55 transition-opacity hover:text-ink-primary group-hover:opacity-100 active:cursor-grabbing sm:mt-0"
          >
            <GripVertical className="h-4 w-4" />
          </button>
        )}

        <label className="relative mt-0.5 inline-flex shrink-0 cursor-pointer items-center justify-center sm:mt-0">
          <input
            type="checkbox"
            checked={completed}
            onChange={() => onToggleComplete(task.id)}
            aria-label={
              completed ? `将「${task.title}」标记为未完成` : `将「${task.title}」标记为已完成`
            }
            className="peer sr-only"
          />
          <span
            className={`flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-progress-fg ${
              completed
                ? 'border-done-fg bg-done-fg text-white'
                : 'border-line-strong bg-surface hover:border-ink-primary'
            }`}
          >
            {completed && <Check className="h-3 w-3 stroke-[2.75]" />}
          </span>
        </label>

        {queued && (
          <span
            title="当前处于插队优先顺位"
            className="inline-flex shrink-0 items-center rounded-[var(--radius-pill)] border border-queue-line bg-queue-bg px-1.5 py-0.5 text-[var(--text-micro)] font-semibold tabular-nums text-queue-fg"
          >
            #{queuedIndex + 1}
          </span>
        )}

        <div className="min-w-0 flex-1">
          {editingTitle ? (
            <input
              ref={titleInputRef}
              type="text"
              value={draftTitle}
              onChange={(event) => setDraftTitle(event.target.value)}
              onBlur={commitTitle}
              onKeyDown={handleTitleKeyDown}
              aria-label="编辑任务标题"
              className="h-7 w-full rounded-[6px] border border-line-strong bg-surface px-2 text-[var(--text-body)] text-ink-primary focus:outline-none"
            />
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onDoubleClick={() => setEditingTitle(true)}
                title="双击可编辑标题"
                className={`truncate text-left text-[var(--text-body)] leading-snug ${
                  completed ? 'text-ink-muted line-through' : 'font-medium text-ink-primary'
                }`}
              >
                {task.title}
              </button>
              {!completed && (
                <button
                  type="button"
                  onClick={() => setEditingTitle(true)}
                  aria-label={`编辑「${task.title}」`}
                  className="rounded p-1 text-ink-muted opacity-0 transition-opacity hover:bg-surface hover:text-ink-primary group-hover:opacity-100 focus:opacity-100"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-1.5 pl-7 sm:pl-0">
        {!completed && (
          <button
            type="button"
            onClick={handleToggleInProgress}
            title={task.status === 'in_progress' ? '切换为待开始' : '标记为进行中'}
            className={`inline-flex h-7 items-center gap-1 rounded-[var(--radius-pill)] border px-2.5 text-[var(--text-micro)] font-medium transition-colors ${
              task.status === 'in_progress'
                ? 'border-progress-line bg-progress-bg text-progress-fg'
                : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink-primary'
            }`}
          >
            <Play
              className={`h-2.5 w-2.5 ${
                task.status === 'in_progress' ? 'fill-progress-fg text-progress-fg' : ''
              }`}
            />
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
            onBlur={() => setEditingDate(false)}
            className="h-7 rounded-[6px] border border-line-strong bg-surface px-2 text-[var(--text-micro)] text-ink-primary focus:outline-none"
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
            title="置顶插队到最前"
            className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface px-2 text-[var(--text-micro)] font-medium text-ink-secondary transition-colors hover:border-queue-line hover:bg-queue-bg hover:text-queue-fg"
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
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onMoveInQueue(task.id, 1)}
                  disabled={queuedIndex >= queuedCount - 1}
                  aria-label="插队顺位下移"
                  title="下移一位"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => onReleaseFromQueue(task.id)}
              title="取消插队，恢复按截止日期自动排序"
              className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] border border-queue-line bg-queue-bg px-2 text-[var(--text-micro)] font-medium text-queue-fg transition-colors hover:bg-surface"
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
          title="删除任务"
          className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] text-ink-muted opacity-70 transition-colors hover:bg-overdue-bg hover:text-overdue-fg group-hover:opacity-100"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  );
}
