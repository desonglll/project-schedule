import { addDaysToIsoDate, formatLocalIsoDate, isValidIsoDate } from './deadline';

export const TASK_STATUSES = ['todo', 'in_progress', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type ActiveTaskStatus = Exclude<TaskStatus, 'done'>;

export type TaskFilter = 'all' | 'active' | 'in_progress' | 'todo' | 'done';

export interface ScheduleTask {
  id: string;
  title: string;
  /** ISO calendar date: YYYY-MM-DD */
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
  nowIso: string = new Date().toISOString(),
  id: string = createTaskId(),
): ScheduleTask {
  const title = input.title.trim();
  if (!title) {
    throw new Error('任务标题不能为空');
  }
  if (!isValidIsoDate(input.deadline)) {
    throw new Error('截止日期格式无效，应为 YYYY-MM-DD');
  }

  const activeStatus: ActiveTaskStatus = input.status ?? 'todo';
  return {
    id,
    title,
    deadline: input.deadline,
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
  nowIso: string = new Date().toISOString(),
): ScheduleTask {
  const nextTitle = patch.title !== undefined ? patch.title.trim() : task.title;
  if (!nextTitle) {
    throw new Error('任务标题不能为空');
  }
  const nextDeadline = patch.deadline ?? task.deadline;
  if (!isValidIsoDate(nextDeadline)) {
    throw new Error('截止日期格式无效，应为 YYYY-MM-DD');
  }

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

export function createStarterTasks(todayIso: string = formatLocalIsoDate()): ScheduleTask[] {
  const baseTime = new Date().toISOString();
  return [
    {
      id: 'starter-1',
      title: '完成核心接口联调与异常兜底检查',
      deadline: addDaysToIsoDate(todayIso, 1),
      status: 'in_progress',
      previousActiveStatus: 'in_progress',
      queueOrder: 0,
      createdAt: baseTime,
      updatedAt: baseTime,
      completedAt: null,
    },
    {
      id: 'starter-2',
      title: '整理本周版本发布清单与回滚预案',
      deadline: todayIso,
      status: 'todo',
      previousActiveStatus: 'todo',
      queueOrder: null,
      createdAt: baseTime,
      updatedAt: baseTime,
      completedAt: null,
    },
    {
      id: 'starter-3',
      title: '评审二期排期与人力依赖风险',
      deadline: addDaysToIsoDate(todayIso, 3),
      status: 'todo',
      previousActiveStatus: 'todo',
      queueOrder: null,
      createdAt: baseTime,
      updatedAt: baseTime,
      completedAt: null,
    },
    {
      id: 'starter-4',
      title: '初始化项目工程规范与 CI 检查项',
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
