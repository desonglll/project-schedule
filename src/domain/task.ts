import {
  addDaysToIsoDate,
  addMinutesFromNow,
  combineLocalDateAndTime,
  type DomainLocale,
  formatLocalIsoDate,
  normalizeDeadlineInput,
} from './deadline.ts';

export const TASK_STATUSES = ['todo', 'in_progress', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type ActiveTaskStatus = Exclude<TaskStatus, 'done'>;

export type TaskFilter = 'all' | 'active' | 'in_progress' | 'todo' | 'done';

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
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface CreateTaskInput {
  title: string;
  deadline: string;
  status?: ActiveTaskStatus;
  jumpToFront?: boolean;
}

export interface UpdateTaskPatch {
  title?: string;
  deadline?: string;
}

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: '待开始',
  in_progress: '进行中',
  done: '已完成',
};

export function isTaskCompleted(task: ScheduleTask): boolean {
  return task.status === 'done';
}

export function isTaskQueued(task: ScheduleTask): boolean {
  return task.status !== 'done' && task.queueOrder !== null;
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
    throw new Error('任务标题不能为空');
  }
  const normalizedDeadline = normalizeDeadlineInput(input.deadline, nowDate);
  const activeStatus: ActiveTaskStatus = input.status ?? 'todo';

  return {
    id,
    title,
    deadline: normalizedDeadline,
    status: activeStatus,
    previousActiveStatus: activeStatus,
    queueOrder: input.jumpToFront ? 0 : null,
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
    throw new Error('任务标题不能为空');
  }
  const nextDeadline =
    patch.deadline !== undefined ? normalizeDeadlineInput(patch.deadline, nowDate) : task.deadline;

  if (nextTitle === task.title && nextDeadline === task.deadline) {
    return task;
  }

  return {
    ...task,
    title: nextTitle,
    deadline: nextDeadline,
    updatedAt: nowIso,
  };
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
    return {
      ...task,
      status: 'done',
      previousActiveStatus: task.status === 'in_progress' ? 'in_progress' : 'todo',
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
