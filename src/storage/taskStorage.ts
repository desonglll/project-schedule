import { normalizeQueueOrders } from '@/domain/scheduleSort';
import {
  createStarterTasks,
  migrateLegacySubtasks,
  type ScheduleTask,
  type TaskFilter,
} from '@/domain/task';
import { isTaskFilter, parseScheduleTask, parseScheduleTaskArray } from '@/domain/validators';

export const STORAGE_KEY = 'project-schedule:state:v1';
export const STORAGE_BACKUP_KEY = 'project-schedule:state:v1:backup';
export const STORAGE_SCHEMA_VERSION = 1;

export interface PersistedScheduleState {
  version: typeof STORAGE_SCHEMA_VERSION;
  tasks: ScheduleTask[];
  filter: TaskFilter;
  dirtySinceApiSync?: boolean;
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

function backupRawStorage(storage: KeyValueStorage, raw: string): void {
  try {
    storage.setItem(STORAGE_BACKUP_KEY, raw);
  } catch {
    // Ignore quota/access errors during backup
  }
}

function tryRecoverTasksFromParsed(parsed: unknown): ScheduleTask[] | null {
  if (!parsed || typeof parsed !== 'object') {
    return null;
  }
  const maybeTasks = (parsed as { tasks?: unknown }).tasks;
  if (!Array.isArray(maybeTasks)) {
    return null;
  }
  const recovered: ScheduleTask[] = [];
  for (const item of maybeTasks) {
    const res = parseScheduleTask(item);
    if (res.ok) {
      recovered.push(res.data);
    }
  }
  return recovered.length > 0 ? normalizeQueueOrders(recovered) : null;
}

export function loadScheduleState(
  storage: KeyValueStorage | null = getDefaultStorage(),
): PersistedScheduleState {
  const fallback: PersistedScheduleState = {
    version: STORAGE_SCHEMA_VERSION,
    tasks: createStarterTasks(),
    filter: 'all',
    dirtySinceApiSync: false,
  };

  if (!storage) {
    return fallback;
  }

  let raw: string | null = null;
  try {
    raw = storage.getItem(STORAGE_KEY);
    if (!raw) {
      return fallback;
    }
    const parsedJson: unknown = JSON.parse(raw);
    if (
      parsedJson &&
      typeof parsedJson === 'object' &&
      !Array.isArray(parsedJson) &&
      (parsedJson as { version?: unknown }).version === STORAGE_SCHEMA_VERSION
    ) {
      const obj = parsedJson as {
        tasks?: unknown;
        filter?: unknown;
        dirtySinceApiSync?: unknown;
      };
      const tasksRes = parseScheduleTaskArray(obj.tasks);
      if (tasksRes.ok) {
        return {
          version: STORAGE_SCHEMA_VERSION,
          tasks: normalizeQueueOrders(migrateLegacySubtasks(tasksRes.data).tasks),
          filter: isTaskFilter(obj.filter) ? obj.filter : 'all',
          dirtySinceApiSync:
            typeof obj.dirtySinceApiSync === 'boolean' ? obj.dirtySinceApiSync : false,
        };
      }
    }

    backupRawStorage(storage, raw);
    const recovered = tryRecoverTasksFromParsed(parsedJson);
    if (recovered) {
      return {
        version: STORAGE_SCHEMA_VERSION,
        tasks: recovered,
        filter: 'all',
        dirtySinceApiSync: true,
      };
    }
    return fallback;
  } catch {
    if (raw) {
      backupRawStorage(storage, raw);
    }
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
    dirtySinceApiSync: state.dirtySinceApiSync ?? false,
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
  const directArrayResult = parseScheduleTaskArray(parsed);
  if (directArrayResult.ok) {
    return normalizeQueueOrders(migrateLegacySubtasks(directArrayResult.data).tasks);
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as { version?: unknown; tasks?: unknown };
    if (obj.version === undefined || obj.version === STORAGE_SCHEMA_VERSION) {
      const containerTasks = parseScheduleTaskArray(obj.tasks);
      if (containerTasks.ok) {
        return normalizeQueueOrders(migrateLegacySubtasks(containerTasks.data).tasks);
      }
    }
  }
  throw new Error('导入文件格式不符合排期任务数据结构');
}
