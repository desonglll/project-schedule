import { type DraggableAttributes, useDraggable, useDroppable } from '@dnd-kit/core';
import type { SyntheticListenerMap } from '@dnd-kit/core/dist/hooks/utilities';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CheckSquare, FileText, GripVertical, Layers, Paperclip } from 'lucide-react';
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
import { getProjectColor } from '@/domain/project';
import {
  getSubtaskProgress,
  isTaskCompleted,
  isTaskQueued,
  type ScheduleTask,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { useProjectStore } from '@/store/useProjectStore';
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
  hideWorkItemBadge?: boolean;
  multiSelectMode?: boolean;
  isMultiSelected?: boolean;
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
  now,
  queuedIndex = -1,
  queuedCount = 0,
  hideWorkItemBadge = false,
  multiSelectMode = false,
  isMultiSelected = false,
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
  const selectedProject = useProjectStore((s) => s.selectedProject);
  const savedProjects = useProjectStore((s) => s.savedProjects);
  const setSelectedProject = useProjectStore((s) => s.setSelectedProject);
  const setViewMode = useProjectStore((s) => s.setViewMode);
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const rowElRef = useRef<HTMLLIElement | null>(null);
  const lastRenameSeqRef = useRef<number | undefined>(renameRequestSeq);

  const completed = isTaskCompleted(task);
  const queued = isTaskQueued(task);
  const inProgress = task.status === 'in_progress';
  const isDragging = drag?.isDragging ?? false;
  const hasDetails = Boolean(task.details?.trim());
  const attachmentCount = task.attachments?.length ?? 0;
  const subtaskProgress = getSubtaskProgress(task);
  const hasRichContent = hasDetails || attachmentCount > 0 || subtaskProgress.total > 0;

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

  const showProgressBar = !completed && inProgress;

  return (
    <li
      ref={setCombinedRef}
      style={drag?.style}
      data-selected={isSelected ? 'true' : undefined}
      onMouseDown={(event) => {
        if (!multiSelectMode && !isSelected) {
          onSelect();
        }
        if (event.button !== 0 || !onToggleMultiSelect) return;
        const targetEl = event.target as HTMLElement | null;
        if (multiSelectMode) {
          if (event.shiftKey) event.preventDefault();
          if (!targetEl?.closest('button, input, a, label')) {
            onToggleMultiSelect(task.id, event.shiftKey);
          }
        } else if (event.metaKey || event.ctrlKey || event.shiftKey) {
          if (event.shiftKey) event.preventDefault();
          if (!targetEl?.closest('input, textarea')) {
            event.preventDefault();
            onToggleMultiSelect(task.id, event.shiftKey);
          }
        }
      }}
      className={`group relative flex flex-col px-3.5 py-3 transition-colors md:pl-5 md:pr-4 ${
        multiSelectMode ? 'cursor-pointer select-none' : ''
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
      ) : showProgressBar ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-[15px] h-5 w-[2.5px] rounded-r-full bg-progress-fg/85"
        />
      ) : (
        isSelected && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-[15px] h-5 w-[2px] rounded-r-full bg-ink-primary/45"
          />
        )
      )}

      {drag && !multiSelectMode && (
        <button
          type="button"
          {...drag.attributes}
          {...drag.listeners}
          aria-label={t.row.dragAria}
          title={t.row.dragTitle}
          className="hidden cursor-grab touch-none rounded p-0.5 text-ink-muted opacity-0 transition-opacity hover:text-ink-primary focus:opacity-100 group-hover:opacity-60 active:cursor-grabbing md:absolute md:left-1 md:top-[17px] md:inline-flex"
        >
          <GripVertical className="h-3 w-3" />
        </button>
      )}

      <div className="relative flex flex-col gap-2 md:min-h-[26px] md:flex-row md:items-center md:justify-between md:gap-3">
        <div className="relative flex min-w-0 flex-1 items-start gap-2.5 md:items-center md:gap-3">
          {drag && (
            <button
              type="button"
              {...drag.attributes}
              {...drag.listeners}
              aria-label={t.row.dragAria}
              title={t.row.dragTitle}
              className="mt-1 cursor-grab touch-none rounded p-0.5 text-ink-muted/60 active:cursor-grabbing md:hidden"
            >
              <GripVertical className="h-3.5 w-3.5" />
            </button>
          )}

          {multiSelectMode ? (
            <button
              type="button"
              aria-pressed={isMultiSelected}
              aria-label={task.title}
              onClick={(event) => {
                event.stopPropagation();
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
                    ? 'animate-check-pop border-done-fg bg-done-fg text-white'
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
              <div className="flex min-h-[26px] min-w-0 items-start gap-1.5 md:items-center">
                <button
                  type="button"
                  onClick={(event) => {
                    if (multiSelectMode) {
                      onToggleMultiSelect?.(task.id, event.shiftKey);
                      return;
                    }
                    if (event.metaKey || event.ctrlKey || event.shiftKey) {
                      return;
                    }
                    onToggleExpand();
                  }}
                  onDoubleClick={(event) => {
                    if (multiSelectMode) return;
                    event.stopPropagation();
                    if (!completed) {
                      setEditingTitle(true);
                    }
                  }}
                  title={t.row.doubleClickToEdit}
                  className={`min-w-0 line-clamp-2 break-words text-left text-[var(--text-body)] leading-[26px] transition-colors md:line-clamp-none md:truncate ${
                    completed ? 'text-ink-muted line-through' : 'font-[450] text-ink-primary'
                  }`}
                >
                  {task.title}
                </button>
                {selectedProject === null &&
                  task.project &&
                  (() => {
                    const colorId = savedProjects.find(
                      (p) => p.name.toLowerCase() === task.project?.toLowerCase(),
                    )?.colorId;
                    const pColor = getProjectColor(task.project, colorId);
                    return (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedProject(task.project ?? null);
                        }}
                        className="inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-1.5 text-[11px] font-medium transition-opacity hover:opacity-80"
                        style={{ backgroundColor: pColor.bg, color: pColor.fg }}
                      >
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: pColor.dot }}
                          aria-hidden="true"
                        />
                        <span className="max-w-[84px] truncate">{task.project}</span>
                      </button>
                    );
                  })()}
                {!hideWorkItemBadge && task.workItem && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      if (selectedProject === null && task.project) {
                        setSelectedProject(task.project);
                      }
                      setViewMode('grouped');
                    }}
                    title={task.workItem}
                    className="inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] border border-line/80 bg-surface-subtle/90 px-1.5 text-[11px] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary"
                  >
                    <Layers className="h-2.5 w-2.5 shrink-0 opacity-75" aria-hidden="true" />
                    <span className="max-w-[88px] truncate">{task.workItem}</span>
                  </button>
                )}
                {!isExpanded && hasRichContent && (
                  <button
                    type="button"
                    onClick={onToggleExpand}
                    title={t.row.hasDetailsTitle}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] px-1.5 py-0.5 text-[var(--text-micro)] transition-colors ${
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
                    {attachmentCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 tabular-nums">
                        <Paperclip className="h-3 w-3" />
                        {attachmentCount}
                      </span>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="relative shrink-0 pl-7 md:pl-0">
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
        <div className="animate-detail-enter">
          <Suspense
            fallback={
              <div className="mt-2.5 pl-7 md:pl-[30px]">
                <div className="h-14 animate-pulse rounded-[var(--radius-control)] bg-surface-subtle/70" />
              </div>
            }
          >
            <LazyTaskDetailPanel task={task} onUpdateTask={onUpdateTask} />
          </Suspense>
        </div>
      )}
    </li>
  );
}
