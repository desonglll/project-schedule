import { describeDeadline } from '../domain/deadline.ts';
import {
  normalizeProjectName,
  normalizeWorkItemName,
  UNASSIGNED_PROJECT_FILTER,
  UNASSIGNED_WORK_ITEM_FILTER,
} from '../domain/project.ts';
import {
  addTaskWithQueueHandling,
  jumpTaskInQueue,
  moveQueuedTaskByOffset,
  normalizeQueueOrders,
  partitionScheduleTasks,
  pickNextActionableTask,
  releaseTaskFromQueue,
  sortTasksForSchedule,
} from '../domain/scheduleSort.ts';
import {
  appendTaskNote,
  applyTaskPatch,
  type CreateTaskInput,
  createScheduleTask,
  createSubtask,
  isTaskCompleted,
  isTaskQueued,
  type ScheduleTask,
  type TaskFilter,
  type TaskStatus,
  toggleTaskCompletion,
  transitionTaskStatus,
} from '../domain/task.ts';
import { FileTaskStore } from './fileStore.ts';

export class ServiceError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(code: string, message: string, statusCode: number, details?: unknown) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export interface ListTasksOptions {
  filter?: TaskFilter;
  status?: TaskStatus;
  queued?: boolean;
  project?: string;
  workItem?: string;
  q?: string;
}

export interface ScheduleStats {
  total: number;
  active: number;
  inProgress: number;
  blocked: number;
  inReview: number;
  todo: number;
  done: number;
  queued: number;
  overdue: number;
  dueToday: number;
}

export interface SubtaskMutationInput {
  op: 'add' | 'done' | 'undone' | 'toggle' | 'rm';
  title?: string;
  target?: string;
  ifUnmodifiedSince?: string;
}

function assertUnmodifiedSince(task: ScheduleTask, expectedUpdatedAt?: string): void {
  const expected = expectedUpdatedAt?.trim();
  if (!expected) {
    return;
  }
  const actualMs = Date.parse(task.updatedAt);
  const expectedMs = Date.parse(expected);
  const modified =
    !Number.isNaN(actualMs) && !Number.isNaN(expectedMs)
      ? actualMs > expectedMs
      : task.updatedAt !== expected;
  if (modified) {
    throw new ServiceError(
      'CONFLICT_MODIFIED',
      `Task "${task.title}" was modified at ${task.updatedAt} (expected ${expected}). Inspect latestTask and adapt before retrying.`,
      409,
      {
        latestTask: task,
        expectedUpdatedAt: expected,
        actualUpdatedAt: task.updatedAt,
      },
    );
  }
}

function resolveTaskOrThrow(tasks: readonly ScheduleTask[], idOrPrefix: string): ScheduleTask {
  const key = idOrPrefix.trim();
  const exact = tasks.find((t) => t.id === key);
  if (exact) {
    return exact;
  }
  const matches = tasks.filter((t) => t.id.startsWith(key));
  if (matches.length === 1 && matches[0]) {
    return matches[0];
  }
  if (matches.length > 1) {
    throw new ServiceError(
      'AMBIGUOUS_TASK_ID',
      `Task ID prefix "${key}" matched multiple tasks; provide a longer ID`,
      409,
      { matchedIds: matches.map((t) => t.id) },
    );
  }
  throw new ServiceError('TASK_NOT_FOUND', `Task not found: ${key}`, 404);
}

export interface TaskStore {
  readonly filePath: string;
  readTasks(): Promise<ScheduleTask[]>;
  writeTasks(tasks: readonly ScheduleTask[]): Promise<ScheduleTask[]>;
}

export class ScheduleService {
  readonly store: TaskStore;

  constructor(store: TaskStore = new FileTaskStore()) {
    this.store = store;
  }

