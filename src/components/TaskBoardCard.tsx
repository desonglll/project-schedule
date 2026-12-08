import { useDraggable } from '@dnd-kit/core';
import { Check, CheckSquare, FileText, GripVertical, Paperclip } from 'lucide-react';
import { lazy, memo, Suspense } from 'react';
import { describeDeadline } from '@/domain/deadline';
import {
  getSubtaskProgress,
  isTaskCompleted,
  isTaskQueued,
  type ScheduleTask,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { useTaskStore } from '@/store/useTaskStore';
import { TaskQuickOrganizeButton } from './TaskQuickOrganizeButton';
import { TaskScopePrefixBadge } from './TaskScopePrefixBadge';

const LazyTaskDetailPanel = lazy(() =>
  import('./TaskDetailPanel').then((mod) => ({ default: mod.TaskDetailPanel })),
);

export interface TaskBoardCardProps {
  task: ScheduleTask;
  now: Date;
  isExpanded: boolean;
  multiSelectMode: boolean;
  isMultiSelected: boolean;
  onToggleExpand: () => void;
  onToggleMultiSelect: (taskId: string, shiftKey: boolean) => void;
  onSetStatus: (taskId: string, status: TaskStatus) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  isDragPreview?: boolean;
}

export const TaskBoardCard = memo(function TaskBoardCard(props: TaskBoardCardProps) {
  if (props.isDragPreview || props.multiSelectMode) {
    return <BoardCardSurface {...props} />;
  }
  return <DraggableBoardCard {...props} />;
});

function DraggableBoardCard(props: TaskBoardCardProps) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: props.task.id,
  });

  return (
    <div ref={setNodeRef} className={isDragging ? 'opacity-30' : undefined}>
      <BoardCardSurface {...props} dragAttributes={attributes} dragListeners={listeners} />
    </div>
  );
}

interface BoardCardSurfaceProps extends TaskBoardCardProps {
  dragAttributes?: ReturnType<typeof useDraggable>['attributes'];
  dragListeners?: ReturnType<typeof useDraggable>['listeners'];
}

