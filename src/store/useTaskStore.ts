import { create } from 'zustand';
import { fetchRemoteTasks, syncRemoteTasks } from '@/api/scheduleApi';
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
import { getMessages } from '@/i18n';
import { loadScheduleState, parseImportedTasks, saveScheduleState } from '@/storage/taskStorage';
import { useLocaleStore } from '@/store/useLocaleStore';

function tToast() {
  return getMessages(useLocaleStore.getState().locale).toast;
}

export interface ToastNotice {
  id: number;
  message: string;
  tone: 'default' | 'success' | 'warning';
  canUndo: boolean;
}

interface TaskStoreState {
  tasks: ScheduleTask[];
  filter: TaskFilter;
  searchQuery: string;
  lastSavedAt: string | null;
  syncMode: 'local' | 'api';
  highlightedTaskId: string | null;
  highlightSeq: number;
  toast: ToastNotice | null;
  undoSnapshot: ScheduleTask[] | null;
  hydrateFromApi: () => Promise<void>;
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
  undoLastAction: () => void;
  dismissToast: () => void;
  showNotice: (message: string, tone?: ToastNotice['tone']) => void;
}

const initialPersisted = loadScheduleState();
let nextToastId = 1;

function persistAndStamp(
  tasks: ScheduleTask[],
  filter: TaskFilter,
  syncTasksToApi: boolean = true,
): string | null {
  const saved = saveScheduleState({ tasks, filter });
  if (syncTasksToApi && typeof window !== 'undefined') {
    void syncRemoteTasks(tasks).then((ok) => {
      if (ok && useTaskStore.getState().syncMode !== 'api') {
        useTaskStore.setState({ syncMode: 'api' });
      }
    });
  }
  return saved ? new Date().toISOString() : null;
}

function makeToast(
  message: string,
  options: { tone?: ToastNotice['tone']; canUndo?: boolean } = {},
): ToastNotice {
  return {
    id: nextToastId++,
    message,
    tone: options.tone ?? 'default',
    canUndo: options.canUndo ?? false,
  };
}

