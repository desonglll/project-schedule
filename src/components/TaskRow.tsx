import { type DraggableAttributes, useDraggable, useDroppable } from '@dnd-kit/core';
import type { SyntheticListenerMap } from '@dnd-kit/core/dist/hooks/utilities';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  CheckSquare,
  ClipboardList,
  FileText,
  GripVertical,
  Paperclip,
  Pencil,
} from 'lucide-react';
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
import { useLongPressMultiSelect } from '@/hooks/useLongPressMultiSelect';
import { useI18n } from '@/i18n/useI18n';
import { useTaskStore } from '@/store/useTaskStore';
import { openTaskContextMenu } from '@/utils/openEntityContextMenu';
import { QueueRankBadge } from './QueueRankBadge';
import { TaskRowActions } from './TaskRowActions';
import { TaskScopePrefixBadge } from './TaskScopePrefixBadge';
import { getStatusVisual } from './TaskStatusBadge';

const LazyTaskDetailPanel = lazy(() =>
  import('./TaskDetailPanel').then((mod) => ({ default: mod.TaskDetailPanel })),
);

export interface TaskRowProps {
  task: ScheduleTask;
  childTasks?: readonly ScheduleTask[];
  now: Date;
  queuedIndex?: number;
  queuedCount?: number;
  dragMode?: 'none' | 'sortable' | 'draggable';
  hideWorkItemBadge?: boolean;
  multiSelectMode?: boolean;
  isMultiSelected?: boolean;
  multiSelectedIds?: ReadonlySet<string>;
  isHighlighted?: boolean;
  highlightSeq?: number;
  isSelected?: boolean;
  isExpanded?: boolean;
  renameRequestSeq?: number;
  onSelect: () => void;
  onToggleMultiSelect?: (taskId: string, shiftKey: boolean) => void;
  onToggleExpand: () => void;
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
  if (completed || props.multiSelectMode || props.dragMode === 'none' || !props.dragMode) {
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
  childTasks,
  now,
  queuedIndex = -1,
  queuedCount = 0,
  hideWorkItemBadge = false,
  multiSelectMode = false,
  isMultiSelected = false,
  multiSelectedIds,
  isHighlighted = false,
  highlightSeq = 0,
  isSelected = false,
  isExpanded = false,
  renameRequestSeq,
  drag,
  onSelect,
  onToggleMultiSelect,
  onToggleExpand,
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
  const titleInputRef = useRef<HTMLInputElement>(null);
  const rowElRef = useRef<HTMLLIElement | null>(null);
  const lastRenameSeqRef = useRef<number | undefined>(renameRequestSeq);
  const handledMouseDownToggleRef = useRef(false);

  const { isPressing, shouldSuppressClick, touchHandlers } = useLongPressMultiSelect({
    enabled: Boolean(onToggleMultiSelect) && !multiSelectMode && !editingTitle,
    onLongPress: () => {
      onToggleMultiSelect?.(task.id, false);
    },
  });

  const fallbackAllTasks = useTaskStore((state) => (childTasks ? undefined : state.tasks));
  const completed = isTaskCompleted(task);
  const queued = isTaskQueued(task);
  const inProgress = task.status === 'in_progress';
  const isDragging = drag?.isDragging ?? false;
  const hasDetails = Boolean(task.details?.trim());
  const hasPlan = Boolean(task.plan?.trim());
  const attachmentCount = task.attachments?.length ?? 0;
  const subtaskProgress = getSubtaskProgress(task, childTasks ?? fallbackAllTasks);
  const hasRichContent = hasDetails || hasPlan || attachmentCount > 0 || subtaskProgress.total > 0;

  const setCombinedRef = useCallback(
    (node: HTMLLIElement | null) => {
      rowElRef.current = node;
      drag?.setRef?.(node);
    },
    [drag],
  );

  useEffect(() => {
    setDraftTitle(task.title);
  }, [task.title]);

  useEffect(() => {
    if (renameRequestSeq !== undefined && renameRequestSeq !== lastRenameSeqRef.current) {
      lastRenameSeqRef.current = renameRequestSeq;
      if (!completed) {
        setEditingTitle(true);
      }
    }
  }, [completed, renameRequestSeq]);

  useEffect(() => {
    if (isSelected) {
      rowElRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [isSelected]);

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

  const showStatusBar =
    !completed &&
    (task.status === 'in_progress' || task.status === 'blocked' || task.status === 'in_review');
  const statusBarClass = getStatusVisual(task.status).barClass;

  return (
    <li
      ref={setCombinedRef}
      style={drag?.style}
      data-task-card-id={task.id}
      data-selected={isSelected ? 'true' : undefined}
      {...touchHandlers}
      onContextMenu={(event) => {
        if (shouldSuppressClick()) {
          event.preventDefault();
          return;
        }
        openTaskContextMenu(event, {
          task,
          isExpanded,
          multiSelectedIds,
          onToggleExpand,
          onDelete: () => onDeleteTask(task.id),
        });
      }}
      onMouseDown={(event) => {
        if (!multiSelectMode && !isSelected) {
          onSelect();
        }
        handledMouseDownToggleRef.current = false;
        if (event.button !== 0 || !onToggleMultiSelect) return;
        const targetEl = event.target as HTMLElement | null;
        if (multiSelectMode) {
          if (event.shiftKey) event.preventDefault();
          if (!targetEl?.closest('button, input, a, label')) {
            handledMouseDownToggleRef.current = true;
            onToggleMultiSelect(task.id, event.shiftKey);
          }
        } else if (event.metaKey || event.ctrlKey || event.shiftKey) {
          if (!targetEl?.closest('input, textarea')) {
            event.preventDefault();
            handledMouseDownToggleRef.current = true;
            onToggleMultiSelect(task.id, event.shiftKey);
          }
        }
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (multiSelectMode) {
            onToggleMultiSelect?.(task.id, event.shiftKey);
          } else {
            onToggleExpand();
          }
        }
      }}
      onClick={(event) => {
        if (editingTitle) return;
        if (shouldSuppressClick()) {
          event.preventDefault();
          return;
        }
        if (handledMouseDownToggleRef.current) {
          handledMouseDownToggleRef.current = false;
          return;
        }
        const targetEl = event.target as HTMLElement | null;
        if (
          targetEl?.closest(
            'button, input, textarea, a, label, [role="menu"], [role="dialog"], [data-task-detail-panel="true"]',
          )
        ) {
          return;
        }
        if (multiSelectMode) {
          onToggleMultiSelect?.(task.id, event.shiftKey);
          return;
        }
        if (event.metaKey || event.ctrlKey || event.shiftKey) {
          return;
        }
        onToggleExpand();
      }}
      className={`group relative flex flex-col px-3.5 py-3 transition-[background-color,transform] duration-150 md:pl-5 md:pr-4 ${
        editingTitle ? '' : 'touch-no-callout'
      } ${multiSelectMode ? 'cursor-pointer select-none' : 'cursor-pointer'} ${
        isPressing ? 'scale-[0.99] bg-progress-bg/25' : ''
      } ${
        isDragging
          ? 'bg-surface-subtle/90 opacity-30'
          : isMultiSelected
            ? 'bg-progress-bg/45'
            : isExpanded
              ? 'bg-surface-subtle/45'
              : isSelected
                ? 'bg-surface-hover/55'
                : 'hover:bg-surface-hover/55'
      }`}
    >
      {isHighlighted && (
        <span
          key={highlightSeq}
          aria-hidden="true"
          className="animate-row-highlight pointer-events-none absolute inset-0"
        />
      )}

      {isMultiSelected ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-[15px] h-5 w-[3px] rounded-r-full bg-accent"
        />
      ) : showStatusBar ? (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-0 top-[15px] h-5 w-[2.5px] rounded-r-full ${statusBarClass}`}
        />
      ) : (
        isSelected && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-[15px] h-5 w-[2px] rounded-r-full bg-ink-primary/45"
          />
        )
      )}

      <div className="relative flex flex-col gap-2 md:min-h-[26px] md:flex-row md:items-center md:justify-between md:gap-3">
        <div className="relative flex min-w-0 flex-1 items-start gap-2.5 md:items-center md:gap-3">
          {drag && !multiSelectMode && (
            <button
              type="button"
              data-drag-handle="true"
              {...drag.attributes}
              {...drag.listeners}
              aria-label={t.row.dragAria}
              title={t.row.dragTitle}
              className="mt-1 inline-flex cursor-grab touch-none rounded p-0.5 text-ink-muted/60 transition-opacity hover:text-ink-primary focus:opacity-100 active:cursor-grabbing md:absolute md:-left-[22px] md:top-[4px] md:mt-0 md:text-ink-muted md:opacity-0 md:group-hover:opacity-60"
            >
              <GripVertical className="h-3.5 w-3.5 md:h-3 md:w-3" />
            </button>
          )}

          {multiSelectMode ? (
            <button
              type="button"
              aria-pressed={isMultiSelected}
              aria-label={task.title}
              onClick={(event) => {
                event.stopPropagation();
                if (shouldSuppressClick()) {
                  event.preventDefault();
                  return;
                }
                if (handledMouseDownToggleRef.current) {
                  handledMouseDownToggleRef.current = false;
                  return;
                }
                onToggleMultiSelect?.(task.id, event.shiftKey);
              }}
              className={`mt-0.5 flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-[5px] border transition-all duration-150 md:mt-0 sm:h-[18px] sm:w-[18px] ${
                isMultiSelected
                  ? 'border-accent bg-accent text-accent-fg'
                  : 'border-line-strong bg-surface hover:border-ink-secondary'
              }`}
            >
              {isMultiSelected && (
                <svg viewBox="0 0 12 12" fill="none" aria-hidden="true" className="h-3 w-3">
                  <path
                    d="M2.5 6.2L5 8.7L9.5 3.6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </button>
          ) : (
            <label className="relative -m-1 mt-0.5 inline-flex shrink-0 cursor-pointer items-center justify-center p-1 md:m-0 md:p-0">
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
                className={`flex h-[19px] w-[19px] items-center justify-center rounded-[var(--radius-checkbox)] border transition-all duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-progress-fg active:scale-90 sm:h-[18px] sm:w-[18px] ${
                  completed
                    ? 'animate-check-pop border-done-fg bg-done-fg text-on-semantic'
                    : inProgress
                      ? 'border-progress-fg/75 bg-progress-bg/50 hover:border-progress-fg'
                      : 'border-line-strong bg-surface hover:border-ink-secondary'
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
          )}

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
              <div className="flex min-h-[26px] items-center">
                <input
                  ref={titleInputRef}
                  type="text"
                  value={draftTitle}
                  onChange={(event) => setDraftTitle(event.target.value)}
                  onBlur={commitTitle}
                  onKeyDown={handleTitleKeyDown}
                  aria-label={t.row.editTitleAria}
                  className="h-[26px] w-full border-0 bg-transparent p-0 text-[var(--text-body)] font-[450] leading-[26px] text-ink-primary shadow-[inset_0_-1.5px_0_var(--color-accent)] focus:outline-none"
                />
              </div>
            ) : (
              <div className="flex min-w-0 flex-col gap-1 md:min-h-[26px] md:flex-row md:items-center md:gap-1.5">
                <TaskScopePrefixBadge
                  task={task}
                  hideWorkItemBadge={hideWorkItemBadge}
                  disabled={multiSelectMode}
                  onUpdateTask={onUpdateTask}
                />
                <div className="flex min-w-0 items-start gap-1.5 md:flex-1 md:items-center">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      if (shouldSuppressClick()) {
                        event.preventDefault();
                        return;
                      }
                      if (handledMouseDownToggleRef.current) {
                        handledMouseDownToggleRef.current = false;
                        return;
                      }
                      if (multiSelectMode) {
                        onToggleMultiSelect?.(task.id, event.shiftKey);
                        return;
                      }
                      if (event.metaKey || event.ctrlKey || event.shiftKey) {
                        return;
                      }
                      if (isExpanded && !completed) {
                        setEditingTitle(true);
                        return;
                      }
                      onToggleExpand();
                    }}
                    title={
                      isExpanded && !completed
                        ? t.row.editTitleTooltip
                        : isExpanded
                          ? t.row.collapseDetailsAria
                          : t.row.expandDetailsAria
                    }
                    className={`min-w-0 line-clamp-2 break-words text-left text-[var(--text-body)] leading-[22px] transition-colors md:line-clamp-none md:truncate md:leading-[26px] ${
                      completed ? 'text-ink-muted line-through' : 'font-[450] text-ink-primary'
                    } ${isExpanded && !completed ? 'hover:text-accent' : ''}`}
                  >
                    {task.title}
                  </button>
                  {isExpanded && !completed && !multiSelectMode && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setEditingTitle(true);
                      }}
                      title={t.row.editTitleTooltip}
                      aria-label={t.row.editButtonAria(task.title)}
                      className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary md:mt-0"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                  {!isExpanded && hasRichContent && (
                    <button
                      type="button"
                      onClick={(event) => {
                        if (multiSelectMode) {
                          event.stopPropagation();
                          onToggleMultiSelect?.(task.id, event.shiftKey);
                          return;
                        }
                        onToggleExpand();
                      }}
                      title={t.row.hasDetailsTitle}
                      className={`mt-0.5 inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] px-1.5 py-0.5 text-[var(--text-micro)] transition-colors md:mt-0 ${
                        subtaskProgress.total > 0 &&
                        subtaskProgress.completed === subtaskProgress.total
                          ? 'text-done-fg hover:bg-done-bg/60'
                          : 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
                      }`}
                    >
                      {subtaskProgress.total > 0 && (
                        <span className="inline-flex items-center gap-0.5 tabular-nums">
                          <CheckSquare className="h-3 w-3" />
                          {subtaskProgress.completed}/{subtaskProgress.total}
                        </span>
                      )}
                      {hasDetails && <FileText className="h-3 w-3" />}
                      {hasPlan && (
                        <span
                          title={t.details.hasPlanTitle}
                          className="inline-flex items-center text-accent"
                        >
                          <ClipboardList className="h-3 w-3" />
                        </span>
                      )}
                      {attachmentCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 tabular-nums">
                          <Paperclip className="h-3 w-3" />
                          {attachmentCount}
                        </span>
                      )}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="relative shrink-0 pl-0 sm:pl-7 md:pl-0">
          <TaskRowActions
            task={task}
            now={now}
            expanded={isExpanded}
            editing={editingTitle}
            hideActions={multiSelectMode}
            onToggleExpand={onToggleExpand}
            onEditTitle={() => setEditingTitle(true)}
            onSetStatus={onSetStatus}
            onUpdateTask={onUpdateTask}
            onDeleteTask={onDeleteTask}
            onJumpToFront={onJumpToFront}
            onReleaseFromQueue={onReleaseFromQueue}
          />
        </div>
      </div>

      {isExpanded && !multiSelectMode && (
        <div data-task-detail-panel="true" className="animate-detail-enter cursor-default">
          <Suspense
            fallback={
              <div className="mt-2.5 pl-7 md:pl-[30px]">
                <div className="h-14 animate-pulse rounded-[var(--radius-control)] bg-surface-subtle/70" />
              </div>
            }
          >
            <LazyTaskDetailPanel
              task={task}
              onUpdateTask={onUpdateTask}
              onSetStatus={onSetStatus}
            />
          </Suspense>
        </div>
      )}
    </li>
  );
}
