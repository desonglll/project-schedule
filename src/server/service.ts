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
  buildMilestoneSkillKey,
  findMilestoneSkillConfig,
  type MilestoneSkillConfig,
  normalizeSkillRefList,
  normalizeSkillRules,
  type ResolvedSkillContext,
  resolveEffectiveSkills,
  type SkillRef,
  type TaskSkillMode,
  type UpsertMilestoneSkillInput,
} from '../domain/skill.ts';
import {
  type ActiveTaskStatus,
  appendTaskNote,
  applyTaskPatch,
  type CreateTaskInput,
  createScheduleTask,
  getChildTasks,
  isTaskCompleted,
  isTaskQueued,
  migrateLegacySubtasks,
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
  parentId?: string;
  project?: string;
  workItem?: string;
  q?: string;
}

export interface CreateSubtaskDraftInput {
  title: string;
  deadline?: string;
  status?: ActiveTaskStatus;
  details?: string;
  plan?: string;
  skills?: SkillRef[];
  skillRules?: string;
  skillMode?: TaskSkillMode;
}

export interface CreateTaskServiceInput extends CreateTaskInput {
  childTasks?: CreateSubtaskDraftInput[];
}

export interface SubtaskMutationInput {
  op: 'add' | 'done' | 'undone' | 'toggle' | 'rm';
  title?: string;
  details?: string;
  plan?: string;
  deadline?: string;
  status?: ActiveTaskStatus;
  target?: string;
  ifUnmodifiedSince?: string;
}

export interface SubtaskMutationResult {
  task: ScheduleTask;
  subtask?: ScheduleTask;
  subtasks: ScheduleTask[];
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
  readMilestoneSkills?(): Promise<MilestoneSkillConfig[]>;
  writeMilestoneSkills?(configs: readonly MilestoneSkillConfig[]): Promise<MilestoneSkillConfig[]>;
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

    const parentFilter = options.parentId?.trim();
    let resolvedParentId: string | undefined;
    if (parentFilter && parentFilter !== '__none__') {
      resolvedParentId = resolveTaskOrThrow(tasks, parentFilter).id;
    }