  async listTasks(options: ListTasksOptions = {}): Promise<ScheduleTask[]> {
    const tasks = await this.store.readTasks();
    const sorted = sortTasksForSchedule(tasks);
    const query = options.q?.trim().toLowerCase();
    const projectFilter = options.project?.trim();
    const projectLower =
      projectFilter && projectFilter !== UNASSIGNED_PROJECT_FILTER
        ? projectFilter.toLowerCase()
        : undefined;
    const workItemFilter = options.workItem?.trim();
    const workItemLower =
      workItemFilter && workItemFilter !== UNASSIGNED_WORK_ITEM_FILTER
        ? workItemFilter.toLowerCase()
        : undefined;

    return sorted.filter((task) => {
      if (options.status && task.status !== options.status) {
        return false;
      }
      if (options.filter === 'active' && task.status === 'done') {
        return false;
      }
      if (options.filter === 'in_progress' && task.status !== 'in_progress') {
        return false;
      }
      if (options.filter === 'blocked' && task.status !== 'blocked') {
        return false;
      }
      if (options.filter === 'in_review' && task.status !== 'in_review') {
        return false;
      }
      if (options.filter === 'todo' && task.status !== 'todo') {
        return false;
      }
      if (options.filter === 'done' && task.status !== 'done') {
        return false;
      }
      if (options.queued !== undefined && isTaskQueued(task) !== options.queued) {
        return false;
      }
      if (projectFilter === UNASSIGNED_PROJECT_FILTER && normalizeProjectName(task.project)) {
        return false;
      }
      if (projectLower && (task.project ?? '').toLowerCase() !== projectLower) {
        return false;
      }
      if (workItemFilter === UNASSIGNED_WORK_ITEM_FILTER && normalizeWorkItemName(task.workItem)) {
        return false;
      }
      if (workItemLower && (task.workItem ?? '').toLowerCase() !== workItemLower) {
        return false;
      }
      if (query && !task.title.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
  }

  async getTask(idOrPrefix: string): Promise<ScheduleTask> {
    const tasks = await this.store.readTasks();
    return resolveTaskOrThrow(tasks, idOrPrefix);
  }

  async createTask(input: CreateTaskInput): Promise<ScheduleTask> {
    const tasks = await this.store.readTasks();
    let created: ScheduleTask;
    try {
      created = createScheduleTask(input);
    } catch (error) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        error instanceof Error ? error.message : 'Invalid task parameters',
        400,
      );
    }
    const nextTasks = addTaskWithQueueHandling(tasks, created);
    const saved = await this.store.writeTasks(nextTasks);
    return resolveTaskOrThrow(saved, created.id);
  }

  async createBatchTasks(inputs: readonly CreateTaskInput[]): Promise<ScheduleTask[]> {
    if (inputs.length === 0) {
      return [];
    }
    let tasks = await this.store.readTasks();
    const createdIds: string[] = [];
    const now = new Date();
    for (const input of inputs) {
      let created: ScheduleTask;
      try {
        created = createScheduleTask(input, now);
      } catch (error) {
        throw new ServiceError(
          'VALIDATION_ERROR',
          error instanceof Error ? error.message : 'Invalid task parameters',
          400,
        );
      }
      tasks = addTaskWithQueueHandling(tasks, created);
      createdIds.push(created.id);
    }
    const saved = await this.store.writeTasks(tasks);
    const idSet = new Set(createdIds);
    return sortTasksForSchedule(saved.filter((t) => idSet.has(t.id)));
  }

  async getNextTask(
    options: { project?: string; workItem?: string; includeInProgress?: boolean } = {},
  ): Promise<{
    task: ScheduleTask | null;
    counts: { todo: number; inProgress: number; blocked: number; inReview: number };
  }> {
    const scoped = await this.listTasks({
      project: options.project,
      workItem: options.workItem,
    });
    const next = pickNextActionableTask(scoped, {
      includeInProgress: options.includeInProgress ?? true,
    });
    let todo = 0;
    let inProgress = 0;
    let blocked = 0;
    let inReview = 0;
    for (const task of scoped) {
      if (task.status === 'todo') todo += 1;
      else if (task.status === 'in_progress') inProgress += 1;
      else if (task.status === 'blocked') blocked += 1;
      else if (task.status === 'in_review') inReview += 1;
    }
    return { task: next, counts: { todo, inProgress, blocked, inReview } };
  }

  async updateTask(
    idOrPrefix: string,
    patch: {
      title?: string;
      deadline?: string;
      status?: TaskStatus;
      project?: string | null;
      workItem?: string | null;
      details?: string;
      appendNote?: string;
      subtasks?: ScheduleTask['subtasks'];
      attachments?: ScheduleTask['attachments'];
      ifUnmodifiedSince?: string;
    },
  ): Promise<ScheduleTask> {
    const tasks = await this.store.readTasks();
    const target = resolveTaskOrThrow(tasks, idOrPrefix);
    assertUnmodifiedSince(target, patch.ifUnmodifiedSince);
    const now = new Date();
    const nowIso = now.toISOString();

    let updatedTarget: ScheduleTask;
    try {
      updatedTarget = applyTaskPatch(
        target,
        {
          title: patch.title,
          deadline: patch.deadline,
          project: patch.project,
          workItem: patch.workItem,
          details: patch.details,
          subtasks: patch.subtasks,
          attachments: patch.attachments,
        },
        now,
      );
      if (patch.appendNote?.trim()) {
        updatedTarget = appendTaskNote(updatedTarget, patch.appendNote, now);
      }
      if (patch.status !== undefined) {
        updatedTarget = transitionTaskStatus(updatedTarget, patch.status, nowIso);
      }
    } catch (error) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        error instanceof Error ? error.message : 'Invalid update parameters',
        400,
      );
    }

