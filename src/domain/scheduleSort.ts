import { compareDeadlines } from './deadline.ts';
import {
  isSubtask,
  isTaskCompleted,
  isTaskQueued,
  type ScheduleTask,
  transitionTaskStatus,
} from './task.ts';

export const QUEUE_DROP_ZONE_ID = 'drop-zone:queued';
export const SCHEDULE_DROP_ZONE_ID = 'drop-zone:scheduled';

export interface ScheduleBuckets {
  /** Active tasks explicitly jumped ahead of automatic deadline sorting */
  queued: ScheduleTask[];
  /** Active tasks ordered strictly by deadline ascending */
  scheduled: ScheduleTask[];
  /** Completed tasks ordered by most recently completed first */
  completed: ScheduleTask[];
}

function compareByDeadline(a: ScheduleTask, b: ScheduleTask): number {
  const diff = compareDeadlines(a.deadline, b.deadline);
  if (diff !== 0) {
    return diff;
  }
  if (a.createdAt !== b.createdAt) {
    return a.createdAt.localeCompare(b.createdAt);
  }
  return a.id.localeCompare(b.id);
}

function compareByQueueOrder(a: ScheduleTask, b: ScheduleTask): number {
  const orderA = a.queueOrder ?? Number.MAX_SAFE_INTEGER;
  const orderB = b.queueOrder ?? Number.MAX_SAFE_INTEGER;
  if (orderA !== orderB) {
    return orderA - orderB;
  }
  return compareByDeadline(a, b);
}

function compareCompleted(a: ScheduleTask, b: ScheduleTask): number {
  const doneA = a.completedAt ?? a.updatedAt;
  const doneB = b.completedAt ?? b.updatedAt;
  if (doneA !== doneB) {
    return doneB.localeCompare(doneA);
  }
  return compareByDeadline(a, b);
}

export function partitionScheduleTasks(tasks: readonly ScheduleTask[]): ScheduleBuckets {
  const queued: ScheduleTask[] = [];
  const scheduled: ScheduleTask[] = [];
  const completed: ScheduleTask[] = [];

  for (const task of tasks) {
    if (isTaskCompleted(task)) {
      completed.push(task);
    } else if (isTaskQueued(task)) {
      queued.push(task);
    } else {
      scheduled.push(task);
    }
  }

  queued.sort(compareByQueueOrder);
  scheduled.sort(compareByDeadline);
  completed.sort(compareCompleted);

  return { queued, scheduled, completed };
}

export function sortTasksForSchedule(tasks: readonly ScheduleTask[]): ScheduleTask[] {
  const { queued, scheduled, completed } = partitionScheduleTasks(tasks);
  return [...queued, ...scheduled, ...completed];
}

/**
 * Selects the single highest-priority actionable task for AI or human execution.
 * Priority: queued (`in_progress` or `todo`) -> non-queued `in_progress` -> earliest-deadline `todo`.
 * Automatically skips `blocked`, `in_review`, and `done`.
 * When the winning parent task has child subtasks (`parentId`), descends into the next actionable
 * child task first so AI executes atomic subtasks one by one; once all children are `done`,
 * returns the parent itself.
 */
