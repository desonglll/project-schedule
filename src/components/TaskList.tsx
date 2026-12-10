import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  MeasuringStrategy,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { ArrowUpToLine, CheckCircle2, ChevronRight, Inbox } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import {
  partitionScheduleTasks,
  QUEUE_DROP_ZONE_ID,
  SCHEDULE_DROP_ZONE_ID,
} from '@/domain/scheduleSort';
import {
  isTaskQueued,
  matchesTaskSearch,
  type ScheduleTask,
  type TaskFilter,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { ConfirmDialog } from './ConfirmDialog';
import {
  computeDragIntent,
  type DragIntent,
  DroppableZone,
  ScheduleHeaderDropBar,
  TaskDragPreview,
} from './TaskDragPrimitives';
import { TaskRow } from './TaskRow';

interface TaskListProps {
  tasks: ScheduleTask[];
  childrenByParentId?: ReadonlyMap<string, ScheduleTask[]>;
  now: Date;
  filter: TaskFilter;
  searchQuery: string;
  isInitialLoading?: boolean;
  highlightedTaskId: string | null;
  highlightSeq: number;
  selectedTaskId: string | null;
  expandedTaskId: string | null;
  renameRequest: { taskId: string; seq: number } | null;
  completedExpanded: boolean;
  multiSelectMode?: boolean;
  multiSelectedIds?: ReadonlySet<string>;
  onToggleMultiSelect?: (taskId: string, shiftKey: boolean) => void;
  onToggleCompletedExpanded: () => void;
  onCollapseExpanded?: () => void;
  onResetFilters?: () => void;
  onSelectTask: (taskId: string | null) => void;
  onToggleExpand: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onSetStatus: (taskId: string, status: TaskStatus) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onDeleteTask: (taskId: string) => void;
  onJumpToFront: (taskId: string) => void;
  onReleaseFromQueue: (taskId: string) => void;
  onMoveInQueue: (taskId: string, delta: -1 | 1) => void;
  onReorderByDrop: (activeId: string, overId: string) => void;
  onClearCompleted: (taskIds?: readonly string[]) => void;
}

const MEASURING_CONFIG = {
  droppable: {
    strategy: MeasuringStrategy.BeforeDragging,
  },
};

const DROP_ANIMATION = {
  duration: 160,
  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
};

export function TaskList({
  tasks,
  childrenByParentId,
  now,
  filter,
  searchQuery,
  isInitialLoading = false,
  highlightedTaskId,
  highlightSeq,
  selectedTaskId,
  expandedTaskId,
  renameRequest,
  completedExpanded,
  multiSelectMode = false,
  multiSelectedIds,
  onToggleMultiSelect,
  onToggleCompletedExpanded,
  onCollapseExpanded,
  onResetFilters,
  onSelectTask,
  onToggleExpand,
  onToggleComplete,
  onSetStatus,
  onUpdateTask,
  onDeleteTask,
  onJumpToFront,
  onReleaseFromQueue,
  onMoveInQueue,
  onReorderByDrop,
  onClearCompleted,
}: TaskListProps) {
  const { locale, t } = useI18n();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragIntent, setDragIntent] = useState<DragIntent | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 2 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (
        normalizedQuery &&
        !matchesTaskSearch(task, childrenByParentId?.get(task.id), normalizedQuery)
      ) {
        return false;
      }
      if (filter === 'active') {
        return task.status !== 'done';
      }
      if (filter === 'in_progress') {
        return task.status === 'in_progress';
      }
      if (filter === 'blocked') {
        return task.status === 'blocked';
      }
      if (filter === 'in_review') {
        return task.status === 'in_review';
      }
      if (filter === 'todo') {
        return task.status === 'todo';
      }
      if (filter === 'done') {
        return task.status === 'done';
      }
      return true;
    });
  }, [tasks, childrenByParentId, filter, normalizedQuery]);

  const { queued, scheduled, completed } = useMemo(
    () => partitionScheduleTasks(visibleTasks),
    [visibleTasks],
  );

  const queuedIds = useMemo(() => queued.map((t) => t.id), [queued]);

  const draggingTask = useMemo(
    () => (draggingId ? (tasks.find((t) => t.id === draggingId) ?? null) : null),
    [tasks, draggingId],
  );

  const dragEnabled =
    !multiSelectMode && !normalizedQuery && (filter === 'all' || filter === 'active');

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      if (expandedTaskId) {
        onCollapseExpanded?.();
      }
      setDraggingId(String(event.active.id));
      setDragIntent(null);
    },
    [expandedTaskId, onCollapseExpanded],
  );

  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      const nextOverId = event.over ? String(event.over.id) : null;
      const nextIntent = computeDragIntent(draggingTask, nextOverId, queued, scheduled, t.list);
      setDragIntent((prev) => {
        if (prev?.label === nextIntent?.label && prev?.tone === nextIntent?.tone) {
          return prev;
        }
        return nextIntent;
      });
    },
    [draggingTask, queued, scheduled, t.list],
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      setDraggingId(null);
      setDragIntent(null);
      const { active, over } = event;
      if (!over || active.id === over.id) {
        return;
      }
      onReorderByDrop(String(active.id), String(over.id));
    },
    [onReorderByDrop],
  );

  const handleDragCancel = useCallback(() => {
    setDraggingId(null);
    setDragIntent(null);
  }, []);

  if (isInitialLoading && tasks.length === 0) {
    return (
      <div
        aria-busy="true"
        className="space-y-2.5 rounded-[var(--radius-card)] border border-line bg-surface/65 p-4"
      >
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 py-1.5">
            <div className="h-4 w-4 animate-pulse rounded bg-surface-subtle" />
            <div className="h-4 flex-1 animate-pulse rounded bg-surface-subtle" />
            <div className="h-4 w-16 animate-pulse rounded bg-surface-subtle" />
          </div>
        ))}
      </div>
    );
  }

  if (visibleTasks.length === 0) {
    const hasFilterOrSearch = Boolean(normalizedQuery) || filter !== 'all';
    return (
      <div className="flex flex-col items-center justify-center rounded-[var(--radius-card)] border border-line bg-surface/65 px-6 py-16 text-center">
        <span className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface-subtle text-ink-muted">
          <Inbox className="h-5 w-5" />
        </span>
        <p className="text-[var(--text-body)] font-medium text-ink-primary">
          {hasFilterOrSearch ? t.list.emptySearchTitle : t.list.emptyTitle}
        </p>
        <p className="mt-1 text-[var(--text-caption)] text-ink-muted">
          {hasFilterOrSearch ? t.list.emptySearchHint : t.list.emptyHint}
        </p>
        {hasFilterOrSearch && onResetFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="mt-4 inline-flex h-8 items-center rounded-[var(--radius-pill)] border border-line bg-surface px-3.5 text-[var(--text-caption)] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary"
          >
            {t.filters.labels.all}
          </button>
        )}
      </div>
    );
  }

  const effectiveCompletedExpanded = filter === 'done' || completedExpanded;

  const isDraggingQueued = draggingTask !== null && isTaskQueued(draggingTask);
  const isDraggingScheduled = draggingTask !== null && !isDraggingQueued;

  return (
    <div className="space-y-6">
      {(queued.length > 0 || scheduled.length > 0) && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          measuring={MEASURING_CONFIG}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div className="space-y-5">
            {queued.length > 0 && (
              <section aria-label={t.list.priorityQueue}>
                <div className="mb-2 flex h-7 items-center justify-between gap-3 px-1">
                  <div className="flex shrink-0 items-center gap-1.5 text-[var(--text-micro)] font-semibold uppercase tracking-[0.05em] text-queue-fg">
                    <ArrowUpToLine className="h-3.5 w-3.5 shrink-0" />
                    <span className="whitespace-nowrap">{t.list.priorityQueue}</span>
                    <span className="font-normal tabular-nums opacity-75">{queued.length}</span>
                  </div>
                  {draggingId && (
                    <span className="hidden min-w-0 truncate text-[var(--text-micro)] text-queue-fg/80 sm:inline">
                      {dragEnabled ? t.list.priorityHintDrag : t.list.priorityHintStatic}
                    </span>
                  )}
                </div>
                <DroppableZone
                  id={QUEUE_DROP_ZONE_ID}
                  activeTone="queue"
                  className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]"
                >
                  <SortableContext items={queuedIds} strategy={verticalListSortingStrategy}>
                    <ul className="divide-y divide-line/65">
                      {queued.map((task, index) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          childTasks={childrenByParentId?.get(task.id)}
                          now={now}
                          queuedIndex={index}
                          queuedCount={queued.length}
                          dragMode={dragEnabled ? 'sortable' : 'none'}
                          multiSelectMode={multiSelectMode}
                          isMultiSelected={Boolean(multiSelectedIds?.has(task.id))}
                          multiSelectedIds={multiSelectedIds}
                          isHighlighted={highlightedTaskId === task.id}
                          highlightSeq={highlightSeq}
                          isSelected={selectedTaskId === task.id}
                          isExpanded={expandedTaskId === task.id}
                          renameRequestSeq={
                            renameRequest?.taskId === task.id ? renameRequest.seq : undefined
                          }
                          onSelect={() => onSelectTask(task.id)}
                          onToggleMultiSelect={onToggleMultiSelect}
                          onToggleExpand={() => onToggleExpand(task.id)}
                          onToggleComplete={onToggleComplete}
                          onSetStatus={onSetStatus}
                          onUpdateTask={onUpdateTask}
                          onDeleteTask={onDeleteTask}
                          onJumpToFront={onJumpToFront}
                          onReleaseFromQueue={onReleaseFromQueue}
                          onMoveInQueue={onMoveInQueue}
                        />
                      ))}
                    </ul>
                  </SortableContext>
                </DroppableZone>
              </section>
            )}

            {scheduled.length > 0 && (
              <section aria-label={t.list.scheduledByDeadline}>
                <ScheduleHeaderDropBar
                  count={scheduled.length}
                  dragEnabled={dragEnabled}
                  isDraggingScheduled={isDraggingScheduled}
                  isDraggingQueued={isDraggingQueued}
                  allowDropToQueue={dragEnabled && queued.length === 0}
                />
                <DroppableZone
                  id={SCHEDULE_DROP_ZONE_ID}
                  activeTone="schedule"
                  className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]"
                >
                  <ul className="divide-y divide-line/65">
                    {scheduled.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        childTasks={childrenByParentId?.get(task.id)}
                        now={now}
                        dragMode={dragEnabled ? 'draggable' : 'none'}
                        multiSelectMode={multiSelectMode}
                        isMultiSelected={Boolean(multiSelectedIds?.has(task.id))}
                        multiSelectedIds={multiSelectedIds}
                        isHighlighted={highlightedTaskId === task.id}
                        highlightSeq={highlightSeq}
                        isSelected={selectedTaskId === task.id}
                        isExpanded={expandedTaskId === task.id}
                        renameRequestSeq={
                          renameRequest?.taskId === task.id ? renameRequest.seq : undefined
                        }
                        onSelect={() => onSelectTask(task.id)}
                        onToggleMultiSelect={onToggleMultiSelect}
                        onToggleExpand={() => onToggleExpand(task.id)}
                        onToggleComplete={onToggleComplete}
                        onSetStatus={onSetStatus}
                        onUpdateTask={onUpdateTask}
                        onDeleteTask={onDeleteTask}
                        onJumpToFront={onJumpToFront}
                        onReleaseFromQueue={onReleaseFromQueue}
                        onMoveInQueue={onMoveInQueue}
                      />
                    ))}
                  </ul>
                </DroppableZone>
              </section>
            )}
          </div>

          <DragOverlay dropAnimation={DROP_ANIMATION}>
            {draggingTask ? (
              <TaskDragPreview task={draggingTask} now={now} locale={locale} intent={dragIntent} />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {completed.length > 0 && (
        <section aria-label={t.list.completed}>
          <div className="mb-2 flex h-7 items-center justify-between gap-2 px-1">
            <button
              type="button"
              onClick={onToggleCompletedExpanded}
              aria-expanded={effectiveCompletedExpanded}
              disabled={filter === 'done'}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-control)] py-0.5 pr-1.5 text-left text-[var(--text-micro)] font-semibold uppercase tracking-[0.05em] text-ink-muted transition-colors hover:text-ink-primary disabled:cursor-default"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 text-ink-muted transition-transform duration-200 ease-[var(--ease-spring)] ${
                  effectiveCompletedExpanded ? 'rotate-90' : ''
                }`}
              />
              <CheckCircle2 className="h-3.5 w-3.5 text-done-fg/80" />
              <span>{t.list.completed}</span>
              <span className="font-normal tabular-nums opacity-80">{completed.length}</span>
            </button>

            <button
              type="button"
              onClick={() => setClearConfirmOpen(true)}
              className="rounded-[var(--radius-control)] px-1.5 py-0.5 text-[var(--text-micro)] text-ink-muted transition-colors hover:bg-overdue-bg/80 hover:text-overdue-fg"
            >
              {t.filters.clearCompleted}
            </button>
          </div>

          <div
            aria-hidden={!effectiveCompletedExpanded}
            inert={!effectiveCompletedExpanded ? true : undefined}
            className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[var(--ease-spring)] ${
              effectiveCompletedExpanded
                ? 'grid-rows-[1fr] opacity-100'
                : 'invisible grid-rows-[0fr] opacity-0'
            }`}
          >
            <div className="overflow-hidden">
              <div className="overflow-hidden rounded-[var(--radius-card)] border border-line/85 bg-surface/75 shadow-[var(--shadow-card)]">
                <ul className="divide-y divide-line/60">
                  {completed.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      childTasks={childrenByParentId?.get(task.id)}
                      now={now}
                      dragMode="none"
                      multiSelectMode={multiSelectMode}
                      isMultiSelected={Boolean(multiSelectedIds?.has(task.id))}
                      multiSelectedIds={multiSelectedIds}
                      isHighlighted={highlightedTaskId === task.id}
                      highlightSeq={highlightSeq}
                      isSelected={selectedTaskId === task.id}
                      isExpanded={expandedTaskId === task.id}
                      renameRequestSeq={
                        renameRequest?.taskId === task.id ? renameRequest.seq : undefined
                      }
                      onSelect={() => onSelectTask(task.id)}
                      onToggleMultiSelect={onToggleMultiSelect}
                      onToggleExpand={() => onToggleExpand(task.id)}
                      onToggleComplete={onToggleComplete}
                      onSetStatus={onSetStatus}
                      onUpdateTask={onUpdateTask}
                      onDeleteTask={onDeleteTask}
                      onJumpToFront={onJumpToFront}
                      onReleaseFromQueue={onReleaseFromQueue}
                      onMoveInQueue={onMoveInQueue}
                    />
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>
      )}

      {clearConfirmOpen && completed.length > 0 && (
        <ConfirmDialog
          title={t.confirm.clearCompletedTitle}
          description={t.confirm.clearCompletedDescription(completed.length)}
          confirmLabel={t.confirm.clearCompletedConfirm(completed.length)}
          tone="danger"
          onConfirm={() => onClearCompleted(completed.map((t) => t.id))}
          onClose={() => setClearConfirmOpen(false)}
        />
      )}
    </div>
  );
}
