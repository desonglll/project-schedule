import { create } from 'zustand';
import {
  addTaskWithQueueHandling,
  jumpTaskInQueue,
  moveQueuedTaskByOffset,
  normalizeQueueOrders,
  releaseTaskFromQueue,
  reorderActiveTaskByDrop,
} from '@/domain/scheduleSort';
import {
  applyTaskPatch,
  type CreateTaskInput,
  createScheduleTask,
  createStarterTasks,
  isTaskCompleted,
  type ScheduleTask,
  type TaskFilter,
  type TaskStatus,
  toggleTaskCompletion,
  transitionTaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { loadScheduleState, parseImportedTasks, saveScheduleState } from '@/storage/taskStorage';

interface TaskStoreState {
  tasks: ScheduleTask[];
  filter: TaskFilter;
  searchQuery: string;
  lastSavedAt: string | null;
  addTask: (input: CreateTaskInput) => void;
  updateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  deleteTask: (taskId: string) => void;
  toggleComplete: (taskId: string) => void;
  setTaskStatus: (taskId: string, status: TaskStatus) => void;
  jumpToFront: (taskId: string) => void;
  releaseFromQueue: (taskId: string) => void;
  moveInQueue: (taskId: string, delta: -1 | 1) => void;
  reorderByDrop: (activeId: string, overId: string) => void;
  clearCompleted: () => void;
  setFilter: (filter: TaskFilter) => void;
  setSearchQuery: (query: string) => void;
  importTasksJson: (rawJson: string) => number;
  resetToStarterTasks: () => void;
}

const initialPersisted = loadScheduleState();

function persistAndStamp(tasks: ScheduleTask[], filter: TaskFilter): string | null {
  const saved = saveScheduleState({ tasks, filter });
  return saved ? new Date().toISOString() : null;
}

export const useTaskStore = create<TaskStoreState>((set, get) => ({
  tasks: initialPersisted.tasks,
  filter: initialPersisted.filter,
  searchQuery: '',
  lastSavedAt: null,

  addTask: (input) => {
    const newTask = createScheduleTask(input);
    const nextTasks = addTaskWithQueueHandling(get().tasks, newTask);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt });
  },

  updateTask: (taskId, patch) => {
    const nowIso = new Date().toISOString();
    const nextTasks = get().tasks.map((task) =>
      task.id === taskId ? applyTaskPatch(task, patch, nowIso) : task,
    );
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt });
  },

  deleteTask: (taskId) => {
    const filtered = get().tasks.filter((task) => task.id !== taskId);
    const nextTasks = normalizeQueueOrders(filtered);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt });
  },

  toggleComplete: (taskId) => {
    const nowIso = new Date().toISOString();
    const updated = get().tasks.map((task) =>
      task.id === taskId ? toggleTaskCompletion(task, nowIso) : task,
    );
    const nextTasks = normalizeQueueOrders(updated);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt });
  },

  setTaskStatus: (taskId, status) => {
    const nowIso = new Date().toISOString();
    const updated = get().tasks.map((task) =>
      task.id === taskId ? transitionTaskStatus(task, status, nowIso) : task,
    );
    const nextTasks = normalizeQueueOrders(updated);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt });
  },

  jumpToFront: (taskId) => {
    const nextTasks = jumpTaskInQueue(get().tasks, taskId, 0);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt });
  },

  releaseFromQueue: (taskId) => {
    const nextTasks = releaseTaskFromQueue(get().tasks, taskId);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt });
  },

  moveInQueue: (taskId, delta) => {
    const nextTasks = moveQueuedTaskByOffset(get().tasks, taskId, delta);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt });
  },

  reorderByDrop: (activeId, overId) => {
    const nextTasks = reorderActiveTaskByDrop(get().tasks, activeId, overId);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt });
  },

  clearCompleted: () => {
    const nextTasks = normalizeQueueOrders(get().tasks.filter((task) => !isTaskCompleted(task)));
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt });
  },

  setFilter: (filter) => {
    const lastSavedAt = persistAndStamp(get().tasks, filter);
    set({ filter, lastSavedAt });
  },

  setSearchQuery: (searchQuery) => {
    set({ searchQuery });
  },

  importTasksJson: (rawJson) => {
    const imported = parseImportedTasks(rawJson);
    const lastSavedAt = persistAndStamp(imported, get().filter);
    set({ tasks: imported, lastSavedAt });
    return imported.length;
  },

  resetToStarterTasks: () => {
    const starter = createStarterTasks();
    const lastSavedAt = persistAndStamp(starter, 'all');
    set({ tasks: starter, filter: 'all', searchQuery: '', lastSavedAt });
  },
}));