export function pickNextActionableTask(
  tasks: readonly ScheduleTask[],
  options: { includeInProgress?: boolean; parentId?: string } = {},
): ScheduleTask | null {
  const includeInProgress = options.includeInProgress ?? true;
  const isActionable = (task: ScheduleTask) =>
    task.status === 'todo' || (includeInProgress && task.status === 'in_progress');

  if (options.parentId) {
    const children = tasks
      .filter((t) => t.parentId === options.parentId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    if (includeInProgress) {
      const activeChild = children.find((t) => t.status === 'in_progress');
      if (activeChild) return activeChild;
    }
    return children.find((t) => t.status === 'todo') ?? null;
  }

  const childrenByParent = new Map<string, ScheduleTask[]>();
  const topLevel: ScheduleTask[] = [];
  for (const task of tasks) {
    if (task.parentId) {
      const list = childrenByParent.get(task.parentId) ?? [];
      list.push(task);
      childrenByParent.set(task.parentId, list);
    } else {
      topLevel.push(task);
    }
  }

  // Fallback when caller passed a pre-filtered slice containing only subtasks
  if (topLevel.length === 0 && tasks.length > 0) {
    const { queued, scheduled } = partitionScheduleTasks(tasks);
    const queuedPick = queued.find(isActionable);
    if (queuedPick) return queuedPick;
    if (includeInProgress) {
      const inProgressPick = scheduled.find((t) => t.status === 'in_progress');
      if (inProgressPick) return inProgressPick;
    }
    return scheduled.find((t) => t.status === 'todo') ?? null;
  }

  const { queued, scheduled } = partitionScheduleTasks(topLevel);
  const candidates: ScheduleTask[] = [
    ...queued.filter(isActionable),
    ...(includeInProgress ? scheduled.filter((t) => t.status === 'in_progress') : []),
    ...scheduled.filter((t) => t.status === 'todo'),
  ];

  for (const parent of candidates) {
    const children = childrenByParent.get(parent.id);
    if (!children || children.length === 0) {
      return parent;
    }
    const sortedChildren = [...children].sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    );
    if (includeInProgress) {
      const activeChild = sortedChildren.find((t) => t.status === 'in_progress');
      if (activeChild) return activeChild;
    }
    const todoChild = sortedChildren.find((t) => t.status === 'todo');
    if (todoChild) return todoChild;
    if (sortedChildren.every((t) => t.status === 'done')) {
      return parent;
    }
    // Otherwise remaining children are blocked / in_review -> skip parent for now
  }

  return null;
}

/**
 * Re-indexes active queued tasks to contiguous integers 0, 1, 2...
 * Completed tasks always have queueOrder = null.
 */
export function normalizeQueueOrders(tasks: readonly ScheduleTask[]): ScheduleTask[] {
  const { queued } = partitionScheduleTasks(tasks);
  const orderById = new Map<string, number>();
  queued.forEach((task, index) => {
    orderById.set(task.id, index);
  });

  return tasks.map((task) => {
    if (isTaskCompleted(task) || isSubtask(task)) {
      return task.queueOrder === null ? task : { ...task, queueOrder: null };
    }
    const normalized = orderById.get(task.id) ?? null;
    return task.queueOrder === normalized ? task : { ...task, queueOrder: normalized };
  });
}

export function addTaskWithQueueHandling(
  tasks: readonly ScheduleTask[],
  newTask: ScheduleTask,
): ScheduleTask[] {
  if (newTask.queueOrder === null) {
    return [...tasks, newTask];
  }

  const shifted = tasks.map((task) =>
    isTaskQueued(task) ? { ...task, queueOrder: (task.queueOrder ?? 0) + 1 } : task,
  );
  return normalizeQueueOrders([newTask, ...shifted]);
}

/**
 * Jumps a task to the front (index 0) or a specific index within the priority queue.
 * If the task was completed, it is reopened to its previous active status first.
 */