    return sorted.filter((task) => {
      if (parentFilter === '__none__' && task.parentId) {
        return false;
      }
      if (resolvedParentId && task.parentId !== resolvedParentId) {
        return false;
      }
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

  private appendTaskAndChildren(
    existingTasks: readonly ScheduleTask[],
    input: CreateTaskServiceInput,
    now: Date,
  ): { tasks: ScheduleTask[]; parent: ScheduleTask; children: ScheduleTask[] } {
    let tasks = [...existingTasks];
    let resolvedParent: ScheduleTask | undefined;
    if (input.parentId?.trim()) {
      resolvedParent = resolveTaskOrThrow(tasks, input.parentId);
      if (resolvedParent.parentId) {
        throw new ServiceError(
          'VALIDATION_ERROR',
          'Subtasks cannot be nested more than 1 level deep',
          400,
        );
      }
    }

    const legacySubs = input.subtasks ?? [];
    const richChildren = input.childTasks ?? [];
    if (resolvedParent && (legacySubs.length > 0 || richChildren.length > 0)) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'Subtasks cannot contain nested subtasks (max 1 level)',
        400,
      );
    }

    let created: ScheduleTask;
    try {
      created = createScheduleTask(
        {
          title: input.title,
          deadline: input.deadline ?? resolvedParent?.deadline,
          status: input.status,
          jumpToFront: resolvedParent ? false : input.jumpToFront,
          parentId: resolvedParent?.id,
          project: input.project ?? resolvedParent?.project,
          workItem: input.workItem ?? resolvedParent?.workItem,
          details: input.details,
          plan: input.plan,
          attachments: input.attachments,
          skills: input.skills,
          skillRules: input.skillRules,
          skillMode: input.skillMode,
        },
        now,
      );
    } catch (error) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        error instanceof Error ? error.message : 'Invalid task parameters',
        400,
      );
    }

    tasks = addTaskWithQueueHandling(tasks, created);
    const createdChildren: ScheduleTask[] = [];

    const childDrafts: CreateSubtaskDraftInput[] =
      richChildren.length > 0
        ? richChildren
        : legacySubs.map((sub) => ({
            title: sub.title,
            status: sub.completed ? undefined : 'todo',
          }));

    for (let i = 0; i < childDrafts.length; i += 1) {
      const draft = childDrafts[i];
      if (!draft?.title.trim()) continue;
      // Offset createdAt by 1ms per child to preserve declaration order deterministically
      const childNow = new Date(now.getTime() + i + 1);
      let childTask: ScheduleTask;
      try {
        childTask = createScheduleTask(
          {
            title: draft.title,
            deadline: draft.deadline ?? created.deadline,
            status: draft.status ?? 'todo',
            parentId: created.id,
            project: created.project,
            workItem: created.workItem,
            details: draft.details,
            plan: draft.plan,
            skills: draft.skills,
            skillRules: draft.skillRules,
            skillMode: draft.skillMode,
          },
          childNow,
        );
      } catch (error) {
        throw new ServiceError(
          'VALIDATION_ERROR',
          error instanceof Error ? error.message : 'Invalid subtask parameters',
          400,
        );
      }
      const legacyMatch = richChildren.length === 0 ? legacySubs[i] : undefined;
      if (legacyMatch?.completed) {
        childTask = transitionTaskStatus(childTask, 'done', childNow.toISOString());
      }
      tasks.push(childTask);
      createdChildren.push(childTask);
    }

    return { tasks, parent: created, children: createdChildren };
  }

  async createTask(input: CreateTaskServiceInput): Promise<ScheduleTask> {
    const tasks = await this.store.readTasks();
    const { tasks: nextTasks, parent } = this.appendTaskAndChildren(tasks, input, new Date());
    const saved = await this.store.writeTasks(nextTasks);
    return resolveTaskOrThrow(saved, parent.id);
  }

  async createBatchTasks(inputs: readonly CreateTaskServiceInput[]): Promise<ScheduleTask[]> {
    if (inputs.length === 0) {
      return [];
    }
    let tasks = await this.store.readTasks();
    const createdIds: string[] = [];
    const baseMs = Date.now();
    for (let i = 0; i < inputs.length; i += 1) {
      const input = inputs[i];
      if (!input) continue;
      const stepNow = new Date(baseMs + i * 100);
      const res = this.appendTaskAndChildren(tasks, input, stepNow);
      tasks = res.tasks;
      createdIds.push(res.parent.id, ...res.children.map((c) => c.id));
    }
    const saved = await this.store.writeTasks(tasks);
    const idSet = new Set(createdIds);
    return sortTasksForSchedule(saved.filter((t) => idSet.has(t.id)));
  }

  async listMilestoneSkills(
    options: { project?: string; workItem?: string } = {},
  ): Promise<MilestoneSkillConfig[]> {
    const list = (await this.store.readMilestoneSkills?.()) ?? [];
    const projectFilter = options.project?.trim();
    const workItemFilter = options.workItem?.trim();
    return list.filter((cfg) => {
      if (projectFilter === UNASSIGNED_PROJECT_FILTER) {
        if (cfg.project) return false;
      } else if (projectFilter) {
        if ((cfg.project ?? '').toLowerCase() !== projectFilter.toLowerCase()) return false;
      }
      if (workItemFilter && cfg.workItem.toLowerCase() !== workItemFilter.toLowerCase()) {
        return false;
      }
      return true;
    });
  }

  async getMilestoneSkill(
    project: string | null | undefined,
    workItem: string,
  ): Promise<MilestoneSkillConfig | null> {
    const list = (await this.store.readMilestoneSkills?.()) ?? [];
    return findMilestoneSkillConfig(list, project, workItem) ?? null;
  }

  async upsertMilestoneSkill(
    input: UpsertMilestoneSkillInput,
  ): Promise<{ item: MilestoneSkillConfig | null; deleted: boolean }> {
    const workItem = normalizeWorkItemName(input.workItem);
    if (!workItem) {
      throw new ServiceError('VALIDATION_ERROR', 'Milestone (workItem) name is required', 400);
    }
    const project = normalizeProjectName(input.project);
    const key = buildMilestoneSkillKey(project, workItem);
    if (!key) {
      throw new ServiceError('VALIDATION_ERROR', 'Invalid milestone scope', 400);
    }
    const skills = normalizeSkillRefList(input.skills ?? []);
    const rules = normalizeSkillRules(input.rules);
    const existing = (await this.store.readMilestoneSkills?.()) ?? [];
    const remaining = existing.filter((item) => item.key !== key);

    if (skills.length === 0 && !rules) {
      await this.store.writeMilestoneSkills?.(remaining);
      return { item: null, deleted: remaining.length !== existing.length };
    }

    const nextConfig: MilestoneSkillConfig = {
      key,
      ...(project ? { project } : {}),
      workItem,
      skills,
      ...(rules ? { rules } : {}),
      updatedAt: new Date().toISOString(),
    };
    await this.store.writeMilestoneSkills?.([...remaining, nextConfig]);
    return { item: nextConfig, deleted: false };
  }

  async deleteMilestoneSkill(
    project: string | null | undefined,
    workItem: string,
  ): Promise<boolean> {
    const key = buildMilestoneSkillKey(project, workItem);
    if (!key) {
      return false;
    }
    const existing = (await this.store.readMilestoneSkills?.()) ?? [];
    const remaining = existing.filter((item) => item.key !== key);
    if (remaining.length === existing.length) {
      return false;
    }
    await this.store.writeMilestoneSkills?.(remaining);
    return true;
  }

  async resolveTaskSkills(
    task: ScheduleTask,
    allTasks?: readonly ScheduleTask[],
  ): Promise<ResolvedSkillContext> {
    const milestoneSkills = (await this.store.readMilestoneSkills?.()) ?? [];
    let parentTask: ScheduleTask | undefined;
    if (task.parentId) {
      const sourceTasks = allTasks ?? (await this.store.readTasks());
      parentTask = sourceTasks.find((item) => item.id === task.parentId);
    }
    return resolveEffectiveSkills({
      task,
      parentTask,
      milestoneSkills,
    });
  }

  async getNextTask(
    options: {
      project?: string;
      workItem?: string;
      parentId?: string;
      includeInProgress?: boolean;
    } = {},
  ): Promise<{
    task: ScheduleTask | null;
    effectiveSkills: ResolvedSkillContext | null;
    counts: { todo: number; inProgress: number; blocked: number; inReview: number };
  }> {
    const allTasks = await this.store.readTasks();
    let resolvedParentId: string | undefined;
    if (options.parentId?.trim()) {
      resolvedParentId = resolveTaskOrThrow(allTasks, options.parentId).id;
    }
    const scoped = await this.listTasks({
      project: options.project,
      workItem: options.workItem,
      parentId: resolvedParentId,
    });
    const next = pickNextActionableTask(scoped, {
      includeInProgress: options.includeInProgress ?? true,
      parentId: resolvedParentId,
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
    const effectiveSkills = next ? await this.resolveTaskSkills(next, allTasks) : null;
    return { task: next, effectiveSkills, counts: { todo, inProgress, blocked, inReview } };
  }

  async updateTask(
    idOrPrefix: string,
    patch: {
      title?: string;
      deadline?: string;
      status?: TaskStatus;
      parentId?: string | null;
      project?: string | null;
      workItem?: string | null;
      details?: string;
      plan?: string;
      appendNote?: string;
      subtasks?: ScheduleTask['subtasks'];
      attachments?: ScheduleTask['attachments'];
      skills?: SkillRef[] | null;
      skillRules?: string | null;
      skillMode?: TaskSkillMode | null;
      ifUnmodifiedSince?: string;
    },
  ): Promise<ScheduleTask> {
    const tasks = await this.store.readTasks();
    const target = resolveTaskOrThrow(tasks, idOrPrefix);
    assertUnmodifiedSince(target, patch.ifUnmodifiedSince);
    const now = new Date();
    const nowIso = now.toISOString();

    let nextParentIdPatch = patch.parentId;
    let inheritedProject = patch.project;
    let inheritedWorkItem = patch.workItem;
    if (typeof patch.parentId === 'string' && patch.parentId.trim()) {
      const parent = resolveTaskOrThrow(tasks, patch.parentId);
      if (parent.id === target.id) {
        throw new ServiceError('VALIDATION_ERROR', 'A task cannot be its own parent', 400);
      }
      if (parent.parentId) {
        throw new ServiceError(
          'VALIDATION_ERROR',
          'Subtasks cannot be nested more than 1 level deep',
          400,
        );
      }
      if (tasks.some((t) => t.parentId === target.id)) {
        throw new ServiceError(
          'VALIDATION_ERROR',
          'Cannot nest a parent task that already has subtasks',
          400,
        );
      }
      nextParentIdPatch = parent.id;
      if (inheritedProject === undefined && parent.project !== undefined) {
        inheritedProject = parent.project;
      }
      if (inheritedWorkItem === undefined && parent.workItem !== undefined) {
        inheritedWorkItem = parent.workItem;
      }
    }

    let updatedTarget: ScheduleTask;
    try {
      updatedTarget = applyTaskPatch(
        target,
        {
          title: patch.title,
          deadline: patch.deadline,
          parentId: nextParentIdPatch,
          project: inheritedProject,
          workItem: inheritedWorkItem,
          details: patch.details,
          plan: patch.plan,
          subtasks: patch.subtasks,
          attachments: patch.attachments,
          skills: patch.skills,
          skillRules: patch.skillRules,
          skillMode: patch.skillMode,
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

    const scopeChanged =
      !updatedTarget.parentId &&
      (updatedTarget.project !== target.project || updatedTarget.workItem !== target.workItem);

    const mapped = tasks.map((task) => {
      if (task.id === target.id) {
        return updatedTarget;
      }
      if (scopeChanged && task.parentId === target.id) {
        return applyTaskPatch(
          task,
          {
            project: updatedTarget.project ?? null,
            workItem: updatedTarget.workItem ?? null,
          },
          now,
        );
      }
      return task;
    });

    const nextTasks = normalizeQueueOrders(migrateLegacySubtasks(mapped).tasks);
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

  async mutateSubtask(
    idOrPrefix: string,
    input: SubtaskMutationInput,
  ): Promise<SubtaskMutationResult> {
    const tasks = await this.store.readTasks();
    const parent = resolveTaskOrThrow(tasks, idOrPrefix);
    assertUnmodifiedSince(parent, input.ifUnmodifiedSince);

    if (parent.parentId) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'Subtasks cannot contain nested subtasks (max 1 level)',
        400,
      );
    }

    const currentChildren = getChildTasks(tasks, parent.id);
    const now = new Date();
    const nowIso = now.toISOString();
    let nextTasks = [...tasks];
    let mutatedChildId: string | undefined;

    if (input.op === 'add') {
      const title = input.title?.trim();
      if (!title) {
        throw new ServiceError('VALIDATION_ERROR', 'Subtask title cannot be empty', 400);
      }
      let createdChild: ScheduleTask;
      try {
        createdChild = createScheduleTask(
          {
            title,
            deadline: input.deadline ?? parent.deadline,
            status: input.status ?? 'todo',
            parentId: parent.id,
            project: parent.project,
            workItem: parent.workItem,
            details: input.details,
            plan: input.plan,
          },
          now,
        );
      } catch (error) {
        throw new ServiceError(
          'VALIDATION_ERROR',
          error instanceof Error ? error.message : 'Invalid subtask parameters',
          400,
        );
      }
      nextTasks.push(createdChild);
      mutatedChildId = createdChild.id;
    } else {
      const key = input.target?.trim();
      if (!key) {
        throw new ServiceError('MISSING_ARGUMENT', 'Missing subtask index or ID', 400);
      }
      let targetChild: ScheduleTask | undefined;
      if (/^\d+$/.test(key)) {
        const oneBased = Number(key);
        if (oneBased >= 1 && oneBased <= currentChildren.length) {
          targetChild = currentChildren[oneBased - 1];
        }
      } else {
        targetChild = currentChildren.find((c) => c.id === key || c.id.startsWith(key));
      }
      if (!targetChild) {
        throw new ServiceError('SUBTASK_NOT_FOUND', `Subtask not found: ${key}`, 404);
      }
      if (input.op === 'rm') {
        nextTasks = nextTasks.filter((t) => t.id !== targetChild.id);
      } else {
        const updatedChild =
          input.op === 'done'
            ? transitionTaskStatus(targetChild, 'done', nowIso)
            : input.op === 'undone'
              ? transitionTaskStatus(targetChild, 'todo', nowIso)
              : toggleTaskCompletion(targetChild, nowIso);
        nextTasks = nextTasks.map((t) => (t.id === targetChild.id ? updatedChild : t));
        mutatedChildId = updatedChild.id;
      }
    }

    // Touch parent updatedAt so optimistic concurrency & change feeds detect subtask updates
    nextTasks = nextTasks.map((t) => (t.id === parent.id ? { ...t, updatedAt: nowIso } : t));
    const saved = await this.store.writeTasks(normalizeQueueOrders(nextTasks));
    const savedParent = resolveTaskOrThrow(saved, parent.id);
    const savedChildren = getChildTasks(saved, parent.id);
    const savedSubtask = mutatedChildId
      ? savedChildren.find((c) => c.id === mutatedChildId)
      : undefined;

    return {
      task: savedParent,
      ...(savedSubtask ? { subtask: savedSubtask } : {}),
      subtasks: savedChildren,
    };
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
    const nextTasks = normalizeQueueOrders(
      tasks.filter((task) => task.id !== target.id && task.parentId !== target.id),
    );
    await this.store.writeTasks(nextTasks);
    return target;
  }

  async clearCompleted(): Promise<{ removedCount: number; tasks: ScheduleTask[] }> {
    const tasks = await this.store.readTasks();
    const completedTopLevelIds = new Set(
      tasks.filter((task) => !task.parentId && isTaskCompleted(task)).map((t) => t.id),
    );
    const remaining = tasks.filter(
      (task) =>
        !completedTopLevelIds.has(task.id) &&
        !(task.parentId && completedTopLevelIds.has(task.parentId)),
    );
    const removedCount = tasks.length - remaining.length;
    const saved = await this.store.writeTasks(remaining);
    return { removedCount, tasks: sortTasksForSchedule(saved) };
  }

  async replaceAllTasks(tasks: readonly ScheduleTask[]): Promise<ScheduleTask[]> {
    const saved = await this.store.writeTasks(migrateLegacySubtasks(tasks).tasks);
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
