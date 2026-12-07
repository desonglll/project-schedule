import {
  closestCenter,
  DndContext,
  type DragEndEvent,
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
import {
  ArrowUpToLine,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Inbox,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatLocalIsoDate } from '@/domain/deadline';
import { partitionScheduleTasks } from '@/domain/scheduleSort';
import type { ScheduleTask, TaskFilter, TaskStatus, UpdateTaskPatch } from '@/domain/task';
import { TaskRow } from './TaskRow';

interface TaskListProps {
  tasks: ScheduleTask[];
  filter: TaskFilter;
  searchQuery: string;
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
  const todayIso = useMemo(() => formatLocalIsoDate(), []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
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

  // Only allow drag-reordering when viewing unfiltered active items to avoid ambiguous drops
  const dragEnabled = !normalizedQuery && (filter === 'all' || filter === 'active');

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }
    onReorderByDrop(String(active.id), String(over.id));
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
            ? '试试更换关键词，或清空搜索条件查看全部排期。'
            : '在上方输入框添加新任务并选择截止日期，列表会自动按排期整理。'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {(queued.length > 0 || scheduled.length > 0) && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={activeSortableIds} strategy={verticalListSortingStrategy}>
            <div className="space-y-4">
              {queued.length > 0 && (
                <section className="overflow-hidden rounded-[var(--radius-card)] border border-queue-line bg-surface shadow-[var(--shadow-card)]">
                  <div className="flex items-center justify-between border-b border-queue-line/70 bg-queue-bg/70 px-3.5 py-2">
                    <div className="flex items-center gap-1.5 text-[var(--text-caption)] font-medium text-queue-fg">
                      <ArrowUpToLine className="h-3.5 w-3.5" />
                      <span>插队优先队列</span>
                      <span className="tabular-nums opacity-75">({queued.length})</span>
                    </div>
                    <span className="text-[var(--text-micro)] text-queue-fg/80">
                      {dragEnabled ? '支持拖拽或按钮调整优先顺位' : '置顶于自动排期之前'}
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
                </section>
              )}

              {scheduled.length > 0 && (
                <section className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]">
                  <div className="flex items-center justify-between border-b border-line bg-surface-subtle px-3.5 py-2">
                    <div className="flex items-center gap-1.5 text-[var(--text-caption)] font-medium text-ink-secondary">
                      <CalendarClock className="h-3.5 w-3.5" />
                      <span>按截止日期排期</span>
                      <span className="tabular-nums text-ink-muted">({scheduled.length})</span>
                    </div>
                    <span className="text-[var(--text-micro)] text-ink-muted">
                      {dragEnabled ? '最早截止优先 · 向上拖拽或点「插队」可提前' : '最早截止优先'}
                    </span>
                  </div>
                  <ul className="divide-y divide-line">
                    {scheduled.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        todayIso={todayIso}
                        sortable={dragEnabled}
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
                </section>
              )}
            </div>
          </SortableContext>
        </DndContext>
      )}

      {completed.length > 0 && (
        <section className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface/85 shadow-[var(--shadow-card)]">
          <button
            type="button"
            onClick={() => setCompletedExpanded((prev) => !prev)}
            className="flex w-full items-center justify-between bg-surface-subtle px-3.5 py-2 text-left transition-colors hover:bg-surface-hover"
          >
            <div className="flex items-center gap-1.5 text-[var(--text-caption)] font-medium text-ink-secondary">
              {completedExpanded ? (
                <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-ink-muted" />
              )}
              <CheckCircle2 className="h-3.5 w-3.5 text-done-fg" />
              <span>已完成</span>
              <span className="tabular-nums text-ink-muted">({completed.length})</span>
            </div>
            <span className="text-[var(--text-micro)] text-ink-muted">
              {completedExpanded ? '点击收起' : '点击展开'}
            </span>
          </button>

          {completedExpanded && (
            <ul className="divide-y divide-line border-t border-line">
              {completed.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  todayIso={todayIso}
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
          )}
        </section>
      )}
    </div>
  );
}
