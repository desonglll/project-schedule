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
import { formatLocalIsoDate } from '@/domain/deadline';
import {
  partitionScheduleTasks,
  QUEUE_DROP_ZONE_ID,
  SCHEDULE_DROP_ZONE_ID,
} from '@/domain/scheduleSort';
import {
  isTaskQueued,
  type ScheduleTask,
  type TaskFilter,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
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
  filter: TaskFilter;
  searchQuery: string;
  highlightedTaskId: string | null;
  highlightSeq: number;
  onToggleComplete: (taskId: string) => void;
  onSetStatus: (taskId: string, status: TaskStatus) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onDeleteTask: (taskId: string) => void;
  onJumpToFront: (taskId: string) => void;
  onReleaseFromQueue: (taskId: string) => void;
  onMoveInQueue: (taskId: string, delta: -1 | 1) => void;
  onReorderByDrop: (activeId: string, overId: string) => void;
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
  filter,
  searchQuery,
  highlightedTaskId,
  highlightSeq,
  onToggleComplete,
  onSetStatus,
  onUpdateTask,
  onDeleteTask,
  onJumpToFront,
  onReleaseFromQueue,
  onMoveInQueue,
  onReorderByDrop,
}: TaskListProps) {
  const [completedExpanded, setCompletedExpanded] = useState(true);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragIntent, setDragIntent] = useState<DragIntent | null>(null);
  const todayIso = useMemo(() => formatLocalIsoDate(), []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 2 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (normalizedQuery && !task.title.toLowerCase().includes(normalizedQuery)) {
        return false;
      }
      if (filter === 'active') {
        return task.status !== 'done';
      }
      if (filter === 'in_progress') {
        return task.status === 'in_progress';
      }
      if (filter === 'todo') {
        return task.status === 'todo';
      }
      if (filter === 'done') {
        return task.status === 'done';
      }
      return true;
    });
  }, [tasks, filter, normalizedQuery]);

  const { queued, scheduled, completed } = useMemo(
    () => partitionScheduleTasks(visibleTasks),
    [visibleTasks],
  );

  const queuedIds = useMemo(() => queued.map((t) => t.id), [queued]);

  const draggingTask = useMemo(
    () => (draggingId ? (tasks.find((t) => t.id === draggingId) ?? null) : null),
    [tasks, draggingId],
  );

  const dragEnabled = !normalizedQuery && (filter === 'all' || filter === 'active');

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setDraggingId(String(event.active.id));
    setDragIntent(null);
  }, []);

  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      const nextOverId = event.over ? String(event.over.id) : null;
      const nextIntent = computeDragIntent(draggingTask, nextOverId, queued, scheduled);
      setDragIntent((prev) => {
        if (prev?.label === nextIntent?.label && prev?.tone === nextIntent?.tone) {
          return prev;
        }
        return nextIntent;
      });
    },
    [draggingTask, queued, scheduled],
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

  if (visibleTasks.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[var(--radius-card)] border border-dashed border-line-strong bg-surface/70 px-6 py-14 text-center">
        <Inbox className="mb-3 h-7 w-7 text-ink-muted" />
        <p className="text-[var(--text-body)] font-medium text-ink-primary">
          {normalizedQuery ? '没有匹配的排期任务' : '当前视图暂无任务'}
        </p>
        <p className="mt-1 text-[var(--text-caption)] text-ink-muted">
          {normalizedQuery
            ? '试试更换关键词，或按 Esc 清空搜索查看全部排期。'
            : '按 N 快速聚焦上方输入框，添加任务后列表会自动按截止日期排期。'}
        </p>
      </div>
    );
  }

  const isDraggingQueued = draggingTask !== null && isTaskQueued(draggingTask);
  const isDraggingScheduled = draggingTask !== null && !isDraggingQueued;

  return (
    <div className="space-y-4">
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
          <section className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]">
            {queued.length > 0 && (
              <DroppableZone id={QUEUE_DROP_ZONE_ID} activeTone="queue">
                <div className="flex h-9 items-center justify-between border-b border-queue-line/70 bg-queue-bg/65 px-3.5">
                  <div className="flex items-center gap-1.5 text-[var(--text-caption)] font-medium text-queue-fg">
                    <ArrowUpToLine className="h-3.5 w-3.5" />
                    <span>插队优先</span>
                    <span className="tabular-nums opacity-75">· {queued.length}</span>
                  </div>
                  <span className="text-[var(--text-micro)] text-queue-fg/80">
                    {dragEnabled ? '拖拽或点 #顺位 调整 · 点 × 恢复排期' : '置顶于自动排期之前'}
                  </span>
                </div>
                <SortableContext items={queuedIds} strategy={verticalListSortingStrategy}>
                  <ul className="divide-y divide-line">
                    {queued.map((task, index) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        todayIso={todayIso}
                        queuedIndex={index}
                        queuedCount={queued.length}
                        dragMode={dragEnabled ? 'sortable' : 'none'}
                        isHighlighted={highlightedTaskId === task.id}
                        highlightSeq={highlightSeq}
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
            )}

            {scheduled.length > 0 && (
              <DroppableZone
                id={SCHEDULE_DROP_ZONE_ID}
                activeTone="schedule"
                className={queued.length > 0 ? 'border-t border-line' : ''}
              >
                <ScheduleHeaderDropBar
                  count={scheduled.length}
                  dragEnabled={dragEnabled}
                  isDraggingScheduled={isDraggingScheduled}
                  isDraggingQueued={isDraggingQueued}
                  allowDropToQueue={dragEnabled && queued.length === 0}
                />
                <ul className="divide-y divide-line">
                  {scheduled.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      todayIso={todayIso}
                      dragMode={dragEnabled ? 'draggable' : 'none'}
                      isHighlighted={highlightedTaskId === task.id}
                      highlightSeq={highlightSeq}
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
            )}
          </section>

          <DragOverlay dropAnimation={DROP_ANIMATION}>
            {draggingTask ? (
              <TaskDragPreview task={draggingTask} todayIso={todayIso} intent={dragIntent} />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {completed.length > 0 && (
        <section className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface/85 shadow-[var(--shadow-card)]">
          <button
            type="button"
            onClick={() => setCompletedExpanded((prev) => !prev)}
            aria-expanded={completedExpanded}
            className="flex h-9 w-full items-center justify-between bg-surface-subtle px-3.5 text-left transition-colors hover:bg-surface-hover"
          >
            <div className="flex items-center gap-1.5 text-[var(--text-caption)] font-medium text-ink-secondary">
              <ChevronRight
                className={`h-3.5 w-3.5 text-ink-muted transition-transform duration-200 ease-[var(--ease-spring)] ${
                  completedExpanded ? 'rotate-90' : ''
                }`}
              />
              <CheckCircle2 className="h-3.5 w-3.5 text-done-fg" />
              <span>已完成</span>
              <span className="tabular-nums text-ink-muted">· {completed.length}</span>
            </div>
            <span className="text-[var(--text-micro)] text-ink-muted">
              {completedExpanded ? '点击收起' : '点击展开'}
            </span>
          </button>

          <div
            className={`grid transition-[grid-template-rows] duration-250 ease-[var(--ease-spring)] ${
              completedExpanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
            }`}
          >
            <div className="overflow-hidden">
              <ul className="divide-y divide-line border-t border-line">
                {completed.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    todayIso={todayIso}
                    dragMode="none"
                    isHighlighted={highlightedTaskId === task.id}
                    highlightSeq={highlightSeq}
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
        </section>
      )}
    </div>
  );
}
