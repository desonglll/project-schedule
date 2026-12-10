import {
  addDaysToIsoDate,
  addMinutesFromNow,
  combineLocalDateAndTime,
  type DomainLocale,
  formatLocalIsoDate,
  normalizeDeadlineInput,
} from './deadline.ts';
import { normalizeProjectName, normalizeWorkItemName } from './project.ts';
import {
  normalizeSkillMode,
  normalizeSkillRefList,
  normalizeSkillRules,
  type SkillRef,
  type TaskSkillMode,
} from './skill.ts';

export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'in_review', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type ActiveTaskStatus = Exclude<TaskStatus, 'done'>;

export type TaskFilter =
  | 'all'
  | 'active'
  | 'in_progress'
  | 'blocked'
  | 'in_review'
  | 'todo'
  | 'done';

export interface TaskSubtask {
  id: string;
  title: string;
  completed: boolean;
  createdAt: string;
}

export interface TaskAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  /** Disk-backed API URL (/api/v1/attachments/<file>), relative path, or data: URL */
  url: string;
  /** Optional relative file name under the attachments directory (e.g. "att-123-spec.png") */
  storageFileName?: string;
  /** Inline base64 data URL used in browser-only localStorage mode */
  dataUrl?: string;
  createdAt: string;
}

export interface ScheduleTask {
  id: string;
  title: string;
  /** Canonical RFC 3339 / ISO 8601 datetime with timezone offset, e.g. 2026-12-08T18:00:00+08:00 */
  deadline: string;
  status: TaskStatus;
  previousActiveStatus: ActiveTaskStatus;
  /**
   * Non-null indicates this task has jumped ahead of the automatic deadline sort.
   * Values are normalized to contiguous 0-based integers across active queued tasks.
   */
  queueOrder: number | null;
  /** Optional parent task ID (1-level Subtask hierarchy: Project → Milestone → Task → Subtask) */
  parentId?: string;
  /** Optional project group name (e.g. "MinuteX", "Infra") */
  project?: string;
  /** Optional parent work item / group name under a project (e.g. "Auth", "Billing") */
  workItem?: string;
  /** Optional rich task details (context, acceptance criteria, notes) stored as standard Markdown */
  details?: string;
  /** Optional detailed AI development execution plan (architecture, file changes, steps, verification) stored as Markdown */
  plan?: string;
  /** @deprecated Legacy embedded checklist subtasks; automatically migrated to child ScheduleTasks with parentId */
  subtasks?: TaskSubtask[];
  /** Optional image or file attachments associated with this task */
  attachments?: TaskAttachment[];
  /** Optional task-level AI skills (merged with milestone skills by default, or overrides when skillMode='override') */
  skills?: SkillRef[];
  /** Optional task-level inline execution rules */
  skillRules?: string;
  /** 'inherit' (default: merge milestone + task) | 'override' (ignore milestone skills for this task) */
  skillMode?: TaskSkillMode;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface CreateTaskInput {
  title: string;
  deadline?: string;
  status?: ActiveTaskStatus;
  jumpToFront?: boolean;
  parentId?: string;
  project?: string;
  workItem?: string;
  details?: string;
  plan?: string;
  subtasks?: TaskSubtask[];
  attachments?: TaskAttachment[];
  skills?: SkillRef[];
  skillRules?: string;
  skillMode?: TaskSkillMode;
}

export interface UpdateTaskPatch {
  title?: string;
  deadline?: string;
  parentId?: string | null;
  project?: string | null;
  workItem?: string | null;
  details?: string;
  plan?: string;
  subtasks?: TaskSubtask[];
  attachments?: TaskAttachment[];
  skills?: SkillRef[] | null;
  skillRules?: string | null;
  skillMode?: TaskSkillMode | null;
}

export function createSubtask(
  title: string,
  nowIso: string = new Date().toISOString(),
): TaskSubtask {
  const trimmed = title.trim();
  if (!trimmed) {
    throw new Error('Subtask title cannot be empty');
  }
  return {
    id: `sub-${createTaskId().slice(0, 12)}`,
    title: trimmed,
    completed: false,
    createdAt: nowIso,
  };
}

export function normalizeParentId(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function isSubtask(task: Pick<ScheduleTask, 'parentId'>): boolean {
  return Boolean(normalizeParentId(task.parentId));
}

export function buildChildrenByParentMap(
  tasks: readonly ScheduleTask[],
): Map<string, ScheduleTask[]> {
  const map = new Map<string, ScheduleTask[]>();
  for (const task of tasks) {
    if (!task.parentId) continue;
    const list = map.get(task.parentId);
    if (list) {
      list.push(task);
    } else {
      map.set(task.parentId, [task]);
    }
  }
  return map;
}

export function matchesTaskSearch(
  task: ScheduleTask,
  children: readonly ScheduleTask[] | undefined,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) return true;
  if (task.title.toLowerCase().includes(normalizedQuery)) return true;
  if (task.details?.toLowerCase().includes(normalizedQuery)) return true;
  if (task.plan?.toLowerCase().includes(normalizedQuery)) return true;
  if (task.project?.toLowerCase().includes(normalizedQuery)) return true;
  if (task.workItem?.toLowerCase().includes(normalizedQuery)) return true;
  if (children && children.length > 0) {
    return children.some(
      (child) =>
        child.title.toLowerCase().includes(normalizedQuery) ||
        Boolean(child.details?.toLowerCase().includes(normalizedQuery)),
    );
  }
  return false;
}

export function getChildTasks(tasks: readonly ScheduleTask[], parentId: string): ScheduleTask[] {
  return tasks
    .filter((item) => item.parentId === parentId)
    .sort((a, b) => {
      if (a.createdAt !== b.createdAt) {
        return a.createdAt.localeCompare(b.createdAt);
      }
      return a.id.localeCompare(b.id);
    });
}

export interface SubtaskProgressSummary {
  completed: number;
  total: number;
  inProgress: number;
  blocked: number;
  inReview: number;
}

export function getSubtaskProgress(
  task: Pick<ScheduleTask, 'id' | 'subtasks'> | Pick<ScheduleTask, 'subtasks'>,
  allTasks?: readonly ScheduleTask[],
): SubtaskProgressSummary {
  if (allTasks && 'id' in task && task.id) {
    let completed = 0;
    let inProgress = 0;
    let blocked = 0;
    let inReview = 0;
    let total = 0;
    for (const item of allTasks) {
      if (item.parentId !== task.id) continue;
      total += 1;
      if (item.status === 'done') completed += 1;
      else if (item.status === 'in_progress') inProgress += 1;
      else if (item.status === 'blocked') blocked += 1;
      else if (item.status === 'in_review') inReview += 1;
    }
    if (total > 0) {
      return { completed, total, inProgress, blocked, inReview };
    }
  }
  const list = task.subtasks ?? [];
  let completed = 0;
  for (const item of list) {
    if (item.completed) {
      completed += 1;
    }
  }
  return { completed, total: list.length, inProgress: 0, blocked: 0, inReview: 0 };
}

/**
 * Losslessly migrates legacy embedded `task.subtasks[]` into first-class child `ScheduleTask` items
 * linked via `parentId`, and enforces 1-level hierarchy integrity (removes self/dangling links and
 * flattens any >1-level nesting to the root parent). Idempotent.
 */
export function migrateLegacySubtasks(tasks: readonly ScheduleTask[]): {
  tasks: ScheduleTask[];
  migrated: boolean;
} {
  let migrated = false;
  const existingIds = new Set<string>(tasks.map((t) => t.id));
  const nextTasks: ScheduleTask[] = [];

  for (const task of tasks) {
    const legacyList = task.subtasks;
    if (legacyList && legacyList.length > 0) {
      migrated = true;
      const parentCopy: ScheduleTask = { ...task };
      delete parentCopy.subtasks;
      nextTasks.push(parentCopy);

      const parentIdForChildren = normalizeParentId(task.parentId) ?? task.id;
      for (const [subIndex, sub] of legacyList.entries()) {
        const subTitle = sub.title.trim();
        if (!subTitle) continue;
        let childId = sub.id.trim() || `sub-${parentIdForChildren.slice(0, 8)}-${subIndex + 1}`;
        if (existingIds.has(childId)) {
          let suffix = 2;
          let candidate = `${childId}-${suffix}`;
          while (existingIds.has(candidate)) {
            suffix += 1;
            candidate = `${childId}-${suffix}`;
          }
          childId = candidate;
        }
        existingIds.add(childId);
        const createdAt = sub.createdAt || task.createdAt;
        const completed = Boolean(sub.completed);
        nextTasks.push({
          id: childId,
          title: subTitle,
          deadline: task.deadline,
          status: completed ? 'done' : 'todo',
          previousActiveStatus: 'todo',
          queueOrder: null,
          parentId: parentIdForChildren,
          ...(task.project !== undefined ? { project: task.project } : {}),
          ...(task.workItem !== undefined ? { workItem: task.workItem } : {}),
          createdAt,
          updatedAt: task.updatedAt,
          completedAt: completed ? (task.completedAt ?? task.updatedAt) : null,
        });
      }
    } else {
      nextTasks.push(task);
    }
  }

  // Enforce 1-level hierarchy & clean up dangling/self/cyclic parentId links
  const byId = new Map(nextTasks.map((t) => [t.id, t]));
  const sanitized = nextTasks.map((task) => {
    const pid = normalizeParentId(task.parentId);
    if (!pid) {
      if (task.parentId !== undefined) {
        migrated = true;
        const copy = { ...task };
        delete copy.parentId;
        return copy;
      }
      return task;
    }
    if (pid === task.id || !byId.has(pid)) {
      migrated = true;
      const copy = { ...task };
      delete copy.parentId;
      return copy;
    }

    // Walk ancestor chain to flatten >1-level nesting and detect cycles
    const visited = new Set<string>([task.id]);
    let currentId: string = pid;
    let isCycle = false;
    while (true) {
      if (visited.has(currentId)) {
        isCycle = true;
        break;
      }
      visited.add(currentId);
      const ancestor = byId.get(currentId);
      if (!ancestor) {
        isCycle = true;
        break;
      }
      const nextAncestorId = normalizeParentId(ancestor.parentId);
      if (!nextAncestorId || !byId.has(nextAncestorId)) {
        break;
      }
      currentId = nextAncestorId;
    }

    if (isCycle) {
      migrated = true;
      const copy = { ...task };
      delete copy.parentId;
      return copy;
    }
    if (currentId !== pid) {
      migrated = true;
      return { ...task, parentId: currentId };
    }
    return task;
  });

  return { tasks: sanitized, migrated };
}

export function sanitizeAttachmentFileName(rawName: string): string {
  const base = rawName.trim().replace(/^.*[/\\]/, '');
  const cleaned = base
    .replace(/[^a-zA-Z0-9._\-\u4e00-\u9fff\u3040-\u30ff]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'attachment';
}

export function isImageAttachment(attachment: Pick<TaskAttachment, 'mimeType' | 'name'>): boolean {
  if (attachment.mimeType.toLowerCase().startsWith('image/')) {
    return true;
  }
  return /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(attachment.name);
}

function normalizeDetails(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const normalized = value.replace(/\r\n/g, '\n').trim();
  return normalized.length > 0 ? normalized : undefined;
}

function normalizeAttachments(
  value: readonly TaskAttachment[] | undefined,
): TaskAttachment[] | undefined {
  if (!value || value.length === 0) {
    return undefined;
  }
  return [...value];
}

function normalizeSubtasks(value: readonly TaskSubtask[] | undefined): TaskSubtask[] | undefined {
  if (!value || value.length === 0) {
    return undefined;
  }
  const cleaned = value
    .map((item) => ({ ...item, title: item.title.trim() }))
    .filter((item) => item.title.length > 0);
  return cleaned.length > 0 ? cleaned : undefined;
}

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: '待开始',
  in_progress: '进行中',
  blocked: '阻塞',
  in_review: '待验收',
  done: '已完成',
};

export function formatTaskNoteEntry(note: string, now: Date = new Date()): string {
  const cleaned = note.replace(/\r\n/g, '\n').trim();
  if (!cleaned) {
    throw new Error('Note text cannot be empty');
  }
  const datePart = formatLocalIsoDate(now);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `- [${datePart} ${hh}:${mm}] ${cleaned}`;
}

export function appendTaskNote(
  task: ScheduleTask,
  note: string,
  now: Date = new Date(),
): ScheduleTask {
  const entry = formatTaskNoteEntry(note, now);
  const existing = task.details?.trim();
  const nextDetails = existing ? `${existing}\n${entry}` : entry;
  return applyTaskPatch(task, { details: nextDetails }, now);
}

export function isTaskCompleted(task: ScheduleTask): boolean {
  return task.status === 'done';
}

export function isTaskQueued(task: ScheduleTask): boolean {
  return task.status !== 'done' && !isSubtask(task) && task.queueOrder !== null;
}

export function createTaskId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `task-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createScheduleTask(
  input: CreateTaskInput,
  now: Date | string = new Date(),
  id: string = createTaskId(),
): ScheduleTask {
  const nowDate = typeof now === 'string' ? new Date(now) : now;
  const nowIso = typeof now === 'string' ? now : nowDate.toISOString();

  const title = input.title.trim();
  if (!title) {
    throw new Error('Task title cannot be empty');
  }
  const normalizedDeadline =
    input.deadline !== undefined
      ? normalizeDeadlineInput(input.deadline, nowDate)
      : formatLocalIsoDate(nowDate);
  const activeStatus: ActiveTaskStatus = input.status ?? 'todo';

  const parentId = normalizeParentId(input.parentId);
  const project = normalizeProjectName(input.project);
  const workItem = normalizeWorkItemName(input.workItem);
  const details = normalizeDetails(input.details);
  const plan = normalizeDetails(input.plan);
  const subtasks = normalizeSubtasks(input.subtasks);
  const attachments = normalizeAttachments(input.attachments);
  const skills = input.skills !== undefined ? normalizeSkillRefList(input.skills) : undefined;
  const skillRules = normalizeSkillRules(input.skillRules);
  const skillMode = normalizeSkillMode(input.skillMode);

  return {
    id,
    title,
    deadline: normalizedDeadline,
    status: activeStatus,
    previousActiveStatus: activeStatus,
    queueOrder: parentId ? null : input.jumpToFront ? 0 : null,
    ...(parentId !== undefined ? { parentId } : {}),
    ...(project !== undefined ? { project } : {}),
    ...(workItem !== undefined ? { workItem } : {}),
    ...(details !== undefined ? { details } : {}),
    ...(plan !== undefined ? { plan } : {}),
    ...(subtasks !== undefined ? { subtasks } : {}),
    ...(attachments !== undefined ? { attachments } : {}),
    ...(skills && skills.length > 0 ? { skills } : {}),
    ...(skillRules !== undefined ? { skillRules } : {}),
    ...(skillMode === 'override' ? { skillMode } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: null,
  };
}

export function applyTaskPatch(
  task: ScheduleTask,
  patch: UpdateTaskPatch,
  now: Date | string = new Date(),
): ScheduleTask {
  const nowDate = typeof now === 'string' ? new Date(now) : now;
  const nowIso = typeof now === 'string' ? now : nowDate.toISOString();

  const nextTitle = patch.title !== undefined ? patch.title.trim() : task.title;
  if (!nextTitle) {
    throw new Error('Task title cannot be empty');
  }
  const nextDeadline =
    patch.deadline !== undefined ? normalizeDeadlineInput(patch.deadline, nowDate) : task.deadline;
  const rawNextParentId =
    patch.parentId !== undefined ? normalizeParentId(patch.parentId) : task.parentId;
  const nextParentId = rawNextParentId === task.id ? undefined : rawNextParentId;
  const nextProject =
    patch.project !== undefined ? normalizeProjectName(patch.project) : task.project;
  const nextWorkItem =
    patch.workItem !== undefined ? normalizeWorkItemName(patch.workItem) : task.workItem;
  const nextDetails = patch.details !== undefined ? normalizeDetails(patch.details) : task.details;
  const nextPlan = patch.plan !== undefined ? normalizeDetails(patch.plan) : task.plan;
  const nextSubtasks =
    patch.subtasks !== undefined ? normalizeSubtasks(patch.subtasks) : task.subtasks;
  const nextAttachments =
    patch.attachments !== undefined ? normalizeAttachments(patch.attachments) : task.attachments;
  const nextSkillsRaw =
    patch.skills !== undefined
      ? patch.skills === null
        ? []
        : normalizeSkillRefList(patch.skills)
      : task.skills;
  const nextSkills = nextSkillsRaw && nextSkillsRaw.length > 0 ? nextSkillsRaw : undefined;
  const nextSkillRules =
    patch.skillRules !== undefined ? normalizeSkillRules(patch.skillRules) : task.skillRules;
  const nextSkillModeRaw =
    patch.skillMode !== undefined
      ? patch.skillMode === null
        ? undefined
        : normalizeSkillMode(patch.skillMode)
      : task.skillMode;
  const nextSkillMode = nextSkillModeRaw === 'override' ? 'override' : undefined;

  const sameParentId = nextParentId === task.parentId;
  const sameProject = nextProject === task.project;
  const sameWorkItem = nextWorkItem === task.workItem;
  const sameDetails = nextDetails === task.details;
  const samePlan = nextPlan === task.plan;
  const sameSubtasks =
    patch.subtasks === undefined ||
    JSON.stringify(nextSubtasks ?? []) === JSON.stringify(task.subtasks ?? []);
  const sameAttachments =
    patch.attachments === undefined ||
    JSON.stringify(nextAttachments ?? []) === JSON.stringify(task.attachments ?? []);
  const sameSkills =
    patch.skills === undefined ||
    JSON.stringify(nextSkills ?? []) === JSON.stringify(task.skills ?? []);
  const sameSkillRules = nextSkillRules === task.skillRules;
  const sameSkillMode = nextSkillMode === (task.skillMode === 'override' ? 'override' : undefined);

  if (
    nextTitle === task.title &&
    nextDeadline === task.deadline &&
    sameParentId &&
    sameProject &&
    sameWorkItem &&
    sameDetails &&
    samePlan &&
    sameSubtasks &&
    sameAttachments &&
    sameSkills &&
    sameSkillRules &&
    sameSkillMode
  ) {
    return task;
  }

  const nextTask: ScheduleTask = {
    ...task,
    title: nextTitle,
    deadline: nextDeadline,
    queueOrder: nextParentId ? null : task.queueOrder,
    updatedAt: nowIso,
  };
  if (nextParentId !== undefined) {
    nextTask.parentId = nextParentId;
  } else {
    delete nextTask.parentId;
  }
  if (nextProject !== undefined) {
    nextTask.project = nextProject;
  } else {
    delete nextTask.project;
  }
  if (nextWorkItem !== undefined) {
    nextTask.workItem = nextWorkItem;
  } else {
    delete nextTask.workItem;
  }
  if (nextDetails !== undefined) {
    nextTask.details = nextDetails;
  } else {
    delete nextTask.details;
  }
  if (nextPlan !== undefined) {
    nextTask.plan = nextPlan;
  } else {
    delete nextTask.plan;
  }
  if (nextSubtasks !== undefined) {
    nextTask.subtasks = nextSubtasks;
  } else {
    delete nextTask.subtasks;
  }
  if (nextAttachments !== undefined) {
    nextTask.attachments = nextAttachments;
  } else {
    delete nextTask.attachments;
  }
  if (nextSkills !== undefined) {
    nextTask.skills = nextSkills;
  } else {
    delete nextTask.skills;
  }
  if (nextSkillRules !== undefined) {
    nextTask.skillRules = nextSkillRules;
  } else {
    delete nextTask.skillRules;
  }
  if (nextSkillMode !== undefined) {
    nextTask.skillMode = nextSkillMode;
  } else {
    delete nextTask.skillMode;
  }
  return nextTask;
}

export function transitionTaskStatus(
  task: ScheduleTask,
  nextStatus: TaskStatus,
  nowIso: string = new Date().toISOString(),
): ScheduleTask {
  if (task.status === nextStatus) {
    return task;
  }

  if (nextStatus === 'done') {
    const prevActive: ActiveTaskStatus =
      task.status === 'done' ? task.previousActiveStatus : task.status;
    return {
      ...task,
      status: 'done',
      previousActiveStatus: prevActive,
      queueOrder: null,
      completedAt: nowIso,
      updatedAt: nowIso,
    };
  }

  return {
    ...task,
    status: nextStatus,
    previousActiveStatus: nextStatus,
    completedAt: null,
    updatedAt: nowIso,
  };
}

export function toggleTaskCompletion(
  task: ScheduleTask,
  nowIso: string = new Date().toISOString(),
): ScheduleTask {
  if (task.status === 'done') {
    return transitionTaskStatus(task, task.previousActiveStatus, nowIso);
  }
  return transitionTaskStatus(task, 'done', nowIso);
}

export const STARTER_TASK_IDS = ['starter-1', 'starter-2', 'starter-3', 'starter-4'] as const;

export function isStarterTaskId(id: string): boolean {
  return (STARTER_TASK_IDS as readonly string[]).includes(id);
}

export function isUntouchedStarterTasks(tasks: readonly ScheduleTask[]): boolean {
  if (tasks.length !== STARTER_TASK_IDS.length) {
    return false;
  }
  return STARTER_TASK_IDS.every((starterId) => {
    const task = tasks.find((item) => item.id === starterId);
    return task !== undefined && task.createdAt === task.updatedAt;
  });
}

export function createStarterTasks(
  now: Date = new Date(),
  locale: DomainLocale = 'en',
): ScheduleTask[] {
  const todayIso = formatLocalIsoDate(now);
  const baseTime = now.toISOString();
  const titles =
    locale === 'zh-CN'
      ? [
          '完成核心接口联调与异常兜底检查',
          '整理本周版本发布清单与回滚预案',
          '评审二期排期与人力依赖风险',
          '初始化项目工程规范与 CI 检查项',
        ]
      : locale === 'ja'
        ? [
            'コア API 結合とエラーフォールバックを確認する',
            '今週のリリース手順とロールバック計画を整理する',
            'フェーズ 2 のスケジュールと依存リスクをレビューする',
            'プロジェクト規約と CI チェックを初期化する',
          ]
        : [
            'Finish core API integration and error fallbacks',
            'Prepare weekly release checklist and rollback plan',
            'Review phase 2 milestones and dependency risks',
            'Set up project conventions and CI checks',
          ];

  return [
    {
      id: 'starter-1',
      title: titles[0] ?? 'Finish core API integration',
      deadline: addMinutesFromNow(180, now),
      status: 'in_progress',
      previousActiveStatus: 'in_progress',
      queueOrder: 0,
      createdAt: baseTime,
      updatedAt: baseTime,
      completedAt: null,
    },
    {
      id: 'starter-2',
      title: titles[1] ?? 'Prepare weekly release checklist',
      deadline: combineLocalDateAndTime(todayIso, 18, 0),
      status: 'todo',
      previousActiveStatus: 'todo',
      queueOrder: null,
      createdAt: baseTime,
      updatedAt: baseTime,
      completedAt: null,
    },
    {
      id: 'starter-3',
      title: titles[2] ?? 'Review phase 2 milestones',
      deadline: addDaysToIsoDate(todayIso, 2),
      status: 'todo',
      previousActiveStatus: 'todo',
      queueOrder: null,
      createdAt: baseTime,
      updatedAt: baseTime,
      completedAt: null,
    },
    {
      id: 'starter-4',
      title: titles[3] ?? 'Set up project conventions and CI checks',
      deadline: addDaysToIsoDate(todayIso, -1),
      status: 'done',
      previousActiveStatus: 'in_progress',
      queueOrder: null,
      createdAt: baseTime,
      updatedAt: baseTime,
      completedAt: baseTime,
    },
  ];
}