export function jumpTaskInQueue(
  tasks: readonly ScheduleTask[],
  taskId: string,
  targetIndex: number = 0,
  nowIso: string = new Date().toISOString(),
): ScheduleTask[] {
  const target = tasks.find((t) => t.id === taskId);
  if (!target || isSubtask(target)) {
    return [...tasks];
  }

  const { queued } = partitionScheduleTasks(tasks);
  const remainingQueuedIds = queued.filter((t) => t.id !== taskId).map((t) => t.id);
  const clampedIndex = Math.max(0, Math.min(targetIndex, remainingQueuedIds.length));
  remainingQueuedIds.splice(clampedIndex, 0, taskId);

  const nextOrderById = new Map<string, number>();
  remainingQueuedIds.forEach((id, index) => {
    nextOrderById.set(id, index);
  });

  return tasks.map((task) => {
    if (task.id === taskId) {
      const activeTask = isTaskCompleted(task)
        ? transitionTaskStatus(task, task.previousActiveStatus, nowIso)
        : task;
      return {
        ...activeTask,
        queueOrder: nextOrderById.get(task.id) ?? 0,
        updatedAt: nowIso,
      };
    }

    const updatedOrder = nextOrderById.get(task.id);
    if (updatedOrder !== undefined) {
      return task.queueOrder === updatedOrder ? task : { ...task, queueOrder: updatedOrder };
    }
    return task;
  });
}

export function releaseTaskFromQueue(
  tasks: readonly ScheduleTask[],
  taskId: string,
  nowIso: string = new Date().toISOString(),
): ScheduleTask[] {
  const next = tasks.map((task) =>
    task.id === taskId && task.queueOrder !== null
      ? { ...task, queueOrder: null, updatedAt: nowIso }
      : task,
  );
  return normalizeQueueOrders(next);
}

export function moveQueuedTaskByOffset(
  tasks: readonly ScheduleTask[],
  taskId: string,
  delta: -1 | 1,
  nowIso: string = new Date().toISOString(),
): ScheduleTask[] {
  const { queued } = partitionScheduleTasks(tasks);
  const currentIndex = queued.findIndex((t) => t.id === taskId);
  if (currentIndex === -1) {
    return [...tasks];
  }
  const nextIndex = currentIndex + delta;
  if (nextIndex < 0 || nextIndex >= queued.length) {
    return [...tasks];
  }
  return jumpTaskInQueue(tasks, taskId, nextIndex, nowIso);
}

/**
 * Handles drag-and-drop across the active task list (queued + deadline-scheduled).
 * - Dropping onto a queued slot inserts/reorders the task at that priority slot.
 * - Dropping an active auto-scheduled task upward past another task jumps it into the queue.
 * - Dropping a queued task into the auto-scheduled section releases it back to deadline sorting.
 */
export function reorderActiveTaskByDrop(
  tasks: readonly ScheduleTask[],
  activeId: string,
  overId: string,
  nowIso: string = new Date().toISOString(),
): ScheduleTask[] {
  if (activeId === overId) {
    return [...tasks];
  }

  const { queued, scheduled } = partitionScheduleTasks(tasks);
  const activeTask = [...queued, ...scheduled].find((t) => t.id === activeId);
  if (!activeTask) {
    return [...tasks];
  }

  if (overId === QUEUE_DROP_ZONE_ID) {
    return jumpTaskInQueue(tasks, activeId, 0, nowIso);
  }

  if (overId === SCHEDULE_DROP_ZONE_ID) {
    return isTaskQueued(activeTask) ? releaseTaskFromQueue(tasks, activeId, nowIso) : [...tasks];
  }

  const overTask = [...queued, ...scheduled].find((t) => t.id === overId);
  if (!overTask) {
    return [...tasks];
  }

  const overQueuedIndex = queued.findIndex((t) => t.id === overId);

  if (overQueuedIndex !== -1) {
    return jumpTaskInQueue(tasks, activeId, overQueuedIndex, nowIso);
  }

  // Dropped over an auto-scheduled task
  if (isTaskQueued(activeTask)) {
    return releaseTaskFromQueue(tasks, activeId, nowIso);
  }

  const activeAutoIndex = scheduled.findIndex((t) => t.id === activeId);
  const overAutoIndex = scheduled.findIndex((t) => t.id === overId);
  if (activeAutoIndex > overAutoIndex) {
    // Dragged an auto-scheduled task upward ahead of an earlier deadline -> jump into queue
    return jumpTaskInQueue(tasks, activeId, queued.length, nowIso);
  }

  return [...tasks];
}
