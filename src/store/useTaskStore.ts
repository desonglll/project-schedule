import { create } from 'zustand';
import {
  fetchRemoteHistory,
  fetchRemoteSchedule,
  fetchRemoteStorageInfo,
  restoreRemoteRevision,
  syncRemoteTasks,
  updateRemoteStorageLocation,
} from '@/api/scheduleApi';
import { cloneTasksWithChildren } from '@/domain/copyFormat';
import { parseScheduleFromMarkdown } from '@/domain/markdownSchedule';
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
  migrateLegacySubtasks,
  type ScheduleTask,
  type TaskFilter,
  type TaskStatus,
  toggleTaskCompletion,
  transitionTaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { type TaskRevision, threeWayMergeTasks } from '@/domain/taskHistory';
import { getMessages } from '@/i18n';
import {
  type LocalFileHandle,
  pickOpenScheduleFile,
  pickSaveScheduleFile,
  writeTasksToFileHandle,
} from '@/storage/localFileHandle';
import {
  appendLocalRevision,
  loadAutoSyncPreference,
  loadLastSyncedTasks,
  loadLocalRevisions,
  saveAutoSyncPreference,
  saveLastSyncedTasks,
} from '@/storage/localSyncMeta';
import { loadScheduleState, parseImportedTasks, saveScheduleState } from '@/storage/taskStorage';
import { loadInitialUiViewState, saveStoredUiViewState } from '@/storage/uiViewState';
import { useLocaleStore } from '@/store/useLocaleStore';
import { useMilestoneSkillStore } from '@/store/useMilestoneSkillStore';

function tToast() {
  return getMessages(useLocaleStore.getState().locale).toast;
}

function tStorage() {
  return getMessages(useLocaleStore.getState().locale).storage;
}

function tMarkdownImport() {
  return getMessages(useLocaleStore.getState().locale).markdownImport;
}

function tSync() {
  return getMessages(useLocaleStore.getState().locale).sync;
}

export type StorageSyncMode = 'local' | 'file' | 'api';
export type StorageSource = 'flag' | 'env' | 'config' | 'default';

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
  syncMode: StorageSyncMode;
  autoSync: boolean;
  isSyncing: boolean;
  liveConnected: boolean;
  lastServerSeq: number | null;
  hasHydratedOnce: boolean;
  lastSyncedAt: string | null;
  lastSyncedTasks: ScheduleTask[] | null;
  revisions: TaskRevision[];
  historySource: 'server' | 'local';
  storagePath: string | null;
  storageSource: StorageSource | null;
  dirtySinceApiSync: boolean;
  highlightedTaskId: string | null;
  highlightSeq: number;
  toast: ToastNotice | null;
  undoSnapshot: ScheduleTask[] | null;
  hydrateFromApi: (options?: { force?: boolean; manual?: boolean }) => Promise<void>;
  setLiveConnected: (connected: boolean) => void;
  reloadFromLocalStorage: () => void;
  syncNow: () => Promise<void>;
  setAutoSync: (enabled: boolean) => void;
  loadHistory: () => Promise<void>;
  restoreRevision: (seq: number) => Promise<boolean>;
  setApiStorageLocation: (nextPath: string | null, migrate?: boolean) => Promise<boolean>;
  linkLocalSaveFile: () => Promise<boolean>;
  linkLocalOpenFile: () => Promise<boolean>;
  unlinkLocalFile: () => void;
  addTask: (input: CreateTaskInput) => void;
  updateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  bulkUpdateTasks: (taskIds: readonly string[], patch: UpdateTaskPatch, notice?: string) => number;
  bulkSetStatus: (taskIds: readonly string[], status: TaskStatus, notice?: string) => number;
  bulkDeleteTasks: (taskIds: readonly string[], notice?: string) => number;
  duplicateTasks: (
    taskIds: readonly string[],
    options?: {
      projectOverride?: string;
      workItemOverride?: string;
      titleSuffix?: string;
      notice?: string;
    },
  ) => number;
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
  importTasksMarkdown: (rawMarkdown: string, mode?: 'append' | 'replace') => number;
  renameProjectInTasks: (oldName: string, newName: string) => void;
  clearProjectFromTasks: (name: string) => void;
  renameWorkItemInTasks: (project: string | null, oldName: string, newName: string) => void;
  clearWorkItemFromTasks: (project: string | null, name: string) => void;
  resetToStarterTasks: () => void;
  undoLastAction: () => void;
  dismissToast: () => void;
  showNotice: (message: string, tone?: ToastNotice['tone']) => void;
}

