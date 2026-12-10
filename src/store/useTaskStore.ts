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
import { UNASSIGNED_PROJECT_FILTER } from '@/domain/project';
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
  clearLocalRevisions,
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
  resetRemoteSession: (options?: { clearLocalData?: boolean }) => void;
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
  clearCompleted: (taskIds?: readonly string[]) => void;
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
let outboundSyncInFlight = false;
let pendingOutboundTasks: ScheduleTask[] | null = null;
let pendingOutboundSeq = 0;
let deferredHydratePending = false;
let activeFileHandle: LocalFileHandle | null = null;

async function pumpOutboundSync(): Promise<void> {
  if (outboundSyncInFlight) {
    return;
  }
  outboundSyncInFlight = true;
  try {
    while (pendingOutboundTasks !== null) {
      const tasksToPush = pendingOutboundTasks;
      const pushSeq = pendingOutboundSeq;
      pendingOutboundTasks = null;

      const result = await syncRemoteTasks(tasksToPush);
      if (result.ok) {
        const current = useTaskStore.getState();
        const stillLatest = pushSeq === latestMutationSeq && pendingOutboundTasks === null;
        const nextServerSeq = result.latestSeq !== null ? result.latestSeq : current.lastServerSeq;
        const nextSyncMode: StorageSyncMode = activeFileHandle ? 'file' : 'api';
        if (stillLatest) {
          const syncedAt = new Date().toISOString();
          saveScheduleState({
            tasks: tasksToPush,
            filter: current.filter,
            dirtySinceApiSync: false,
          });
          saveLastSyncedTasks(tasksToPush);
          useTaskStore.setState({
            syncMode: nextSyncMode,
            dirtySinceApiSync: false,
            lastSyncedAt: syncedAt,
            lastSyncedTasks: tasksToPush,
            lastServerSeq: nextServerSeq,
          });
        } else {
          useTaskStore.setState({
            syncMode: nextSyncMode,
            lastServerSeq: nextServerSeq,
          });
        }
      } else {
        useTaskStore.setState({ dirtySinceApiSync: true });
      }
    }
  } finally {
    outboundSyncInFlight = false;
    if (pendingOutboundTasks !== null) {
      void pumpOutboundSync();
    } else if (deferredHydratePending) {
      deferredHydratePending = false;
      void useTaskStore.getState().hydrateFromApi();
    }
  }
}

function persistAndStamp(
  tasks: ScheduleTask[],
  filter: TaskFilter,
  syncTasksToApi: boolean = true,
  options: { skipLocalRevision?: boolean } = {},
): string | null {
  const prevState = useTaskStore.getState();
  const dirty = syncTasksToApi ? true : prevState.dirtySinceApiSync;
  const saved = saveScheduleState({ tasks, filter, dirtySinceApiSync: dirty });
  if (syncTasksToApi && typeof window !== 'undefined') {
    if (!options.skipLocalRevision) {
      const localRevs = appendLocalRevision(prevState.tasks, tasks, { source: 'web' });
      if (prevState.historySource === 'local') {
        useTaskStore.setState({ revisions: localRevs });
      }
    }
    if (activeFileHandle) {
      void writeTasksToFileHandle(activeFileHandle, tasks).then((ok) => {
        if (!ok) {
          useTaskStore.getState().showNotice(tStorage().updateFailed, 'warning');
        }
      });
    }
    latestMutationSeq += 1;
    if (!prevState.autoSync) {
      useTaskStore.setState({ dirtySinceApiSync: true });
      return saved ? new Date().toISOString() : null;
    }
    if (!prevState.dirtySinceApiSync) {
      useTaskStore.setState({ dirtySinceApiSync: true });
    }
    pendingOutboundTasks = tasks;
    pendingOutboundSeq = latestMutationSeq;
    void pumpOutboundSync();
  }
  return saved ? new Date().toISOString() : null;
}