export const useTaskStore = create<TaskStoreState>((set, get) => ({
  tasks: initialPersisted.tasks,
  filter: initialPersisted.filter,
  searchQuery: '',
  lastSavedAt: null,
  syncMode: 'local',
  highlightedTaskId: null,
  highlightSeq: 0,
  toast: null,
  undoSnapshot: null,

  hydrateFromApi: async () => {
    const remoteTasks = await fetchRemoteTasks();
    if (!remoteTasks) {
      return;
    }
    const filter = get().filter;
    saveScheduleState({ tasks: remoteTasks, filter });
    set({
      tasks: remoteTasks,
      syncMode: 'api',
      lastSavedAt: new Date().toISOString(),
    });
  },

  addTask: (input) => {
    const newTask = createScheduleTask(input);
    const nextTasks = addTaskWithQueueHandling(get().tasks, newTask);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set((state) => ({
      tasks: nextTasks,
      lastSavedAt,
      highlightedTaskId: newTask.id,
      highlightSeq: state.highlightSeq + 1,
      toast: input.jumpToFront ? makeToast(tToast().addedAndJumped) : null,
      undoSnapshot: null,
    }));
  },

  updateTask: (taskId, patch) => {
    const prevTasks = get().tasks;
    const prevTask = prevTasks.find((t) => t.id === taskId);
    if (!prevTask) {
      return;
    }
    const nowIso = new Date().toISOString();
    const nextTasks = prevTasks.map((task) =>
      task.id === taskId ? applyTaskPatch(task, patch, nowIso) : task,
    );
    const deadlineChanged = patch.deadline !== undefined && patch.deadline !== prevTask.deadline;
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set((state) => ({
      tasks: nextTasks,
      lastSavedAt,
      highlightedTaskId: deadlineChanged ? taskId : state.highlightedTaskId,
      highlightSeq: deadlineChanged ? state.highlightSeq + 1 : state.highlightSeq,
      toast: deadlineChanged ? makeToast(tToast().deadlineUpdated) : state.toast,
    }));
  },

  deleteTask: (taskId) => {
    const prevTasks = get().tasks;
    const target = prevTasks.find((t) => t.id === taskId);
    if (!target) {
      return;
    }
    const filtered = prevTasks.filter((task) => task.id !== taskId);
    const nextTasks = normalizeQueueOrders(filtered);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({
      tasks: nextTasks,
      lastSavedAt,
      undoSnapshot: prevTasks,
      toast: makeToast(tToast().deletedTask(target.title), { canUndo: true }),
    });
  },

  toggleComplete: (taskId) => {
    const nowIso = new Date().toISOString();
    const updated = get().tasks.map((task) =>
      task.id === taskId ? toggleTaskCompletion(task, nowIso) : task,
    );
    const nextTasks = normalizeQueueOrders(updated);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set((state) => ({
      tasks: nextTasks,
      lastSavedAt,
      highlightedTaskId: taskId,
      highlightSeq: state.highlightSeq + 1,
    }));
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
    set((state) => ({
      tasks: nextTasks,
      lastSavedAt,
      highlightedTaskId: taskId,
      highlightSeq: state.highlightSeq + 1,
      toast: makeToast(tToast().jumpedToFront),
      undoSnapshot: null,
    }));
  },

  releaseFromQueue: (taskId) => {
    const nextTasks = releaseTaskFromQueue(get().tasks, taskId);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set((state) => ({
      tasks: nextTasks,
      lastSavedAt,
      highlightedTaskId: taskId,
      highlightSeq: state.highlightSeq + 1,
      toast: makeToast(tToast().releasedFromQueue),
      undoSnapshot: null,
    }));
  },

  moveInQueue: (taskId, delta) => {
    const nextTasks = moveQueuedTaskByOffset(get().tasks, taskId, delta);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set((state) => ({
      tasks: nextTasks,
      lastSavedAt,
      highlightedTaskId: taskId,
      highlightSeq: state.highlightSeq + 1,
    }));
  },

  reorderByDrop: (activeId, overId) => {
    const prevTasks = get().tasks;
    const prevTarget = prevTasks.find((t) => t.id === activeId);
    const nextTasks = reorderActiveTaskByDrop(prevTasks, activeId, overId);
    const nextTarget = nextTasks.find((t) => t.id === activeId);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);

    let toast = get().toast;
    if (prevTarget && nextTarget) {
      if (prevTarget.queueOrder === null && nextTarget.queueOrder !== null) {
        toast = makeToast(tToast().draggedIntoQueue);
      } else if (prevTarget.queueOrder !== null && nextTarget.queueOrder === null) {
        toast = makeToast(tToast().draggedOutOfQueue);
      }
    }

    set((state) => ({
      tasks: nextTasks,
      lastSavedAt,
      highlightedTaskId: activeId,
      highlightSeq: state.highlightSeq + 1,
      toast,
      undoSnapshot: null,
    }));
  },

  clearCompleted: () => {
    const prevTasks = get().tasks;
    const completedCount = prevTasks.filter(isTaskCompleted).length;
    if (completedCount === 0) {
      return;
    }
    const nextTasks = normalizeQueueOrders(prevTasks.filter((task) => !isTaskCompleted(task)));
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({
      tasks: nextTasks,
      lastSavedAt,
      undoSnapshot: prevTasks,
      toast: makeToast(tToast().clearedCompleted(completedCount), { canUndo: true }),
    });
  },

  setFilter: (filter) => {
    const lastSavedAt = persistAndStamp(get().tasks, filter, false);
    set({ filter, lastSavedAt });
  },

  setSearchQuery: (searchQuery) => {
    set({ searchQuery });
  },

  importTasksJson: (rawJson) => {
    const prevTasks = get().tasks;
    const imported = parseImportedTasks(rawJson);
    const lastSavedAt = persistAndStamp(imported, get().filter);
    set({
      tasks: imported,
      lastSavedAt,
      undoSnapshot: prevTasks,
      toast: makeToast(tToast().importedTasks(imported.length), { tone: 'success', canUndo: true }),
    });
    return imported.length;
  },

  resetToStarterTasks: () => {
    const prevTasks = get().tasks;
    const starter = createStarterTasks(new Date(), useLocaleStore.getState().locale);
    const lastSavedAt = persistAndStamp(starter, 'all');
    set({
      tasks: starter,
      filter: 'all',
      searchQuery: '',
      lastSavedAt,
      undoSnapshot: prevTasks,
      toast: makeToast(tToast().resetStarter, { canUndo: true }),
    });
  },

  undoLastAction: () => {
    const snapshot = get().undoSnapshot;
    if (!snapshot) {
      return;
    }
    const lastSavedAt = persistAndStamp(snapshot, get().filter);
    set({
      tasks: snapshot,
      lastSavedAt,
      undoSnapshot: null,
      toast: makeToast(tToast().undone, { tone: 'success' }),
    });
  },

  dismissToast: () => {
    set({ toast: null });
  },

  showNotice: (message, tone = 'default') => {
    set({ toast: makeToast(message, { tone }), undoSnapshot: null });
  },
}));