    const nextTasks = normalizeQueueOrders(
      tasks.map((task) => (task.id === target.id ? updatedTarget : task)),
    );
    const saved = await this.store.writeTasks(nextTasks);
    return resolveTaskOrThrow(saved, target.id);
  }

  async setTaskStatus(
    idOrPrefix: string,
    status: TaskStatus,
    options: { note?: string; ifUnmodifiedSince?: string } = {},
  ): Promise<ScheduleTask> {
    return this.updateTask(idOrPrefix, {
      status,
      appendNote: options.note,
      ifUnmodifiedSince: options.ifUnmodifiedSince,
    });
  }

  async appendNote(
    idOrPrefix: string,
    note: string,
    options: { ifUnmodifiedSince?: string } = {},
  ): Promise<ScheduleTask> {
    return this.updateTask(idOrPrefix, {
      appendNote: note,
      ifUnmodifiedSince: options.ifUnmodifiedSince,
    });
  }

  async mutateSubtask(idOrPrefix: string, input: SubtaskMutationInput): Promise<ScheduleTask> {
    const tasks = await this.store.readTasks();
    const target = resolveTaskOrThrow(tasks, idOrPrefix);
    assertUnmodifiedSince(target, input.ifUnmodifiedSince);

    const current = [...(target.subtasks ?? [])];
    const now = new Date();
    const nowIso = now.toISOString();

    if (input.op === 'add') {
      const title = input.title?.trim();
      if (!title) {
        throw new ServiceError('VALIDATION_ERROR', 'Subtask title cannot be empty', 400);
      }
      current.push(createSubtask(title, nowIso));
    } else {
      const key = input.target?.trim();
      if (!key) {
        throw new ServiceError('MISSING_ARGUMENT', 'Missing subtask index or ID', 400);
      }
      let idx = -1;
      if (/^\d+$/.test(key)) {
        const oneBased = Number(key);
        if (oneBased >= 1 && oneBased <= current.length) {
          idx = oneBased - 1;
        }
      } else {
        idx = current.findIndex((s) => s.id === key || s.id.startsWith(key));
      }
      if (idx < 0 || !current[idx]) {
        throw new ServiceError('SUBTASK_NOT_FOUND', `Subtask not found: ${key}`, 404);
      }
      if (input.op === 'rm') {
        current.splice(idx, 1);
      } else {
        const prev = current[idx];
        const nextCompleted =
          input.op === 'done' ? true : input.op === 'undone' ? false : !prev.completed;
        current[idx] = { ...prev, completed: nextCompleted };
      }
    }

    const updatedTarget = applyTaskPatch(target, { subtasks: current }, now);
    const nextTasks = normalizeQueueOrders(
      tasks.map((task) => (task.id === target.id ? updatedTarget : task)),
    );
    const saved = await this.store.writeTasks(nextTasks);
    return resolveTaskOrThrow(saved, target.id);
  }

  async toggleTask(idOrPrefix: string): Promise<ScheduleTask> {
    const tasks = await this.store.readTasks();
    const target = resolveTaskOrThrow(tasks, idOrPrefix);
    const toggled = toggleTaskCompletion(target);
    const nextTasks = normalizeQueueOrders(
      tasks.map((task) => (task.id === target.id ? toggled : task)),
    );
    const saved = await this.store.writeTasks(nextTasks);
    return resolveTaskOrThrow(saved, target.id);
  }

  async jumpTask(idOrPrefix: string, position: number = 0): Promise<ScheduleTask> {
    const tasks = await this.store.readTasks();
    const target = resolveTaskOrThrow(tasks, idOrPrefix);
    const nextTasks = jumpTaskInQueue(tasks, target.id, position);
    const saved = await this.store.writeTasks(nextTasks);
    return resolveTaskOrThrow(saved, target.id);
  }

  async releaseTask(idOrPrefix: string): Promise<ScheduleTask> {
    const tasks = await this.store.readTasks();
    const target = resolveTaskOrThrow(tasks, idOrPrefix);
    const nextTasks = releaseTaskFromQueue(tasks, target.id);
    const saved = await this.store.writeTasks(nextTasks);
    return resolveTaskOrThrow(saved, target.id);
  }

  async moveTask(idOrPrefix: string, delta: -1 | 1): Promise<ScheduleTask> {
    const tasks = await this.store.readTasks();
    const target = resolveTaskOrThrow(tasks, idOrPrefix);
    if (!isTaskQueued(target)) {
      throw new ServiceError(
        'TASK_NOT_QUEUED',
        `Task "${target.title}" is not in the priority queue; jump it first before moving`,
        400,
      );
    }
    const nextTasks = moveQueuedTaskByOffset(tasks, target.id, delta);
    const saved = await this.store.writeTasks(nextTasks);
    return resolveTaskOrThrow(saved, target.id);
  }

  async deleteTask(idOrPrefix: string): Promise<ScheduleTask> {
    const tasks = await this.store.readTasks();
    const target = resolveTaskOrThrow(tasks, idOrPrefix);
    const nextTasks = normalizeQueueOrders(tasks.filter((task) => task.id !== target.id));
    await this.store.writeTasks(nextTasks);
    return target;
  }

  async clearCompleted(): Promise<{ removedCount: number; tasks: ScheduleTask[] }> {
    const tasks = await this.store.readTasks();
    const remaining = tasks.filter((task) => !isTaskCompleted(task));
    const removedCount = tasks.length - remaining.length;
    const saved = await this.store.writeTasks(remaining);
    return { removedCount, tasks: sortTasksForSchedule(saved) };
  }

  async replaceAllTasks(tasks: readonly ScheduleTask[]): Promise<ScheduleTask[]> {
    const saved = await this.store.writeTasks(tasks);
    return sortTasksForSchedule(saved);
  }

  async getStats(now: Date = new Date()): Promise<ScheduleStats> {
    const tasks = await this.store.readTasks();
    const { queued, scheduled, completed } = partitionScheduleTasks(tasks);
    const active = [...queued, ...scheduled];
    let inProgress = 0;
    let blocked = 0;
    let inReview = 0;
    let todo = 0;
    let overdue = 0;
    let dueToday = 0;

    for (const task of active) {
      if (task.status === 'in_progress') {
        inProgress += 1;
      } else if (task.status === 'blocked') {
        blocked += 1;
      } else if (task.status === 'in_review') {
        inReview += 1;
      } else {
        todo += 1;
      }
      const meta = describeDeadline(task.deadline, now);
      if (meta.urgency === 'overdue') {
        overdue += 1;
      } else if (meta.urgency === 'today') {
        dueToday += 1;
      }
    }

    return {
      total: tasks.length,
      active: active.length,
      inProgress,
      blocked,
      inReview,
      todo,
      done: completed.length,
      queued: queued.length,
      overdue,
      dueToday,
    };
  }
}
