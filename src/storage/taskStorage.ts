import { z } from 'zod';
import { isValidDeadline, normalizeDeadlineInput } from '@/domain/deadline';
import { normalizeQueueOrders } from '@/domain/scheduleSort';
import {
  createStarterTasks,
  type ScheduleTask,
  TASK_STATUSES,
  type TaskFilter,
} from '@/domain/task';

export const STORAGE_KEY = 'project-schedule:state:v1';
export const STORAGE_SCHEMA_VERSION = 1;

const TASK_FILTERS = ['all', 'active', 'in_progress', 'todo', 'done'] as const;

const scheduleTaskSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  deadline: z
    .string()
    .refine(isValidDeadline, 'Invalid deadline datetime')
    .transform((value) => normalizeDeadlineInput(value)),
  status: z.enum(TASK_STATUSES),
  previousActiveStatus: z.enum(['todo', 'in_progress']),
  queueOrder: z.number().int().nonnegative().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  completedAt: z.string().nullable(),
});

const persistedStateSchema = z.object({
  version: z.literal(STORAGE_SCHEMA_VERSION),
  tasks: z.array(scheduleTaskSchema),
  filter: z.enum(TASK_FILTERS).default('all'),
});

export interface PersistedScheduleState {
  version: typeof STORAGE_SCHEMA_VERSION;
  tasks: ScheduleTask[];
  filter: TaskFilter;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): KeyValueStorage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadScheduleState(
  storage: KeyValueStorage | null = getDefaultStorage(),
): PersistedScheduleState {
  const fallback: PersistedScheduleState = {
    version: STORAGE_SCHEMA_VERSION,
    tasks: createStarterTasks(),
    filter: 'all',
  };

  if (!storage) {
    return fallback;
  }

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) {
      return fallback;
    }
    const parsedJson: unknown = JSON.parse(raw);
    const result = persistedStateSchema.safeParse(parsedJson);
    if (!result.success) {
      return fallback;
    }
    return {
      version: STORAGE_SCHEMA_VERSION,
      tasks: normalizeQueueOrders(result.data.tasks),
      filter: result.data.filter,
    };
  } catch {
    return fallback;
  }
}

export function saveScheduleState(
  state: Omit<PersistedScheduleState, 'version'>,
  storage: KeyValueStorage | null = getDefaultStorage(),
): boolean {
  if (!storage) {
    return false;
  }
  const payload: PersistedScheduleState = {
    version: STORAGE_SCHEMA_VERSION,
    tasks: state.tasks,
    filter: state.filter,
  };
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function clearScheduleState(storage: KeyValueStorage | null = getDefaultStorage()): void {
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

export function serializeTasksForExport(tasks: readonly ScheduleTask[]): string {
  return JSON.stringify(
    {
      version: STORAGE_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      tasks,
    },
    null,
    2,
  );
}

export function parseImportedTasks(rawJson: string): ScheduleTask[] {
  const parsed: unknown = JSON.parse(rawJson);
  const containerSchema = z.object({
    version: z.literal(STORAGE_SCHEMA_VERSION).optional(),
    tasks: z.array(scheduleTaskSchema),
  });
  const directArrayResult = z.array(scheduleTaskSchema).safeParse(parsed);
  if (directArrayResult.success) {
    return normalizeQueueOrders(directArrayResult.data);
  }
  const containerResult = containerSchema.safeParse(parsed);
  if (containerResult.success) {
    return normalizeQueueOrders(containerResult.data.tasks);
  }
  throw new Error('导入文件格式不符合排期任务数据结构');
}
