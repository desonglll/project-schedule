import { type DraggableAttributes, useDraggable, useDroppable } from '@dnd-kit/core';
import type { SyntheticListenerMap } from '@dnd-kit/core/dist/hooks/utilities';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CheckSquare, FileText, GripVertical, Paperclip, Pencil } from 'lucide-react';
import {
  type CSSProperties,
  type KeyboardEvent,
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  getSubtaskProgress,
  isTaskCompleted,
  isTaskQueued,
  type ScheduleTask,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { QueueRankBadge } from './QueueRankBadge';
import { TaskRowActions } from './TaskRowActions';

const LazyTaskDetailPanel = lazy(() =>
  import('./TaskDetailPanel').then((mod) => ({ default: mod.TaskDetailPanel })),
);

export interface TaskRowProps {
  task: ScheduleTask;
  now: Date;
  queuedIndex?: number;
  queuedCount?: number;
  dragMode?: 'none' | 'sortable' | 'draggable';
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

interface DragBindings {
  setRef?: (node: HTMLLIElement | null) => void;
  style?: CSSProperties;
  isDragging?: boolean;
  attributes?: DraggableAttributes;
  listeners?: SyntheticListenerMap;
}

export const TaskRow = memo(function TaskRow(props: TaskRowProps) {
  const completed = isTaskCompleted(props.task);
  if (completed || props.dragMode === 'none' || !props.dragMode) {
    return <TaskRowBody {...props} />;
  }
  if (props.dragMode === 'sortable') {
    return <SortableTaskRow {...props} />;
  }
  return <DraggableTaskRow {...props} />;
});

function SortableTaskRow(props: TaskRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.task.id,
  });

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    willChange: transform ? 'transform' : undefined,
  };

  return (
    <TaskRowBody
      {...props}
      drag={{ setRef: setNodeRef, style, isDragging, attributes, listeners }}
    />
  );
}

function DraggableTaskRow(props: TaskRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: props.task.id,
  });
  const { setNodeRef: setDropRef } = useDroppable({
    id: props.task.id,
  });

  const setRef = useCallback(
    (node: HTMLLIElement | null) => {
      setDragRef(node);
      setDropRef(node);
    },
    [setDragRef, setDropRef],
  );

  return <TaskRowBody {...props} drag={{ setRef, isDragging, attributes, listeners }} />;
}