function tasksListChanged(prev: readonly ScheduleTask[], next: readonly ScheduleTask[]): boolean {
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i += 1) {
    if (prev[i] !== next[i]) return true;
  }
  return false;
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

  resetRemoteSession: (options = {}) => {
    const { clearLocalData = false } = options;
    latestMutationSeq += 1;
    pendingOutboundTasks = null;
    deferredHydratePending = false;
    saveLastSyncedTasks(null);
    if (clearLocalData) {
      clearLocalRevisions();
      useMilestoneSkillStore.getState().reset();
      saveScheduleState({ tasks: [], filter: 'all', dirtySinceApiSync: false });
      set({
        tasks: [],
        filter: 'all',
        searchQuery: '',
        syncMode: activeFileHandle ? 'file' : 'local',
        liveConnected: false,
        lastServerSeq: null,
        hasHydratedOnce: false,
        lastSyncedAt: null,
        lastSyncedTasks: null,
        dirtySinceApiSync: false,
        revisions: [],
        historySource: 'local',
        undoSnapshot: null,
      });
      return;
    }
    set({
      liveConnected: false,
      lastServerSeq: null,
      lastSyncedAt: null,
      lastSyncedTasks: null,
      historySource: 'local',
      undoSnapshot: null,
    });
  },

  setLiveConnected: (liveConnected) => {
    if (get().liveConnected !== liveConnected) {
      set({ liveConnected });
    }
  },

  reloadFromLocalStorage: () => {
    if (outboundSyncInFlight || pendingOutboundTasks !== null || get().isSyncing) {
      return;
    }
    const loaded = loadScheduleState();
    set({
      tasks: loaded.tasks,
      lastSyncedTasks: loadLastSyncedTasks(),
      dirtySinceApiSync: loaded.dirtySinceApiSync ?? false,
      lastSavedAt: new Date().toISOString(),
      undoSnapshot: null,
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
    if ((outboundSyncInFlight || pendingOutboundTasks !== null) && !manual) {
      deferredHydratePending = true;
      return;
    }
    if (get().isSyncing) {
      deferredHydratePending = true;
      return;
    }
    const seqBeforeFetch = latestMutationSeq;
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

      // If the user made a local mutation while the fetch was in flight, abort applying stale remote state
      if (
        latestMutationSeq !== seqBeforeFetch ||
        outboundSyncInFlight ||
        pendingOutboundTasks !== null
      ) {
        deferredHydratePending = true;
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
        if (latestMutationSeq !== seqBeforeFetch) {
          deferredHydratePending = true;
          return;
        }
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
        syncMode: activeFileHandle ? 'file' : 'api',
        hasHydratedOnce: true,
        lastServerSeq: nextServerSeq !== null ? nextServerSeq : state.lastServerSeq,
        storagePath: storageInfo?.dataFile ?? snapshot.dataFile ?? state.storagePath,
        storageSource: storageInfo?.source ?? state.storageSource,
        dirtySinceApiSync: nextDirty,
        lastSavedAt: syncedAt,
        lastSyncedAt: nextDirty ? state.lastSyncedAt : syncedAt,
        lastSyncedTasks: nextDirty ? state.lastSyncedTasks : finalTasks,
        undoSnapshot: merged.changedLocally ? null : state.undoSnapshot,
        toast: notice ?? state.toast,
      }));

      void get().loadHistory();
    } finally {
      set({ isSyncing: false });
      if (deferredHydratePending && !outboundSyncInFlight && pendingOutboundTasks === null) {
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
        set((state) => ({
          tasks: res.tasks,
          syncMode: activeFileHandle ? 'file' : 'api',
          dirtySinceApiSync: false,
          lastSavedAt: nowIso,
          lastSyncedAt: nowIso,
          lastSyncedTasks: res.tasks,
          lastServerSeq:
            typeof res.revision?.seq === 'number' ? res.revision.seq : state.lastServerSeq,
          undoSnapshot: prevTasks,
          toast: makeToast(tSync().restoredToast(seq), { tone: 'success', canUndo: true }),
        }));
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
    const lastSavedAt = persistAndStamp(restoredTasks, filter, true, { skipLocalRevision: true });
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
      const nowIso = new Date().toISOString();
      saveScheduleState({ tasks: res.tasks, filter, dirtySinceApiSync: false });
      saveLastSyncedTasks(res.tasks);
      set({
        tasks: res.tasks,
        syncMode: activeFileHandle ? 'file' : 'api',
        storagePath: res.dataFile,
        storageSource: res.source,
        dirtySinceApiSync: false,
        lastServerSeq: null,
        lastSyncedAt: nowIso,
        lastSyncedTasks: res.tasks,
        lastSavedAt: nowIso,
        undoSnapshot: null,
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
      latestMutationSeq += 1;
      saveScheduleState({ tasks: picked.tasks, filter, dirtySinceApiSync: true });
      set({
        tasks: picked.tasks,
        syncMode: 'file',
        dirtySinceApiSync: true,
        storagePath: picked.name,
        storageSource: 'config',
        lastSavedAt: new Date().toISOString(),
        undoSnapshot: null,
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
      } else {
        // Drop dangling parentId if the parent was deleted (e.g. by a remote sync)
        const { parentId: _dropped, ...rest } = input;
        resolvedInput = rest;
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
    if (updatedTarget === prevTask) {
      return;
    }
    const scopeChanged =
      !updatedTarget.parentId &&
      (updatedTarget.project !== prevTask.project || updatedTarget.workItem !== prevTask.workItem);
    const mapped = prevTasks.map((task) => {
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
    const nextTasks =
      patch.parentId !== undefined
        ? normalizeQueueOrders(migrateLegacySubtasks(mapped).tasks)
        : mapped;
    const deadlineChanged =
      !prevTask.parentId && patch.deadline !== undefined && patch.deadline !== prevTask.deadline;
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set((state) => ({
      tasks: nextTasks,
      lastSavedAt,
      undoSnapshot: null,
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
    const childScopePatch: UpdateTaskPatch = {
      ...(patch.project !== undefined ? { project: patch.project } : {}),
      ...(patch.workItem !== undefined ? { workItem: patch.workItem } : {}),
    };
    let updatedCount = 0;
    const nextTasks = prevTasks.map((task) => {
      const isDirect = idSet.has(task.id);
      const isChildOfMoved = Boolean(propagateScope && task.parentId && idSet.has(task.parentId));
      if (!isDirect && !isChildOfMoved) return task;
      const next = applyTaskPatch(task, isDirect ? patch : childScopePatch, nowIso);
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
    const prevTasks = get().tasks;
    const nowIso = new Date().toISOString();
    const updated = prevTasks.map((task) =>
      task.id === taskId ? toggleTaskCompletion(task, nowIso) : task,
    );
    if (!tasksListChanged(prevTasks, updated)) {
      return;
    }
    const nextTasks = normalizeQueueOrders(updated);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set((state) => ({
      tasks: nextTasks,
      lastSavedAt,
      undoSnapshot: null,
      highlightedTaskId: taskId,
      highlightSeq: state.highlightSeq + 1,
    }));
  },

  setTaskStatus: (taskId, status) => {
    const prevTasks = get().tasks;
    const nowIso = new Date().toISOString();
    const updated = prevTasks.map((task) =>
      task.id === taskId ? transitionTaskStatus(task, status, nowIso) : task,
    );
    if (!tasksListChanged(prevTasks, updated)) {
      return;
    }
    const nextTasks = normalizeQueueOrders(updated);
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set({ tasks: nextTasks, lastSavedAt, undoSnapshot: null });
  },

  jumpToFront: (taskId) => {
    const prevTasks = get().tasks;
    const nextTasks = jumpTaskInQueue(prevTasks, taskId, 0);
    if (!tasksListChanged(prevTasks, nextTasks)) {
      return;
    }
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
    const prevTasks = get().tasks;
    const nextTasks = releaseTaskFromQueue(prevTasks, taskId);
    if (!tasksListChanged(prevTasks, nextTasks)) {
      return;
    }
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
    const prevTasks = get().tasks;
    const nextTasks = moveQueuedTaskByOffset(prevTasks, taskId, delta);
    if (!tasksListChanged(prevTasks, nextTasks)) {
      return;
    }
    const lastSavedAt = persistAndStamp(nextTasks, get().filter);
    set((state) => ({
      tasks: nextTasks,
      lastSavedAt,
      undoSnapshot: null,
      highlightedTaskId: taskId,
      highlightSeq: state.highlightSeq + 1,
    }));
  },

  reorderByDrop: (activeId, overId) => {
    const prevTasks = get().tasks;
    const prevTarget = prevTasks.find((t) => t.id === activeId);
    const nextTasks = reorderActiveTaskByDrop(prevTasks, activeId, overId);
    if (!tasksListChanged(prevTasks, nextTasks)) {
      return;
    }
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

  clearCompleted: (taskIds) => {
    const prevTasks = get().tasks;
    const scopeSet = taskIds ? new Set(taskIds) : null;
    const completedTopIds = new Set(
      prevTasks
        .filter(
          (task) =>
            !task.parentId && isTaskCompleted(task) && (scopeSet === null || scopeSet.has(task.id)),
        )
        .map((t) => t.id),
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
    const nextTasks =
      mode === 'replace'
        ? normalizeQueueOrders(parsed)
        : normalizeQueueOrders([...prevTasks, ...parsed]);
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
    if (changed) {
      const lastSavedAt = persistAndStamp(nextTasks, get().filter);
      set({ tasks: nextTasks, lastSavedAt, undoSnapshot: null });
    }
    void useMilestoneSkillStore
      .getState()
      .renameProjectScope(oldName, nextName, get().syncMode === 'api');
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
    if (changed) {
      const lastSavedAt = persistAndStamp(nextTasks, get().filter);
      set({ tasks: nextTasks, lastSavedAt, undoSnapshot: null });
    }
    void useMilestoneSkillStore.getState().clearProjectScope(name, get().syncMode === 'api');
  },

  renameWorkItemInTasks: (project, oldName, newName) => {
    const oldLower = oldName.trim().toLowerCase();
    const nextName = newName.trim();
    if (!oldLower || !nextName) return;
    const isUnassignedOnly = project === UNASSIGNED_PROJECT_FILTER;
    const projectLower = !isUnassignedOnly ? (project?.trim().toLowerCase() ?? null) : null;
    const prevTasks = get().tasks;
    const nowIso = new Date().toISOString();
    let changed = false;
    const nextTasks = prevTasks.map((task) => {
      const taskProject = (task.project ?? '').trim().toLowerCase();
      const matchesProject = isUnassignedOnly
        ? taskProject === ''
        : projectLower === null || taskProject === projectLower;
      if (matchesProject && (task.workItem ?? '').trim().toLowerCase() === oldLower) {
        changed = true;
        return { ...task, workItem: nextName, updatedAt: nowIso };
      }
      return task;
    });
    if (changed) {
      const lastSavedAt = persistAndStamp(nextTasks, get().filter);
      set({ tasks: nextTasks, lastSavedAt, undoSnapshot: null });
    }
    void useMilestoneSkillStore
      .getState()
      .renameMilestoneScope(project, oldName, nextName, get().syncMode === 'api');
  },

  clearWorkItemFromTasks: (project, name) => {
    const targetLower = name.trim().toLowerCase();
    if (!targetLower) return;
    const isUnassignedOnly = project === UNASSIGNED_PROJECT_FILTER;
    const projectLower = !isUnassignedOnly ? (project?.trim().toLowerCase() ?? null) : null;
    const prevTasks = get().tasks;
    const nowIso = new Date().toISOString();
    let changed = false;
    const nextTasks = prevTasks.map((task) => {
      const taskProject = (task.project ?? '').trim().toLowerCase();
      const matchesProject = isUnassignedOnly
        ? taskProject === ''
        : projectLower === null || taskProject === projectLower;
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
    set({ tasks: nextTasks, lastSavedAt, undoSnapshot: null });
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
    set({ toast: makeToast(message, { tone }) });
  },
}));
