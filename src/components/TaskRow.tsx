import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Pencil } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  isTaskCompleted,
  isTaskQueued,
  type ScheduleTask,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { QueueRankBadge } from './QueueRankBadge';
import { TaskRowActions } from './TaskRowActions';

interface TaskRowProps {
  task: ScheduleTask;
  todayIso: string;
  queuedIndex?: number;
  queuedCount?: number;
  sortable?: boolean;
  isHighlighted?: boolean;
  highlightSeq?: number;
  onToggleComplete: (taskId: string) => void;
  onSetStatus: (taskId: string, status: TaskStatus) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onDeleteTask: (taskId: string) => void;
  onJumpToFront: (taskId: string) => void;
  onReleaseFromQueue: (taskId: string) => void;
  onMoveInQueue: (taskId: string, delta: -1 | 1) => void;
}

export function TaskRow({
  task,
  todayIso,
  queuedIndex = -1,
  queuedCount = 0,
  sortable = false,
  isHighlighted = false,
  highlightSeq = 0,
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
  const titleInputRef = useRef<HTMLInputElement>(null);

  const completed = isTaskCompleted(task);
  const queued = isTaskQueued(task);
  const inProgress = task.status === 'in_progress';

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

  const accentBarClass = !completed
    ? inProgress
      ? 'bg-progress-fg/80'
      : queued
        ? 'bg-queue-fg/55'
        : null
    : null;

  return (
    <li
      ref={setNodeRef}
      style={sortableStyle}
      className={`animate-row-enter group relative flex flex-col gap-2.5 px-3.5 py-3 transition-colors sm:flex-row sm:items-center sm:justify-between ${
        isDragging
          ? 'bg-surface-subtle/90 opacity-30'
          : queued && !completed
            ? 'bg-queue-bg/20 hover:bg-queue-bg/40'
            : 'hover:bg-surface-hover/70'
      }`}
    >
      {isHighlighted && (
        <span
          key={highlightSeq}
          aria-hidden="true"
          className="animate-row-highlight pointer-events-none absolute inset-0"
        />
      )}

      {accentBarClass && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full ${accentBarClass}`}
        />
      )}

      <div className="relative flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
        {sortable && !completed && (
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label="拖拽调整任务顺位"
            title="拖拽可插队、调整顺位或恢复排期"
            className="mt-0.5 cursor-grab touch-none rounded p-0.5 text-ink-muted opacity-40 transition-opacity hover:text-ink-primary group-hover:opacity-100 active:cursor-grabbing sm:mt-0"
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
            className={`flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border transition-all duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-progress-fg active:scale-90 ${
              completed
                ? 'animate-check-pop border-done-fg bg-done-fg text-white'
                : 'border-line-strong bg-surface hover:border-ink-primary'
            }`}
          >
            {completed && (
              <svg viewBox="0 0 12 12" fill="none" aria-hidden="true" className="h-3 w-3">
                <path
                  d="M2.5 6.2L5 8.7L9.5 3.6"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="animate-check-draw"
                />
              </svg>
            )}
          </span>
        </label>

        {queued && (
          <QueueRankBadge
            rank={queuedIndex}
            totalQueued={queuedCount}
            onJumpToFront={() => onJumpToFront(task.id)}
            onMoveUp={() => onMoveInQueue(task.id, -1)}
            onMoveDown={() => onMoveInQueue(task.id, 1)}
            onRelease={() => onReleaseFromQueue(task.id)}
          />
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
                className={`cursor-text truncate text-left text-[var(--text-body)] leading-snug transition-colors ${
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
                  title="编辑标题"
                  className="rounded p-1 text-ink-muted opacity-0 transition-opacity hover:bg-surface hover:text-ink-primary group-hover:opacity-100 focus:opacity-100"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="relative">
        <TaskRowActions
          task={task}
          todayIso={todayIso}
          onSetStatus={onSetStatus}
          onUpdateTask={onUpdateTask}
          onDeleteTask={onDeleteTask}
          onJumpToFront={onJumpToFront}
        />
      </div>
    </li>
  );
}
