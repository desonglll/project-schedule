import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { ArrowUpToLine, CalendarClock, CheckCircle2, ChevronRight, Inbox } from 'lucide-react';
import { useMemo, useState } from 'react';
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
  DroppableZone,
  EmptyQueueDropRail,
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
  const [overId, setOverId] = useState<string | null>(null);
  const todayIso = useMemo(() => formatLocalIsoDate(), []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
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

  const activeSortableIds = useMemo(
    () => [...queued.map((t) => t.id), ...scheduled.map((t) => t.id)],
    [queued, scheduled],
  );

  const draggingTask = useMemo(
    () => (draggingId ? (tasks.find((t) => t.id === draggingId) ?? null) : null),
    [tasks, draggingId],
  );

  const dragIntent = useMemo(
    () => computeDragIntent(draggingTask, overId, queued, scheduled),
    [draggingTask, overId, queued, scheduled],
  );

  const dragEnabled = !normalizedQuery && (filter === 'all' || filter === 'active');

  const handleDragStart = (event: DragStartEvent) => {
    setDraggingId(String(event.active.id));
    setOverId(null);
  };

  const handleDragOver = (event: DragOverEvent) => {
    setOverId(event.over ? String(event.over.id) : null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setDraggingId(null);
    setOverId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }
    onReorderByDrop(String(active.id), String(over.id));
  };

  const handleDragCancel = () => {
    setDraggingId(null);
    setOverId(null);
  };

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

  const showEmptyQueueRail =
    dragEnabled && draggingTask !== null && !isTaskQueued(draggingTask) && queued.length === 0;

  return (
    <div className="space-y-4">
      {(queued.length > 0 || scheduled.length > 0) && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <SortableContext items={activeSortableIds} strategy={verticalListSortingStrategy}>
            <section className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]">
              {showEmptyQueueRail && <EmptyQueueDropRail />}

              {queued.length > 0 && (
                <DroppableZone id={QUEUE_DROP_ZONE_ID} activeTone="queue">
                  <div className="flex items-center justify-between border-b border-queue-line/70 bg-queue-bg/65 px-3.5 py-2">
                    <div className="flex items-center gap-1.5 text-[var(--text-caption)] font-medium text-queue-fg">
                      <ArrowUpToLine className="h-3.5 w-3.5" />
                      <span>插队优先</span>
                      <span className="tabular-nums opacity-75">· {queued.length}</span>
                    </div>
                    <span className="text-[var(--text-micro)] text-queue-fg/80">
                      {dragEnabled ? '拖拽或点 #顺位 调整 · 点 × 恢复排期' : '置顶于自动排期之前'}
                    </span>
                  </div>
                  <ul className="divide-y divide-line">
                    {queued.map((task, index) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        todayIso={todayIso}
                        queuedIndex={index}
                        queuedCount={queued.length}
                        sortable={dragEnabled}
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

              {scheduled.length > 0 && (
                <DroppableZone
                  id={SCHEDULE_DROP_ZONE_ID}
                  activeTone="schedule"
                  className={queued.length > 0 ? 'border-t border-line' : ''}
                >
                  <div className="flex items-center justify-between border-b border-line bg-surface-subtle px-3.5 py-2">
                    <div className="flex items-center gap-1.5 text-[var(--text-caption)] font-medium text-ink-secondary">
                      <CalendarClock className="h-3.5 w-3.5" />
                      <span>按截止日期排期</span>
                      <span className="tabular-nums text-ink-muted">· {scheduled.length}</span>
                    </div>
                    <span className="text-[var(--text-micro)] text-ink-muted">
                      {draggingTask && isTaskQueued(draggingTask)
                        ? '松开即可移出插队，恢复按截止日期排序'
                        : dragEnabled
                          ? '最早截止优先 · 拖拽或点「插队」可提前'
                          : '最早截止优先'}
                    </span>
                  </div>
                  <ul className="divide-y divide-line">
                    {scheduled.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        todayIso={todayIso}
                        sortable={dragEnabled}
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
          </SortableContext>

          <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }}>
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
            className="flex w-full items-center justify-between bg-surface-subtle px-3.5 py-2 text-left transition-colors hover:bg-surface-hover"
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