function TaskRowBody({
  task,
  now,
  queuedIndex = -1,
  queuedCount = 0,
  isHighlighted = false,
  highlightSeq = 0,
  drag,
  onToggleComplete,
  onSetStatus,
  onUpdateTask,
  onDeleteTask,
  onJumpToFront,
  onReleaseFromQueue,
  onMoveInQueue,
}: TaskRowProps & { drag?: DragBindings }) {
  const { t } = useI18n();
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);
  const [expanded, setExpanded] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const completed = isTaskCompleted(task);
  const queued = isTaskQueued(task);
  const inProgress = task.status === 'in_progress';
  const isDragging = drag?.isDragging ?? false;
  const hasDetails = Boolean(task.details?.trim());
  const attachmentCount = task.attachments?.length ?? 0;
  const subtaskProgress = getSubtaskProgress(task);
  const hasRichContent = hasDetails || attachmentCount > 0 || subtaskProgress.total > 0;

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
      ref={drag?.setRef}
      style={drag?.style}
      className={`group relative flex flex-col px-3.5 py-3 ${
        isDragging
          ? 'bg-surface-subtle/90 opacity-30'
          : queued && !completed
            ? 'bg-queue-bg/20 transition-colors hover:bg-queue-bg/40'
            : 'transition-colors hover:bg-surface-hover/70'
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

      <div className="relative flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <div className="relative flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
          {drag && (
            <button
              type="button"
              {...drag.attributes}
              {...drag.listeners}
              aria-label={t.row.dragAria}
              title={t.row.dragTitle}
              className="mt-0.5 cursor-grab touch-none rounded p-0.5 text-ink-muted opacity-45 transition-opacity hover:text-ink-primary group-hover:opacity-100 active:cursor-grabbing sm:mt-0"
            >
              <GripVertical className="h-4 w-4" />
            </button>
          )}

          <label className="relative -m-1 mt-0 inline-flex shrink-0 cursor-pointer items-center justify-center p-1 sm:m-0 sm:p-0">
            <input
              type="checkbox"
              checked={completed}
              onChange={() => onToggleComplete(task.id)}
              aria-label={
                completed ? t.row.markUndoneAria(task.title) : t.row.markDoneAria(task.title)
              }
              className="peer sr-only"
            />
            <span
              className={`flex h-5 w-5 items-center justify-center rounded-[6px] border transition-colors duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-progress-fg active:scale-90 sm:h-[18px] sm:w-[18px] sm:rounded-[5px] ${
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
                aria-label={t.row.editTitleAria}
                className="h-8 w-full rounded-[6px] border border-line-strong bg-surface px-2 text-base text-ink-primary focus:outline-none sm:h-7 sm:text-[var(--text-body)]"
              />
            ) : (
              <div className="flex items-start gap-1.5 sm:items-center">
                <button
                  type="button"
                  onDoubleClick={() => setEditingTitle(true)}
                  title={t.row.doubleClickToEdit}
                  className={`line-clamp-2 cursor-text break-words text-left text-[var(--text-body)] leading-snug transition-colors sm:line-clamp-none sm:truncate ${
                    completed ? 'text-ink-muted line-through' : 'font-medium text-ink-primary'
                  }`}
                >
                  {task.title}
                </button>
                {hasRichContent && (
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => !prev)}
                    title={t.row.hasDetailsTitle}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] border px-1.5 py-0.5 text-[10px] transition-colors ${
                      subtaskProgress.total > 0 &&
                      subtaskProgress.completed === subtaskProgress.total
                        ? 'border-done-fg/30 bg-done-fg/10 text-done-fg'
                        : 'border-line bg-surface-subtle text-ink-muted hover:border-line-strong hover:text-ink-primary'
                    }`}
                  >
                    {subtaskProgress.total > 0 && (
                      <span className="inline-flex items-center gap-0.5 tabular-nums">
                        <CheckSquare className="h-2.5 w-2.5" />
                        {subtaskProgress.completed}/{subtaskProgress.total}
                      </span>
                    )}
                    {hasDetails && <FileText className="h-2.5 w-2.5" />}
                    {attachmentCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 tabular-nums">
                        <Paperclip className="h-2.5 w-2.5" />
                        {attachmentCount}
                      </span>
                    )}
                  </button>
                )}
                {!completed && (
                  <button
                    type="button"
                    onClick={() => setEditingTitle(true)}
                    aria-label={t.row.editButtonAria(task.title)}
                    title={t.row.editTitleTooltip}
                    className="shrink-0 rounded p-1 text-ink-muted opacity-70 transition-opacity hover:bg-surface hover:text-ink-primary focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <Pencil className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="relative shrink-0">
          <TaskRowActions
            task={task}
            now={now}
            expanded={expanded}
            hasRichContent={hasRichContent}
            onToggleExpand={() => setExpanded((prev) => !prev)}
            onSetStatus={onSetStatus}
            onUpdateTask={onUpdateTask}
            onDeleteTask={onDeleteTask}
            onJumpToFront={onJumpToFront}
          />
        </div>
      </div>

      {expanded && (
        <Suspense
          fallback={
            <div className="mt-2.5 pl-6 sm:pl-[46px]">
              <div className="h-16 animate-pulse border-l-2 border-line/80 pl-3.5" />
            </div>
          }
        >
          <LazyTaskDetailPanel task={task} onUpdateTask={onUpdateTask} />
        </Suspense>
      )}
    </li>
  );
}