function BoardCardSurface({
  task,
  now,
  isExpanded,
  multiSelectMode,
  isMultiSelected,
  onToggleExpand,
  onToggleMultiSelect,
  onSetStatus,
  onUpdateTask,
  isDragPreview = false,
  dragAttributes,
  dragListeners,
}: BoardCardSurfaceProps) {
  const { locale, t } = useI18n();
  const allTasks = useTaskStore((state) => state.tasks);
  const completed = isTaskCompleted(task);
  const queued = isTaskQueued(task);
  const deadlineMeta = describeDeadline(task.deadline, now, locale);
  const subtaskProgress = getSubtaskProgress(task, allTasks);
  const hasDetails = Boolean(task.details?.trim());
  const attachmentCount = task.attachments?.length ?? 0;

  const deadlineTone = completed
    ? 'text-ink-muted'
    : deadlineMeta.urgency === 'overdue'
      ? 'text-overdue-fg font-medium'
      : deadlineMeta.urgency === 'today'
        ? 'text-today-fg font-medium'
        : 'text-ink-muted';

  return (
    <article
      onMouseDown={(event) => {
        if (isDragPreview) return;
        if (event.button !== 0) return;
        const el = event.target as HTMLElement | null;
        if (multiSelectMode) {
          if (event.shiftKey) event.preventDefault();
          if (!el?.closest('button, input, a')) {
            onToggleMultiSelect(task.id, event.shiftKey);
          }
        } else if (event.metaKey || event.ctrlKey || event.shiftKey) {
          if (!el?.closest('input, textarea')) {
            event.preventDefault();
            onToggleMultiSelect(task.id, event.shiftKey);
          }
        }
      }}
      className={`group rounded-[var(--radius-control)] border bg-surface p-2.5 transition-colors ${
        isDragPreview
          ? 'border-line-strong shadow-[var(--shadow-drag)]'
          : isMultiSelected
            ? 'border-accent bg-progress-bg/35 shadow-[var(--shadow-card)]'
            : 'border-line shadow-[var(--shadow-card)] hover:border-line-strong'
      }`}
    >
      {/* Top row: drag grip / selection + scope badge + hover organize */}
      <div className="mb-1.5 flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1">
          {multiSelectMode ? (
            <button
              type="button"
              aria-pressed={isMultiSelected}
              aria-label={task.title}
              onClick={(event) => {
                event.stopPropagation();
                onToggleMultiSelect(task.id, event.shiftKey);
              }}
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
                isMultiSelected
                  ? 'border-accent bg-accent text-accent-fg'
                  : 'border-line-strong bg-surface'
              }`}
            >
              {isMultiSelected && <Check className="h-2.5 w-2.5" />}
            </button>
          ) : (
            dragListeners && (
              <button
                type="button"
                {...dragAttributes}
                {...dragListeners}
                aria-label={t.row.dragAria}
                className="-ml-1 inline-flex shrink-0 cursor-grab touch-none rounded p-0.5 text-ink-muted/60 transition-colors hover:text-ink-primary active:cursor-grabbing"
              >
                <GripVertical className="h-3.5 w-3.5" />
              </button>
            )
          )}

          {queued && (
            <span className="inline-flex h-4 shrink-0 items-center rounded bg-queue-bg px-1 text-[10px] font-semibold tabular-nums text-queue-fg">
              #{(task.queueOrder ?? 0) + 1}
            </span>
          )}

          <TaskScopePrefixBadge
            task={task}
            hideWorkItemBadge={false}
            disabled={multiSelectMode || isDragPreview}
            onUpdateTask={onUpdateTask}
          />
        </div>

        {!multiSelectMode && !isDragPreview && (
          <div className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            <TaskQuickOrganizeButton task={task} onUpdateTask={onUpdateTask} />
          </div>
        )}
      </div>

      {/* Title */}
      <button
        type="button"
        onClick={(event) => {
          if (isDragPreview) return;
          if (multiSelectMode) {
            onToggleMultiSelect(task.id, event.shiftKey);
            return;
          }
          onToggleExpand();
        }}
        className={`w-full text-left text-[var(--text-caption)] leading-snug ${
          completed ? 'text-ink-muted line-through' : 'font-medium text-ink-primary'
        }`}
      >
        {task.title}
      </button>

      {/* Footer metadata & quick action */}
      <div className="mt-2 flex items-center justify-between gap-1.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`truncate tabular-nums ${deadlineTone}`}>
            {deadlineMeta.compactLabel}
          </span>
          {subtaskProgress.total > 0 && (
            <span
              className={`inline-flex shrink-0 items-center gap-0.5 tabular-nums ${
                subtaskProgress.completed === subtaskProgress.total
                  ? 'text-done-fg'
                  : 'text-ink-muted'
              }`}
            >
              <CheckSquare className="h-3 w-3" />
              {subtaskProgress.completed}/{subtaskProgress.total}
            </span>
          )}
          {hasDetails && <FileText className="h-3 w-3 shrink-0 text-ink-muted" />}
          {attachmentCount > 0 && (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-ink-muted tabular-nums">
              <Paperclip className="h-3 w-3" />
              {attachmentCount}
            </span>
          )}
        </div>

        {!multiSelectMode && !isDragPreview && task.status === 'in_review' && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onSetStatus(task.id, 'done');
            }}
            title={t.board.approveTitle}
            className="inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] bg-done-bg px-2 text-[11px] font-medium text-done-fg transition-colors hover:bg-done-fg hover:text-white"
          >
            <Check className="h-2.5 w-2.5 shrink-0" />
            <span>{t.board.approve}</span>
          </button>
        )}
      </div>

      {/* Inline expandable details & subtasks so human can steer AI directly on the board */}
      {isExpanded && !multiSelectMode && !isDragPreview && (
        <div className="-ml-7 mt-2 md:-ml-[30px]">
          <Suspense
            fallback={
              <div className="mt-2 pl-7 md:pl-[30px]">
                <div className="h-12 animate-pulse rounded-[var(--radius-control)] bg-surface-subtle/70" />
              </div>
            }
          >
            <LazyTaskDetailPanel task={task} onUpdateTask={onUpdateTask} />
          </Suspense>
        </div>
      )}
    </article>
  );
}