const initialPersisted = loadScheduleState();
const initialUiView = loadInitialUiViewState(initialPersisted.filter);
let nextToastId = 1;
let latestMutationSeq = 0;
let inFlightOutboundSyncs = 0;
let deferredHydratePending = false;
let activeFileHandle: LocalFileHandle | null = null;

function persistAndStamp(
  tasks: ScheduleTask[],
  filter: TaskFilter,
  syncTasksToApi: boolean = true,
): string | null {
  const prevState = useTaskStore.getState();
  const dirty = syncTasksToApi ? true : prevState.dirtySinceApiSync;
  const saved = saveScheduleState({ tasks, filter, dirtySinceApiSync: dirty });
  if (syncTasksToApi && typeof window !== 'undefined') {
    const localRevs = appendLocalRevision(prevState.tasks, tasks, { source: 'web' });
    if (prevState.historySource === 'local') {
      useTaskStore.setState({ revisions: localRevs });
    }
    if (activeFileHandle) {
      void writeTasksToFileHandle(activeFileHandle, tasks);
    }
    if (!prevState.autoSync) {
      useTaskStore.setState({ dirtySinceApiSync: true });
      return saved ? new Date().toISOString() : null;
    }
    if (!prevState.dirtySinceApiSync) {
      useTaskStore.setState({ dirtySinceApiSync: true });
    }
    const seq = ++latestMutationSeq;
    inFlightOutboundSyncs += 1;
    void syncRemoteTasks(tasks)
      .then((result) => {
        if (result.ok) {
          const current = useTaskStore.getState();
          const stillLatest = seq === latestMutationSeq;
          const nextServerSeq =
            result.latestSeq !== null ? result.latestSeq : current.lastServerSeq;
          if (stillLatest) {
            const syncedAt = new Date().toISOString();
            saveScheduleState({
              tasks: current.tasks,
              filter: current.filter,
              dirtySinceApiSync: false,
            });
            saveLastSyncedTasks(current.tasks);
            useTaskStore.setState({
              syncMode: 'api',
              dirtySinceApiSync: false,
              lastSyncedAt: syncedAt,
              lastSyncedTasks: current.tasks,
              lastServerSeq: nextServerSeq,
            });
          } else {
            useTaskStore.setState({
              syncMode: 'api',
              lastServerSeq: nextServerSeq,
            });
          }
        } else {
          useTaskStore.setState({ dirtySinceApiSync: true });
        }
      })
      .finally(() => {
        inFlightOutboundSyncs = Math.max(0, inFlightOutboundSyncs - 1);
        if (inFlightOutboundSyncs === 0 && deferredHydratePending) {
          deferredHydratePending = false;
          void useTaskStore.getState().hydrateFromApi();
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
  filter: initialUiView.filter,
  searchQuery: initialUiView.searchQuery,
  lastSavedAt: null,
  syncMode: 'local',
  autoSync: loadAutoSyncPreference(),
  isSyncing: false,
  liveConnected: false,
  lastServerSeq: null,
  hasHydratedOnce: false,
  lastSyncedAt: null,
  lastSyncedTasks: loadLastSyncedTasks(),
  revisions: loadLocalRevisions(),
  historySource: 'local',
  storagePath: null,
  storageSource: null,
  dirtySinceApiSync: initialPersisted.dirtySinceApiSync ?? false,
  highlightedTaskId: null,
  highlightSeq: 0,
  toast: null,
  undoSnapshot: null,

  setLiveConnected: (liveConnected) => {
    if (get().liveConnected !== liveConnected) {
      set({ liveConnected });
    }
  },

  reloadFromLocalStorage: () => {
    if (inFlightOutboundSyncs > 0 || get().isSyncing) {
      return;
    }
    const loaded = loadScheduleState();
    set({
      tasks: loaded.tasks,
      lastSyncedTasks: loadLastSyncedTasks(),
      dirtySinceApiSync: loaded.dirtySinceApiSync ?? false,
      lastSavedAt: new Date().toISOString(),
    });
  },

  setAutoSync: (enabled) => {
    saveAutoSyncPreference(enabled);
    set({ autoSync: enabled });
    if (enabled && get().dirtySinceApiSync) {
      void get().hydrateFromApi({ force: true });
    }
  },

  loadHistory: async () => {
    const remote = await fetchRemoteHistory(50);
    if (remote?.supported) {
      set({ revisions: remote.revisions, historySource: 'server' });
      return;
    }
    set({ revisions: loadLocalRevisions(), historySource: 'local' });
  },

  syncNow: async () => {
    await get().hydrateFromApi({ force: true, manual: true });
  },

  hydrateFromApi: async (options = {}) => {
    const { force = false, manual = false } = options;
    if (!force && !get().autoSync) {
      set({ hasHydratedOnce: true });
      return;
    }
    if (inFlightOutboundSyncs > 0 && !manual) {
      deferredHydratePending = true;
      return;
    }
    if (get().isSyncing) {
      deferredHydratePending = true;
      return;
    }
    set({ isSyncing: true });
    try {
      const [snapshot, storageInfo] = await Promise.all([
        fetchRemoteSchedule(),
        fetchRemoteStorageInfo(),
        useMilestoneSkillStore.getState().hydrateFromApi(),
      ]);
      if (!snapshot) {
        if (manual) {
          set({ toast: makeToast(tSync().syncFailedToast, { tone: 'warning' }) });
        }
        set({ hasHydratedOnce: true });
        return;
      }

      const { tasks: localTasks, filter, dirtySinceApiSync, lastSyncedTasks } = get();
      const merged = threeWayMergeTasks({
        base: lastSyncedTasks,
        local: localTasks,
        remote: snapshot.tasks,
        dirtySinceApiSync,
      });

      const finalTasks = normalizeQueueOrders(migrateLegacySubtasks(merged.tasks).tasks);
      let nextDirty = false;
      let nextServerSeq = snapshot.latestSeq;
      let notice: ToastNotice | null = null;

      if (merged.needsPush) {
        const pushRes = await syncRemoteTasks(finalTasks);
        nextDirty = !pushRes.ok;
        if (pushRes.ok) {
          if (pushRes.latestSeq !== null) {
            nextServerSeq = pushRes.latestSeq;
          }
          if (manual) {
            notice = makeToast(tSync().syncedToast, { tone: 'success' });
          } else if (merged.action === 'push_local') {
            notice = makeToast(tToast().migratedToFile, { tone: 'success' });
          } else if (merged.mergedCount > 0) {
            notice = makeToast(tToast().mergedLocalTasks(merged.mergedCount), { tone: 'success' });
          }
        } else if (manual) {
          notice = makeToast(tSync().syncFailedToast, { tone: 'warning' });
        }
      } else if (manual) {
        notice = makeToast(
          merged.changedLocally ? tSync().syncedToast : tSync().syncedUpToDateToast,
          {
            tone: 'success',
          },
        );
      }

      const syncedAt = new Date().toISOString();
      saveScheduleState({ tasks: finalTasks, filter, dirtySinceApiSync: nextDirty });
      if (!nextDirty) {
        saveLastSyncedTasks(finalTasks);
      }

      set((state) => ({
        tasks: finalTasks,
        syncMode: 'api',
        hasHydratedOnce: true,
        lastServerSeq: nextServerSeq !== null ? nextServerSeq : state.lastServerSeq,
        storagePath: storageInfo?.dataFile ?? snapshot.dataFile ?? state.storagePath,
        storageSource: storageInfo?.source ?? state.storageSource,
        dirtySinceApiSync: nextDirty,
        lastSavedAt: syncedAt,
        lastSyncedAt: nextDirty ? state.lastSyncedAt : syncedAt,
        lastSyncedTasks: nextDirty ? state.lastSyncedTasks : finalTasks,
        toast: notice ?? state.toast,
      }));

      void get().loadHistory();
    } finally {
      set({ isSyncing: false });
      if (deferredHydratePending && inFlightOutboundSyncs === 0) {
        deferredHydratePending = false;
        void get().hydrateFromApi();
      }
    }
  },

  restoreRevision: async (seq) => {
    const { historySource, revisions, filter, tasks: prevTasks } = get();
    if (historySource === 'server') {
      try {
        const res = await restoreRemoteRevision(seq);
        const nowIso = new Date().toISOString();
        saveScheduleState({ tasks: res.tasks, filter, dirtySinceApiSync: false });
        saveLastSyncedTasks(res.tasks);
        set({
          tasks: res.tasks,
          syncMode: 'api',
          dirtySinceApiSync: false,
          lastSavedAt: nowIso,
          lastSyncedAt: nowIso,
          lastSyncedTasks: res.tasks,
          undoSnapshot: prevTasks,
          toast: makeToast(tSync().restoredToast(seq), { tone: 'success', canUndo: true }),
        });
        await get().loadHistory();
        return true;
      } catch (error) {
        set({
          toast: makeToast(error instanceof Error ? error.message : tSync().syncFailedToast, {
            tone: 'warning',
          }),
        });
        return false;
      }
    }

    const target = revisions.find((rev) => rev.seq === seq);
    if (!target?.tasks) {
      return false;
    }
    const restoredTasks = normalizeQueueOrders(target.tasks);
    const localRevs = appendLocalRevision(prevTasks, restoredTasks, {
      source: 'rollback',
      message: `Restore to revision #${seq}`,
    });
    const lastSavedAt = persistAndStamp(restoredTasks, filter);
    set({
      tasks: restoredTasks,
      revisions: localRevs,
      lastSavedAt,
      undoSnapshot: prevTasks,
      toast: makeToast(tSync().restoredToast(seq), { tone: 'success', canUndo: true }),
    });
    return true;
  },

  setApiStorageLocation: async (nextPath, migrate = true) => {
    try {
      const res = await updateRemoteStorageLocation(nextPath, migrate);
      const filter = get().filter;
      saveScheduleState({ tasks: res.tasks, filter, dirtySinceApiSync: false });
      set({
        tasks: res.tasks,
        syncMode: 'api',
        storagePath: res.dataFile,
        storageSource: res.source,
        dirtySinceApiSync: false,
        lastSavedAt: new Date().toISOString(),
        toast: makeToast(tStorage().pathUpdated(res.dataFile), { tone: 'success' }),
      });
      return true;
    } catch (error) {
      set({
        toast: makeToast(error instanceof Error ? error.message : tStorage().updateFailed, {
          tone: 'warning',
        }),
      });
      return false;
    }
  },

  linkLocalSaveFile: async () => {
    try {
      const picked = await pickSaveScheduleFile(get().tasks);
      if (!picked) {
        return false;
      }
      activeFileHandle = picked.handle;
      set({
        syncMode: 'file',
        storagePath: picked.name,
        storageSource: 'config',
        lastSavedAt: new Date().toISOString(),
        toast: makeToast(tStorage().fileLinked(picked.name), { tone: 'success' }),
      });
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return false;
      }
      set({
        toast: makeToast(error instanceof Error ? error.message : tStorage().updateFailed, {
          tone: 'warning',
        }),
      });
      return false;
    }
  },

  linkLocalOpenFile: async () => {
    try {
      const picked = await pickOpenScheduleFile();
      if (!picked) {
        return false;
      }
      activeFileHandle = picked.handle;
      const filter = get().filter;
      saveScheduleState({ tasks: picked.tasks, filter, dirtySinceApiSync: true });
      set({
        tasks: picked.tasks,
        syncMode: 'file',
        storagePath: picked.name,
        storageSource: 'config',
        lastSavedAt: new Date().toISOString(),
        toast: makeToast(tStorage().fileLinked(picked.name), { tone: 'success' }),
      });
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return false;
      }
      set({
        toast: makeToast(error instanceof Error ? error.message : tStorage().updateFailed, {
          tone: 'warning',
        }),
      });
      return false;
    }
  },

  unlinkLocalFile: () => {
    activeFileHandle = null;
    set({
      syncMode: 'local',
      storagePath: null,
      storageSource: null,
      toast: makeToast(tStorage().fileUnlinked),
    });
  },

  addTask: (input) => {
    const prevTasks = get().tasks;
    let resolvedInput = input;
    if (input.parentId) {
      const rawParent = prevTasks.find((t) => t.id === input.parentId);
      const effectiveParent = rawParent?.parentId
        ? (prevTasks.find((t) => t.id === rawParent.parentId) ?? rawParent)
        : rawParent;
      if (effectiveParent) {
        resolvedInput = {
          ...input,
          parentId: effectiveParent.id,
          jumpToFront: false,
          project: input.project ?? effectiveParent.project,
          workItem: input.workItem ?? effectiveParent.workItem,
          deadline: input.deadline ?? effectiveParent.deadline,
        };
      }
    }
    const newTask = createScheduleTask(resolvedInput);
    const nextTasks = addTaskWithQueueHandling(prevTasks, newTask);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set((state) => ({
      tasks: nextTasks,
      lastSavedAt,
      highlightedTaskId: newTask.parentId ? state.highlightedTaskId : newTask.id,
      highlightSeq: newTask.parentId ? state.highlightSeq : state.highlightSeq + 1,
      toast: resolvedInput.jumpToFront ? makeToast(tToast().addedAndJumped) : null,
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
    const updatedTarget = applyTaskPatch(prevTask, patch, nowIso);
    const scopeChanged =
      !updatedTarget.parentId &&
      (updatedTarget.project !== prevTask.project || updatedTarget.workItem !== prevTask.workItem);
    const nextTasks = prevTasks.map((task) => {
      if (task.id === taskId) return updatedTarget;
      if (scopeChanged && task.parentId === taskId) {
        return applyTaskPatch(
          task,
          {
            project: updatedTarget.project ?? null,
            workItem: updatedTarget.workItem ?? null,
          },
          nowIso,
        );
      }
      return task;
    });
    const deadlineChanged =
      !prevTask.parentId && patch.deadline !== undefined && patch.deadline !== prevTask.deadline;
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set((state) => ({
      tasks: nextTasks,
      lastSavedAt,
      highlightedTaskId: deadlineChanged ? taskId : state.highlightedTaskId,
      highlightSeq: deadlineChanged ? state.highlightSeq + 1 : state.highlightSeq,
      toast: deadlineChanged ? makeToast(tToast().deadlineUpdated) : state.toast,
    }));
  },

  bulkUpdateTasks: (taskIds, patch, notice) => {
    const idSet = new Set(taskIds);
    if (idSet.size === 0) return 0;
    const prevTasks = get().tasks;
    const nowIso = new Date().toISOString();
    const propagateScope = patch.project !== undefined || patch.workItem !== undefined;
    let updatedCount = 0;
    const nextTasks = prevTasks.map((task) => {
      const isDirect = idSet.has(task.id);
      const isChildOfMoved = Boolean(propagateScope && task.parentId && idSet.has(task.parentId));
      if (!isDirect && !isChildOfMoved) return task;
      const next = applyTaskPatch(task, patch, nowIso);
      if (isDirect && next !== task) {
        updatedCount += 1;
      }
      return next;
    });
    if (updatedCount === 0) return 0;
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({
      tasks: nextTasks,
      lastSavedAt,
      undoSnapshot: prevTasks,
      toast: notice ? makeToast(notice, { tone: 'success', canUndo: true }) : null,
    });
    return updatedCount;
  },

  bulkSetStatus: (taskIds, status, notice) => {
    const idSet = new Set(taskIds);
    if (idSet.size === 0) return 0;
    const prevTasks = get().tasks;
    const nowIso = new Date().toISOString();
    let updatedCount = 0;
    const updated = prevTasks.map((task) => {
      if (!idSet.has(task.id) || task.status === status) return task;
      updatedCount += 1;
      return transitionTaskStatus(task, status, nowIso);
    });
    if (updatedCount === 0) return 0;
    const nextTasks = normalizeQueueOrders(updated);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({
      tasks: nextTasks,
      lastSavedAt,
      undoSnapshot: prevTasks,
      toast: notice ? makeToast(notice, { tone: 'success', canUndo: true }) : null,
    });
    return updatedCount;
  },

  bulkDeleteTasks: (taskIds, notice) => {
    const idSet = new Set(taskIds);
    if (idSet.size === 0) return 0;
    const prevTasks = get().tasks;
    const matchedDirectCount = prevTasks.filter((task) => idSet.has(task.id)).length;
    if (matchedDirectCount === 0) return 0;
    const filtered = prevTasks.filter(
      (task) => !idSet.has(task.id) && !(task.parentId && idSet.has(task.parentId)),
    );
    const nextTasks = normalizeQueueOrders(filtered);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({
      tasks: nextTasks,
      lastSavedAt,
      undoSnapshot: prevTasks,
      toast: notice ? makeToast(notice, { canUndo: true }) : null,
    });
    return matchedDirectCount;
  },

  duplicateTasks: (taskIds, options = {}) => {
    const idSet = new Set(taskIds);
    if (idSet.size === 0) return 0;
    const prevTasks = get().tasks;
    const sourceTasks = prevTasks.filter((t) => idSet.has(t.id));
    if (sourceTasks.length === 0) return 0;
    const clones = cloneTasksWithChildren({
      sourceTasks,
      allTasks: prevTasks,
      projectOverride: options.projectOverride,
      workItemOverride: options.workItemOverride,
      titleSuffix: options.titleSuffix,
    });
    if (clones.length === 0) return 0;
    const nextTasks = normalizeQueueOrders([...prevTasks, ...clones]);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({
      tasks: nextTasks,
      lastSavedAt,
      undoSnapshot: prevTasks,
      toast: options.notice ? makeToast(options.notice, { tone: 'success', canUndo: true }) : null,
    });
    return clones.filter((c) => !c.parentId).length || clones.length;
  },

  deleteTask: (taskId) => {
    const prevTasks = get().tasks;
    const target = prevTasks.find((t) => t.id === taskId);
    if (!target) {
      return;
    }
    const filtered = prevTasks.filter((task) => task.id !== taskId && task.parentId !== taskId);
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
    const completedTopIds = new Set(
      prevTasks.filter((task) => !task.parentId && isTaskCompleted(task)).map((t) => t.id),
    );
    if (completedTopIds.size === 0) {
      return;
    }
    const nextTasks = normalizeQueueOrders(
      prevTasks.filter(
        (task) =>
          !completedTopIds.has(task.id) && !(task.parentId && completedTopIds.has(task.parentId)),
      ),
    );
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({
      tasks: nextTasks,
      lastSavedAt,
      undoSnapshot: prevTasks,
      toast: makeToast(tToast().clearedCompleted(completedTopIds.size), { canUndo: true }),
    });
  },

  setFilter: (filter) => {
    saveStoredUiViewState({ filter });
    const lastSavedAt = persistAndStamp(get().tasks, filter, false);
    set({ filter, lastSavedAt });
  },

  setSearchQuery: (searchQuery) => {
    saveStoredUiViewState({ searchQuery });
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

  importTasksMarkdown: (rawMarkdown, mode = 'append') => {
    const prevTasks = get().tasks;
    const parsed = migrateLegacySubtasks(parseScheduleFromMarkdown(rawMarkdown)).tasks;
    if (parsed.length === 0) {
      return 0;
    }
    const nextTasks = mode === 'replace' ? parsed : normalizeQueueOrders([...prevTasks, ...parsed]);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    const importedTopLevelCount = parsed.filter((t) => !t.parentId).length;
    set({
      tasks: nextTasks,
      lastSavedAt,
      undoSnapshot: prevTasks,
      toast: makeToast(tMarkdownImport().importedToast(importedTopLevelCount, mode === 'replace'), {
        tone: 'success',
        canUndo: true,
      }),
    });
    return importedTopLevelCount;
  },

  renameProjectInTasks: (oldName, newName) => {
    const oldLower = oldName.trim().toLowerCase();
    const nextName = newName.trim();
    if (!oldLower || !nextName) return;
    const prevTasks = get().tasks;
    const nowIso = new Date().toISOString();
    let changed = false;
    const nextTasks = prevTasks.map((task) => {
      if ((task.project ?? '').trim().toLowerCase() === oldLower) {
        changed = true;
        return { ...task, project: nextName, updatedAt: nowIso };
      }
      return task;
    });
    if (!changed) return;
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt, undoSnapshot: prevTasks });
  },

  clearProjectFromTasks: (name) => {
    const targetLower = name.trim().toLowerCase();
    if (!targetLower) return;
    const prevTasks = get().tasks;
    const nowIso = new Date().toISOString();
    let changed = false;
    const nextTasks = prevTasks.map((task) => {
      if ((task.project ?? '').trim().toLowerCase() === targetLower) {
        changed = true;
        const copy = { ...task, updatedAt: nowIso };
        delete copy.project;
        return copy;
      }
      return task;
    });
    if (!changed) return;
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt, undoSnapshot: prevTasks });
  },

  renameWorkItemInTasks: (project, oldName, newName) => {
    const oldLower = oldName.trim().toLowerCase();
    const nextName = newName.trim();
    if (!oldLower || !nextName) return;
    const projectLower = project?.trim().toLowerCase() ?? null;
    const prevTasks = get().tasks;
    const nowIso = new Date().toISOString();
    let changed = false;
    const nextTasks = prevTasks.map((task) => {
      const matchesProject =
        projectLower === null || (task.project ?? '').trim().toLowerCase() === projectLower;
      if (matchesProject && (task.workItem ?? '').trim().toLowerCase() === oldLower) {
        changed = true;
        return { ...task, workItem: nextName, updatedAt: nowIso };
      }
      return task;
    });
    if (!changed) return;
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt, undoSnapshot: prevTasks });
    void useMilestoneSkillStore
      .getState()
      .renameMilestoneScope(project, oldName, nextName, get().syncMode === 'api');
  },

  clearWorkItemFromTasks: (project, name) => {
    const targetLower = name.trim().toLowerCase();
    if (!targetLower) return;
    const projectLower = project?.trim().toLowerCase() ?? null;
    const prevTasks = get().tasks;
    const nowIso = new Date().toISOString();
    let changed = false;
    const nextTasks = prevTasks.map((task) => {
      const matchesProject =
        projectLower === null || (task.project ?? '').trim().toLowerCase() === projectLower;
      if (matchesProject && (task.workItem ?? '').trim().toLowerCase() === targetLower) {
        changed = true;
        const copy = { ...task, updatedAt: nowIso };
        delete copy.workItem;
        return copy;
      }
      return task;
    });
    if (!changed) return;
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt, undoSnapshot: prevTasks });
  },

  resetToStarterTasks: () => {
    const prevTasks = get().tasks;
    const starter = createStarterTasks(new Date(), useLocaleStore.getState().locale);
    saveStoredUiViewState({ filter: 'all', searchQuery: '' });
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
