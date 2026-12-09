import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setConfiguredBackendUrl, setStoredAuthToken } from '@/api/scheduleApi';
import { AppContextMenu } from '@/components/AppContextMenu';
import { AuthModal } from '@/components/AuthModal';
import { BulkActionBar, type BulkCopyFormat } from '@/components/BulkActionBar';
import { FilterBar, type FilterCounts } from '@/components/FilterBar';
import { ProjectBar } from '@/components/ProjectBar';
import { PublicShareView } from '@/components/PublicShareView';
import { ScheduleHeader } from '@/components/ScheduleHeader';
import { ShareExportModal } from '@/components/ShareExportModal';
import { ShortcutHelpModal } from '@/components/ShortcutHelpModal';
import { SyncHistoryModal } from '@/components/SyncHistoryModal';
import { TaskBoardView } from '@/components/TaskBoardView';
import { TaskComposer } from '@/components/TaskComposer';
import { TaskList } from '@/components/TaskList';
import { ToastBar } from '@/components/ToastBar';
import { WorkItemGroupList } from '@/components/WorkItemGroupList';
import { describeDeadline } from '@/domain/deadline';
import {
  compareNaturalNames,
  normalizeProjectName,
  UNASSIGNED_PROJECT_FILTER,
} from '@/domain/project';
import { partitionScheduleTasks } from '@/domain/scheduleSort';
import {
  type CopyRangePreset,
  collectShareTaskBundle,
  formatShareCleanMarkdown,
  formatSharePlainText,
  selectTasksByCopyPreset,
} from '@/domain/shareFormat';
import {
  isImageAttachment,
  isTaskCompleted,
  type ScheduleTask,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { computeTaskDiff } from '@/domain/taskHistory';
import { useMarqueeSelect } from '@/hooks/useMarqueeSelect';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { useTaskKeyboardNav } from '@/hooks/useTaskKeyboardNav';
import { formatHeaderDate } from '@/i18n';
import { useI18n } from '@/i18n/useI18n';
import {
  DEFAULT_NATIVE_BACKEND_URL,
  initNativeAppBridge,
  isIosNativeApp,
  type NativeShareExportSnapshot,
  type NativeTaskDetailSnapshot,
  type NativeTaskItemSnapshot,
  pickNativePhotoAsFile,
  subscribeNativeChromeActions,
  syncNativeChromeState,
  triggerHaptic,
} from '@/native/capacitor';
import { storeTaskAttachmentFile } from '@/storage/markdownExportClient';
import {
  loadInitialUiViewState,
  loadStoredUiViewState,
  parseUiViewStateFromSearch,
  saveStoredUiViewState,
  syncUiViewStateToUrl,
} from '@/storage/uiViewState';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useMilestoneSkillStore } from '@/store/useMilestoneSkillStore';
import { useProjectStore } from '@/store/useProjectStore';
import { useShareModalStore } from '@/store/useShareModalStore';
import { useTaskStore } from '@/store/useTaskStore';
import { copyTextToClipboard } from '@/utils/clipboard';
import {
  copyMultipleTasksMarkdownAction,
  copyMultipleTasksPlainTextAction,
  copyMultipleTaskTitlesAction,
  duplicateMultipleTasksAction,
  openShareModalForTasks,
} from '@/utils/entityCopyActions';

function detectPublicShareId(): string | null {
  if (typeof window === 'undefined') return null;
  const pathMatch = /^\/s\/([a-zA-Z0-9_-]{6,64})\/?$/.exec(window.location.pathname);
  if (pathMatch?.[1]) return pathMatch[1];
  const queryShare = new URLSearchParams(window.location.search).get('share')?.trim();
  if (queryShare && /^[a-zA-Z0-9_-]{6,64}$/.test(queryShare)) return queryShare;
  return null;
}

export function App() {
  const shareId = detectPublicShareId();
  const syncSystemPreference = useAppearanceStore((state) => state.syncSystemPreference);
  useEffect(() => {
    if (shareId) {
      syncSystemPreference();
    }
  }, [shareId, syncSystemPreference]);

  if (shareId) {
    return <PublicShareView shareId={shareId} />;
  }
  return <ScheduleWorkspace />;
}

function ScheduleWorkspace() {
  const tasks = useTaskStore((state) => state.tasks);
  const filter = useTaskStore((state) => state.filter);
  const searchQuery = useTaskStore((state) => state.searchQuery);
  const lastSavedAt = useTaskStore((state) => state.lastSavedAt);
  const syncMode = useTaskStore((state) => state.syncMode);
  const autoSync = useTaskStore((state) => state.autoSync);
  const isSyncing = useTaskStore((state) => state.isSyncing);
  const liveConnected = useTaskStore((state) => state.liveConnected);
  const hasHydratedOnce = useTaskStore((state) => state.hasHydratedOnce);
  const lastSyncedTasks = useTaskStore((state) => state.lastSyncedTasks);
  const storagePath = useTaskStore((state) => state.storagePath);
  const storageSource = useTaskStore((state) => state.storageSource);
  const highlightedTaskId = useTaskStore((state) => state.highlightedTaskId);
  const highlightSeq = useTaskStore((state) => state.highlightSeq);
  const toast = useTaskStore((state) => state.toast);
  const undoSnapshot = useTaskStore((state) => state.undoSnapshot);
  const hydrateFromApi = useTaskStore((state) => state.hydrateFromApi);
  const setApiStorageLocation = useTaskStore((state) => state.setApiStorageLocation);
  const linkLocalSaveFile = useTaskStore((state) => state.linkLocalSaveFile);
  const linkLocalOpenFile = useTaskStore((state) => state.linkLocalOpenFile);
  const unlinkLocalFile = useTaskStore((state) => state.unlinkLocalFile);

  const addTask = useTaskStore((state) => state.addTask);
  const updateTask = useTaskStore((state) => state.updateTask);
  const bulkUpdateTasks = useTaskStore((state) => state.bulkUpdateTasks);
  const bulkSetStatus = useTaskStore((state) => state.bulkSetStatus);
  const bulkDeleteTasks = useTaskStore((state) => state.bulkDeleteTasks);
  const deleteTask = useTaskStore((state) => state.deleteTask);
  const toggleComplete = useTaskStore((state) => state.toggleComplete);
  const setTaskStatus = useTaskStore((state) => state.setTaskStatus);
  const jumpToFront = useTaskStore((state) => state.jumpToFront);
  const releaseFromQueue = useTaskStore((state) => state.releaseFromQueue);
  const moveInQueue = useTaskStore((state) => state.moveInQueue);
  const reorderByDrop = useTaskStore((state) => state.reorderByDrop);
  const clearCompleted = useTaskStore((state) => state.clearCompleted);
  const setFilter = useTaskStore((state) => state.setFilter);
  const setSearchQuery = useTaskStore((state) => state.setSearchQuery);
  const importTasksJson = useTaskStore((state) => state.importTasksJson);
  const importTasksMarkdown = useTaskStore((state) => state.importTasksMarkdown);
  const renameProjectInTasks = useTaskStore((state) => state.renameProjectInTasks);
  const clearProjectFromTasks = useTaskStore((state) => state.clearProjectFromTasks);
  const renameWorkItemInTasks = useTaskStore((state) => state.renameWorkItemInTasks);
  const clearWorkItemFromTasks = useTaskStore((state) => state.clearWorkItemFromTasks);
  const resetToStarterTasks = useTaskStore((state) => state.resetToStarterTasks);
  const selectedProject = useProjectStore((state) => state.selectedProject);
  const setSelectedProject = useProjectStore((state) => state.setSelectedProject);
  const viewMode = useProjectStore((state) => state.viewMode);
  const setViewMode = useProjectStore((state) => state.setViewMode);
  const undoLastAction = useTaskStore((state) => state.undoLastAction);
  const dismissToast = useTaskStore((state) => state.dismissToast);
  const showNotice = useTaskStore((state) => state.showNotice);
  const theme = useAppearanceStore((state) => state.theme);
  const resolvedMode = useAppearanceStore((state) => state.resolvedMode);
  const setTheme = useAppearanceStore((state) => state.setTheme);
  const toggleLightDark = useAppearanceStore((state) => state.toggleLightDark);
  const syncSystemPreference = useAppearanceStore((state) => state.syncSystemPreference);
  const authBackendUrl = useAuthStore((state) => state.backendUrl);
  const authRequired = useAuthStore((state) => state.authRequired);
  const authenticated = useAuthStore((state) => state.authenticated);
  const authUser = useAuthStore((state) => state.user);
  const authModalOpen = useAuthStore((state) => state.modalOpen);
  const openAuthModal = useAuthStore((state) => state.openModal);
  const closeAuthModal = useAuthStore((state) => state.closeModal);
  const refreshAuthStatus = useAuthStore((state) => state.refreshStatus);

  const { locale, setLocale, t } = useI18n();
  const composerInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [now, setNow] = useState(() => new Date());
  const [completedExpanded, setCompletedExpanded] = useState(
    () => loadInitialUiViewState().completedExpanded,
  );
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(
    () => loadInitialUiViewState().expandedTaskId,
  );
  const [renameRequest, setRenameRequest] = useState<{ taskId: string; seq: number } | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [headerModalOpen, setHeaderModalOpen] = useState(false);
  const shareModalState = useShareModalStore();
  const shareModalOpen = shareModalState.open;
  const [selectionMode, setSelectionMode] = useState(false);
  const [multiSelectedIds, setMultiSelectedIds] = useState<Set<string>>(() => new Set());
  const selectionAnchorRef = useRef<string | null>(null);

  const pendingSyncCount = useMemo(() => {
    if (!lastSyncedTasks) {
      return 0;
    }
    const diff = computeTaskDiff(lastSyncedTasks, tasks);
    return diff.added + diff.modified + diff.removed;
  }, [lastSyncedTasks, tasks]);

  const realtimeEnabled = autoSync && (!authRequired || authenticated);
  const realtimeConnectionKey = `${authBackendUrl}|${authUser?.id ?? 'anon'}|${authRequired ? 'auth' : 'open'}`;
  useRealtimeSync({
    enabled: realtimeEnabled,
    connectionKey: realtimeConnectionKey,
  });

  useEffect(() => {
    void refreshAuthStatus().then(() => hydrateFromApi());
    const handleFocus = () => {
      setNow(new Date());
      void refreshAuthStatus().then(() => hydrateFromApi());
    };
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSchemeChange = () => syncSystemPreference();
    window.addEventListener('focus', handleFocus);
    mediaQuery.addEventListener('change', handleSchemeChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', handleFocus);
      mediaQuery.removeEventListener('change', handleSchemeChange);
    };
  }, [hydrateFromApi, refreshAuthStatus, syncSystemPreference]);

  useEffect(() => {
    syncUiViewStateToUrl({
      selectedProject,
      viewMode,
      filter,
      searchQuery,
      expandedTaskId,
    });
  }, [selectedProject, viewMode, filter, searchQuery, expandedTaskId]);

  useEffect(() => {
    saveStoredUiViewState({ completedExpanded });
  }, [completedExpanded]);

  useEffect(() => {
    saveStoredUiViewState({ expandedTaskId });
  }, [expandedTaskId]);

  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseUiViewStateFromSearch(
        window.location.search,
        loadStoredUiViewState(useTaskStore.getState().filter),
      );
      setSelectedProject(parsed.state.selectedProject);
      setViewMode(parsed.state.viewMode);
      setFilter(parsed.state.filter);
      setSearchQuery(parsed.state.searchQuery);
      setExpandedTaskId(parsed.state.expandedTaskId);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [setFilter, setSearchQuery, setSelectedProject, setViewMode]);

  const topLevelTasks = useMemo(() => tasks.filter((task) => !task.parentId), [tasks]);

  const childrenByParentId = useMemo(() => {
    const map = new Map<string, ScheduleTask[]>();
    for (const task of tasks) {
      if (!task.parentId) continue;
      const list = map.get(task.parentId) ?? [];
      list.push(task);
      map.set(task.parentId, list);
    }
    return map;
  }, [tasks]);

  const projectScopedTasks = useMemo(() => {
    if (selectedProject === null) {
      return topLevelTasks;
    }
    if (selectedProject === UNASSIGNED_PROJECT_FILTER) {
      return topLevelTasks.filter((task) => !normalizeProjectName(task.project));
    }
    const targetLower = selectedProject.toLowerCase();
    return topLevelTasks.filter(
      (task) => (task.project ?? '').trim().toLowerCase() === targetLower,
    );
  }, [topLevelTasks, selectedProject]);

  const filterCounts = useMemo<FilterCounts>(() => {
    let done = 0;
    let inProgress = 0;
    let blocked = 0;
    let inReview = 0;
    let todo = 0;
    for (const task of projectScopedTasks) {
      if (isTaskCompleted(task)) {
        done += 1;
      } else if (task.status === 'in_progress') {
        inProgress += 1;
      } else if (task.status === 'blocked') {
        blocked += 1;
      } else if (task.status === 'in_review') {
        inReview += 1;
      } else {
        todo += 1;
      }
    }
    return {
      all: projectScopedTasks.length,
      active: projectScopedTasks.length - done,
      in_progress: inProgress,
      blocked,
      in_review: inReview,
      todo,
      done,
    };
  }, [projectScopedTasks]);

  const orderedVisibleTasks = useMemo<ScheduleTask[]>(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const filtered = projectScopedTasks.filter((task) => {
      if (normalizedQuery) {
        const selfMatches = task.title.toLowerCase().includes(normalizedQuery);
        const childMatches = (childrenByParentId.get(task.id) ?? []).some(
          (child) =>
            child.title.toLowerCase().includes(normalizedQuery) ||
            (child.details ?? '').toLowerCase().includes(normalizedQuery),
        );
        if (!selfMatches && !childMatches) {
          return false;
        }
      }
      if (viewMode === 'board') {
        return true;
      }
      if (filter === 'active') {
        return task.status !== 'done';
      }
      if (filter === 'in_progress') {
        return task.status === 'in_progress';
      }
      if (filter === 'blocked') {
        return task.status === 'blocked';
      }
      if (filter === 'in_review') {
        return task.status === 'in_review';
      }
      if (filter === 'todo') {
        return task.status === 'todo';
      }
      if (filter === 'done') {
        return task.status === 'done';
      }
      return true;
    });
    const { queued, scheduled, completed } = partitionScheduleTasks(filtered);
    return completedExpanded ? [...queued, ...scheduled, ...completed] : [...queued, ...scheduled];
  }, [projectScopedTasks, childrenByParentId, filter, searchQuery, completedExpanded, viewMode]);

  useEffect(() => {
    if (selectedTaskId && !orderedVisibleTasks.some((item) => item.id === selectedTaskId)) {
      setSelectedTaskId(null);
    }
    if (hasHydratedOnce && expandedTaskId && !tasks.some((item) => item.id === expandedTaskId)) {
      setExpandedTaskId(null);
    }
    setMultiSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const visibleIds = new Set(orderedVisibleTasks.map((item) => item.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (visibleIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [orderedVisibleTasks, selectedTaskId, expandedTaskId, tasks, hasHydratedOnce]);

  useEffect(() => {
    if (!selectionMode) return;
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectionMode(false);
        setMultiSelectedIds(new Set());
        selectionAnchorRef.current = null;
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [selectionMode]);

  const handleToggleSelectionMode = useCallback(() => {
    setSelectionMode((prev) => {
      const next = !prev;
      if (!next) {
        setMultiSelectedIds(new Set());
        selectionAnchorRef.current = null;
      } else {
        setExpandedTaskId(null);
      }
      return next;
    });
  }, []);

  const handleToggleMultiSelect = useCallback(
    (taskId: string, shiftKey: boolean) => {
      triggerHaptic('selection');
      setSelectionMode(true);
      setExpandedTaskId(null);
      setMultiSelectedIds((prev) => {
        const next = new Set(prev);
        const anchorId = selectionAnchorRef.current ?? selectedTaskId;
        if (shiftKey && anchorId && anchorId !== taskId) {
          const ids = orderedVisibleTasks.map((item) => item.id);
          const start = ids.indexOf(anchorId);
          const end = ids.indexOf(taskId);
          if (start >= 0 && end >= 0) {
            const [lo, hi] = start < end ? [start, end] : [end, start];
            for (let i = lo; i <= hi; i += 1) {
              const id = ids[i];
              if (id) next.add(id);
            }
            selectionAnchorRef.current = anchorId;
            return next;
          }
        }
        if (next.has(taskId)) {
          next.delete(taskId);
        } else {
          next.add(taskId);
        }
        selectionAnchorRef.current = taskId;
        return next;
      });
    },
    [orderedVisibleTasks, selectedTaskId],
  );

  const handleExitMultiSelect = useCallback(() => {
    setSelectionMode(false);
    setMultiSelectedIds(new Set());
    selectionAnchorRef.current = null;
  }, []);

  const handleSelectAllVisible = useCallback(() => {
    if (orderedVisibleTasks.length === 0) return;
    setSelectionMode(true);
    setExpandedTaskId(null);
    setMultiSelectedIds(new Set(orderedVisibleTasks.map((item) => item.id)));
  }, [orderedVisibleTasks]);

  const handleBulkMove = useCallback(
    (patch: UpdateTaskPatch) => {
      const ids = [...multiSelectedIds];
      if (ids.length === 0) return;
      const moved = bulkUpdateTasks(ids, patch, t.bulk.movedToast(ids.length));
      if (moved > 0) {
        handleExitMultiSelect();
      }
    },
    [bulkUpdateTasks, handleExitMultiSelect, multiSelectedIds, t.bulk],
  );

  const handleBulkSetStatus = useCallback(
    (status: TaskStatus) => {
      const ids = [...multiSelectedIds];
      if (ids.length === 0) return;
      const updated = bulkSetStatus(
        ids,
        status,
        t.bulk.statusUpdatedToast(ids.length, t.status[status]),
      );
      if (updated > 0) {
        handleExitMultiSelect();
      }
    },
    [bulkSetStatus, handleExitMultiSelect, multiSelectedIds, t.bulk, t.status],
  );

  const handleBulkDelete = useCallback(() => {
    const ids = [...multiSelectedIds];
    if (ids.length === 0) return;
    triggerHaptic('warning');
    const removed = bulkDeleteTasks(ids, t.bulk.deletedToast(ids.length));
    if (removed > 0) {
      handleExitMultiSelect();
    }
  }, [bulkDeleteTasks, handleExitMultiSelect, multiSelectedIds, t.bulk]);

  const handleBulkCopy = useCallback(
    (format: BulkCopyFormat) => {
      const ids = [...multiSelectedIds];
      if (ids.length === 0) return;
      if (format === 'rich-plain') {
        void copyMultipleTasksPlainTextAction(ids);
      } else if (format === 'markdown') {
        void copyMultipleTasksMarkdownAction(ids);
      } else {
        void copyMultipleTaskTitlesAction(ids, format);
      }
    },
    [multiSelectedIds],
  );

  const workspaceRef = useRef<HTMLDivElement>(null);
  const { marqueeRect } = useMarqueeSelect({
    containerRef: workspaceRef,
    disabled: shortcutsOpen || syncModalOpen || authModalOpen,
    existingSelectedIds: multiSelectedIds,
    onMarqueeSelectionChange: (nextIds) => {
      if (nextIds.size > 0) {
        setSelectionMode(true);
        setExpandedTaskId(null);
      }
      setMultiSelectedIds(nextIds);
    },
  });

  const handleToggleExpand = useCallback((taskId: string) => {
    setSelectedTaskId(taskId);
    setExpandedTaskId((prev) => (prev === taskId ? null : taskId));
  }, []);

  const handleRequestRename = useCallback((taskId: string) => {
    setSelectedTaskId(taskId);
    setRenameRequest((prev) => ({ taskId, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const handleToggleComplete = useCallback(
    (taskId: string) => {
      const target = tasks.find((item) => item.id === taskId);
      triggerHaptic(target && !isTaskCompleted(target) ? 'success' : 'light');
      toggleComplete(taskId);
    },
    [tasks, toggleComplete],
  );

  const handleFilterChange = useCallback(
    (nextFilter: typeof filter) => {
      triggerHaptic('selection');
      setFilter(nextFilter);
    },
    [setFilter],
  );

  const handleViewModeChange = useCallback(
    (nextMode: typeof viewMode) => {
      triggerHaptic('selection');
      setViewMode(nextMode);
    },
    [setViewMode],
  );

  const handleJumpToFront = useCallback(
    (taskId: string) => {
      triggerHaptic('medium');
      jumpToFront(taskId);
    },
    [jumpToFront],
  );

  useEffect(() => {
    return initNativeAppBridge({
      onResume: () => {
        void refreshAuthStatus();
        void hydrateFromApi({ force: true });
      },
      onPullToRefresh: () => {
        void refreshAuthStatus();
        void hydrateFromApi({ force: true });
      },
      onBackButton: () => {
        if (useShareModalStore.getState().open) {
          useShareModalStore.getState().closeShare();
          return true;
        }
        if (authModalOpen) {
          closeAuthModal();
          return true;
        }
        if (syncModalOpen) {
          setSyncModalOpen(false);
          return true;
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return true;
        }
        if (selectionMode) {
          handleExitMultiSelect();
          return true;
        }
        if (expandedTaskId) {
          setExpandedTaskId(null);
          return true;
        }
        return false;
      },
    });
  }, [
    authModalOpen,
    closeAuthModal,
    expandedTaskId,
    handleExitMultiSelect,
    hydrateFromApi,
    refreshAuthStatus,
    selectionMode,
    shortcutsOpen,
    syncModalOpen,
  ]);

  const iosNative = isIosNativeApp();
  const milestoneSkills = useMilestoneSkillStore((state) => state.items);

  const nativeProjectsSummary = useMemo(() => {
    const projectMap = new Map<string, { name: string; activeCount: number; totalCount: number }>();
    const milestonesMap = new Map<string, Set<string>>();
    const allMilestonesSet = new Set<string>();
    let unassignedCount = 0;

    for (const task of topLevelTasks) {
      const proj = normalizeProjectName(task.project);
      const ms = task.workItem?.trim();
      if (ms) {
        allMilestonesSet.add(ms);
      }
      if (!proj) {
        unassignedCount += 1;
        continue;
      }
      const key = proj.toLowerCase();
      const entry = projectMap.get(key) ?? { name: proj, activeCount: 0, totalCount: 0 };
      entry.totalCount += 1;
      if (!isTaskCompleted(task)) {
        entry.activeCount += 1;
      }
      projectMap.set(key, entry);
      if (ms) {
        const set = milestonesMap.get(entry.name) ?? new Set<string>();
        set.add(ms);
        milestonesMap.set(entry.name, set);
      }
    }

    const projects = [...projectMap.values()].sort((a, b) => compareNaturalNames(a.name, b.name));
    const milestonesByProject: Record<string, string[]> = {};
    for (const [projName, set] of milestonesMap.entries()) {
      milestonesByProject[projName] = [...set].sort(compareNaturalNames);
    }
    const allMilestones = [...allMilestonesSet].sort(compareNaturalNames);
    return { projects, unassignedCount, milestonesByProject, allMilestones };
  }, [topLevelTasks]);

  const activeNativeTaskDetail = useMemo<NativeTaskDetailSnapshot | null>(() => {
    if (!iosNative || !expandedTaskId) {
      return null;
    }
    const target = tasks.find((item) => item.id === expandedTaskId);
    if (!target) {
      return null;
    }
    const childTasks = childrenByParentId.get(target.id) ?? [];
    return {
      id: target.id,
      title: target.title,
      status: target.status,
      deadline: target.deadline,
      isQueued: target.queueOrder !== null,
      project: target.project ?? '',
      workItem: target.workItem ?? '',
      details: target.details ?? '',
      plan: target.plan ?? '',
      subtasks: childTasks.map((child) => ({
        id: child.id,
        title: child.title,
        completed: isTaskCompleted(child),
      })),
      attachments: (target.attachments ?? []).map((att) => ({
        id: att.id,
        name: att.name,
        mimeType: att.mimeType,
        url: att.dataUrl || att.url,
      })),
    };
  }, [childrenByParentId, expandedTaskId, iosNative, tasks]);

  const nativeTaskSnapshots = useMemo(() => {
    if (!iosNative) {
      return {
        visibleTasks: [] as NativeTaskItemSnapshot[],
        completedTasks: [] as NativeTaskItemSnapshot[],
      };
    }
    const toSnapshot = (task: ScheduleTask): NativeTaskItemSnapshot => {
      const meta = describeDeadline(task.deadline, now, locale);
      const childTasks = childrenByParentId.get(task.id) ?? [];
      const subtaskDone = childTasks.filter(isTaskCompleted).length;
      return {
        id: task.id,
        title: task.title,
        status: task.status,
        deadline: task.deadline,
        deadlineLabel: meta.compactLabel,
        deadlineTone: meta.urgency === 'upcoming' ? 'normal' : meta.urgency,
        queueOrder: task.queueOrder,
        project: task.project ?? '',
        workItem: task.workItem ?? '',
        hasDetails: Boolean(task.details?.trim()),
        hasPlan: Boolean(task.plan?.trim()),
        subtaskDone,
        subtaskTotal: childTasks.length,
        attachmentCount: task.attachments?.length ?? 0,
        completed: isTaskCompleted(task),
      };
    };

    const visiblePartition = partitionScheduleTasks(orderedVisibleTasks);
    const activeSnapshots = [...visiblePartition.queued, ...visiblePartition.scheduled].map(
      toSnapshot,
    );
    const completedSnapshots = visiblePartition.completed.map(toSnapshot);
    return {
      visibleTasks: filter === 'done' ? completedSnapshots : activeSnapshots,
      completedTasks: completedSnapshots,
    };
  }, [childrenByParentId, filter, iosNative, locale, now, orderedVisibleTasks]);

  const activeNativeSharePayload = useMemo<NativeShareExportSnapshot | null>(() => {
    if (!iosNative || !shareModalState.open || !shareModalState.payload) {
      return null;
    }
    const sharePayload = shareModalState.payload;
    const opts = { includeSubtasks: true, includeDetails: true, locale };
    return {
      id: `${sharePayload.title}:${sharePayload.tasks.length}:${sharePayload.tasks[0]?.id ?? ''}`,
      title: sharePayload.title,
      plainText: formatSharePlainText(sharePayload, opts, now),
      markdown: formatShareCleanMarkdown(sharePayload, opts, now),
      taskCount: sharePayload.tasks.length,
    };
  }, [iosNative, locale, now, shareModalState.open, shareModalState.payload]);

  const hasActiveWebModal =
    !iosNative &&
    (authModalOpen || syncModalOpen || shareModalOpen || shortcutsOpen || headerModalOpen);

  useEffect(() => {
    if (!iosNative) {
      return;
    }
    const canvasHex =
      getComputedStyle(document.documentElement).getPropertyValue('--color-canvas').trim() ||
      (resolvedMode === 'dark' ? '#191919' : '#f7f6f3');
    const totalDone = topLevelTasks.filter(isTaskCompleted).length;
    syncNativeChromeState({
      title: t.app.title,
      viewMode,
      resolvedMode,
      theme,
      locale,
      canvasHex,
      dateText: formatHeaderDate(now, locale),
      progressDone: totalDone,
      progressTotal: topLevelTasks.length,
      projects: nativeProjectsSummary.projects,
      unassignedCount: nativeProjectsSummary.unassignedCount,
      selectedProject,
      milestonesByProject: nativeProjectsSummary.milestonesByProject,
      allMilestones: nativeProjectsSummary.allMilestones,
      filter,
      filterCounts: {
        all: filterCounts.all,
        active: filterCounts.active,
        done: filterCounts.done,
      },
      searchQuery,
      selectionMode,
      selectedCount: multiSelectedIds.size,
      totalVisibleCount: orderedVisibleTasks.length,
      selectedTaskIds: [...multiSelectedIds],
      visibleTasks: nativeTaskSnapshots.visibleTasks,
      completedTasks: nativeTaskSnapshots.completedTasks,
      hasActiveWebModal,
      backendBaseUrl: authBackendUrl || DEFAULT_NATIVE_BACKEND_URL,
      lastSavedText: lastSavedAt ? new Date(lastSavedAt).toLocaleTimeString(locale) : '',
      activeSharePayload: activeNativeSharePayload,
      activeTaskDetail: activeNativeTaskDetail,
      isSyncing,
      pendingCount: pendingSyncCount,
      liveConnected,
      showAuthButton: authRequired || Boolean(authBackendUrl),
      authenticated,
      username: authUser?.username ?? null,
      labels: {
        schedule: t.workItems.viewSchedule,
        grouped: t.workItems.viewGrouped,
        board: t.workItems.viewBoard,
        quickAdd: t.composer.add,
        sync: t.sync.menuItem,
        account: t.auth.menuItem,
        signIn: t.auth.signInButton,
        themeMenu: t.appearance.panelTitle,
        languageMenu: 'Language / 语言',
        switchThemeMode:
          resolvedMode === 'dark' ? t.appearance.switchToLight : t.appearance.switchToDark,
        copyMarkdown: t.header.copyMarkdown,
        exportMarkdown: t.header.exportMarkdown,
        importMarkdown: t.header.importMarkdown,
        resetStarter: t.header.resetStarter,
        searchPrompt: t.filters.searchPlaceholder,
        allProjects: t.projects.all,
        unassigned: t.projects.unassigned,
        filterAll: t.filters.labels.all,
        filterActive: t.filters.labels.active,
        filterDone: t.filters.labels.done,
        multiSelect: t.bulk.toggleSelect,
        exitMultiSelect: t.bulk.toggleSelectExit,
        quickShare: t.share.modalTitle,
        themes: {
          notion: t.appearance.themes.notion.name,
          apple: t.appearance.themes.apple.name,
          github: t.appearance.themes.github.name,
          google: t.appearance.themes.google.name,
        },
      },
    });
  }, [
    activeNativeSharePayload,
    activeNativeTaskDetail,
    authBackendUrl,
    authRequired,
    authUser?.username,
    authenticated,
    filter,
    filterCounts.active,
    filterCounts.all,
    filterCounts.done,
    hasActiveWebModal,
    iosNative,
    isSyncing,
    lastSavedAt,
    liveConnected,
    locale,
    multiSelectedIds,
    nativeProjectsSummary,
    nativeTaskSnapshots,
    now,
    orderedVisibleTasks.length,
    pendingSyncCount,
    resolvedMode,
    searchQuery,
    selectedProject,
    selectionMode,
    t,
    theme,
    topLevelTasks,
    viewMode,
  ]);

  const nativeActionCtxRef = useRef({
    handleToggleSelectionMode,
    handleSelectAllVisible,
    handleBulkSetStatus,
    handleBulkMove,
    handleBulkCopy,
    handleBulkDelete,
    handleExitMultiSelect,
    multiSelectedIds,
    projectScopedTasks,
    tasks,
    selectedProject,
    milestoneSkills,
    locale,
    t,
    showNotice,
    now,
    syncMode,
    handleToggleMultiSelect,
  });
  nativeActionCtxRef.current = {
    handleToggleSelectionMode,
    handleSelectAllVisible,
    handleBulkSetStatus,
    handleBulkMove,
    handleBulkCopy,
    handleBulkDelete,
    handleExitMultiSelect,
    multiSelectedIds,
    projectScopedTasks,
    tasks,
    selectedProject,
    milestoneSkills,
    locale,
    t,
    showNotice,
    now,
    syncMode,
    handleToggleMultiSelect,
  };

  useEffect(() => {
    if (!iosNative) {
      return;
    }
    return subscribeNativeChromeActions((action) => {
      const ctx = nativeActionCtxRef.current;
      if (
        action.type === 'set-view' &&
        (action.payload === 'schedule' ||
          action.payload === 'grouped' ||
          action.payload === 'board')
      ) {
        setViewMode(action.payload);
      } else if (action.type === 'create-task' && action.payload?.title) {
        addTask({
          title: action.payload.title,
          deadline: action.payload.deadline,
          status: action.payload.status,
          jumpToFront: Boolean(action.payload.jumpToFront),
          project: action.payload.project,
          workItem: action.payload.workItem,
          details: action.payload.details,
          plan: action.payload.plan,
        });
      } else if (action.type === 'set-search') {
        setSearchQuery(action.payload ?? '');
      } else if (action.type === 'set-project') {
        setSelectedProject(action.payload ? action.payload : null);
      } else if (
        action.type === 'set-filter' &&
        (action.payload === 'all' || action.payload === 'active' || action.payload === 'done')
      ) {
        setFilter(action.payload);
      } else if (action.type === 'toggle-selection') {
        ctx.handleToggleSelectionMode();
      } else if (action.type === 'quick-share' && action.payload) {
        if (action.payload === 'open_modal') {
          openShareModalForTasks(ctx.projectScopedTasks.map((item) => item.id));
        } else {
          const preset = action.payload as CopyRangePreset;
          const roots = selectTasksByCopyPreset(ctx.projectScopedTasks, preset, ctx.now);
          if (roots.length === 0) {
            ctx.showNotice(ctx.t.share.emptyPresetToast, 'warning');
          } else {
            const { bundle } = collectShareTaskBundle(roots, ctx.tasks);
            const scopePrefix =
              ctx.selectedProject && ctx.selectedProject !== UNASSIGNED_PROJECT_FILTER
                ? `${ctx.selectedProject} · `
                : '';
            const text = formatSharePlainText(
              {
                title: `${scopePrefix}${ctx.t.app.title}`,
                tasks: bundle,
                milestoneSkills: ctx.milestoneSkills,
              },
              { includeSubtasks: true, includeDetails: true, locale: ctx.locale },
              ctx.now,
            );
            void copyTextToClipboard(text).then((ok) => {
              ctx.showNotice(
                ok
                  ? ctx.t.contextMenu.copiedSelectedToast(roots.length)
                  : ctx.t.contextMenu.copyFailedToast,
                ok ? 'success' : 'warning',
              );
            });
          }
        }
      } else if (action.type === 'open-sync') {
        setSyncModalOpen(true);
      } else if (action.type === 'open-auth') {
        openAuthModal();
      } else if (action.type === 'toggle-theme') {
        toggleLightDark();
      } else if (
        action.type === 'set-theme' &&
        (action.payload === 'notion' ||
          action.payload === 'apple' ||
          action.payload === 'github' ||
          action.payload === 'google')
      ) {
        setTheme(action.payload);
      } else if (
        action.type === 'set-locale' &&
        (action.payload === 'zh-CN' || action.payload === 'en' || action.payload === 'ja')
      ) {
        setLocale(action.payload);
      } else if (action.type === 'bulk-select-all') {
        ctx.handleSelectAllVisible();
      } else if (action.type === 'bulk-clear') {
        setMultiSelectedIds(new Set());
      } else if (action.type === 'bulk-status' && action.payload) {
        ctx.handleBulkSetStatus(action.payload);
      } else if (action.type === 'bulk-move-project') {
        const nextProject = action.payload?.trim() ? action.payload.trim() : null;
        ctx.handleBulkMove({ project: nextProject });
      } else if (action.type === 'bulk-copy' && action.payload) {
        ctx.handleBulkCopy(action.payload);
      } else if (action.type === 'bulk-share') {
        openShareModalForTasks([...ctx.multiSelectedIds]);
      } else if (action.type === 'bulk-delete') {
        ctx.handleBulkDelete();
      } else if (action.type === 'bulk-exit') {
        ctx.handleExitMultiSelect();
      } else if (action.type === 'detail-save-task' && action.payload?.id) {
        const { id, title, status, deadline, isQueued, project, workItem, details, plan } =
          action.payload;
        const existing = ctx.tasks.find((item) => item.id === id);
        if (existing) {
          updateTask(id, {
            title,
            deadline,
            project: project ? project : null,
            workItem: workItem ? workItem : null,
            details,
            plan,
          });
          if (status && status !== existing.status) {
            setTaskStatus(id, status);
          }
          if (typeof isQueued === 'boolean') {
            const wasQueued = existing.queueOrder !== null;
            if (isQueued && !wasQueued) {
              jumpToFront(id);
            } else if (!isQueued && wasQueued) {
              releaseFromQueue(id);
            }
          }
        }
      } else if (action.type === 'detail-toggle-subtask' && action.payload) {
        toggleComplete(action.payload);
      } else if (
        action.type === 'detail-add-subtask' &&
        action.payload?.parentId &&
        action.payload.title
      ) {
        addTask({
          title: action.payload.title,
          parentId: action.payload.parentId,
        });
      } else if (action.type === 'detail-delete-subtask' && action.payload) {
        deleteTask(action.payload);
      } else if (action.type === 'detail-share-task' && action.payload) {
        openShareModalForTasks([action.payload]);
      } else if (action.type === 'detail-delete-task' && action.payload) {
        deleteTask(action.payload);
        setExpandedTaskId(null);
      } else if (action.type === 'detail-pick-photo' && action.payload) {
        const targetTaskId = action.payload;
        void pickNativePhotoAsFile().then(async (file) => {
          if (!file) return;
          try {
            const att = await storeTaskAttachmentFile(file, ctx.syncMode === 'api');
            const latest = useTaskStore.getState().tasks.find((item) => item.id === targetTaskId);
            if (!latest) return;
            const nextAttachments = [...(latest.attachments ?? []), att];
            const nextDetails = isImageAttachment(att)
              ? [latest.details?.trim(), `![${att.name}](${att.url})`].filter(Boolean).join('\n\n')
              : latest.details;
            updateTask(targetTaskId, { details: nextDetails, attachments: nextAttachments });
          } catch {
            ctx.showNotice(ctx.t.details.uploadFailed, 'warning');
          }
        });
      } else if (
        action.type === 'detail-delete-attachment' &&
        action.payload?.taskId &&
        action.payload.attachmentId
      ) {
        const target = ctx.tasks.find((item) => item.id === action.payload?.taskId);
        if (target) {
          const nextAttachments = (target.attachments ?? []).filter(
            (att) => att.id !== action.payload?.attachmentId,
          );
          updateTask(target.id, { attachments: nextAttachments });
        }
      } else if (action.type === 'detail-closed') {
        setExpandedTaskId(null);
      } else if (action.type === 'pull-refresh') {
        void refreshAuthStatus();
        void hydrateFromApi({ force: true });
      } else if (action.type === 'open-task-detail' && action.payload) {
        setSelectedTaskId(action.payload);
        setExpandedTaskId(action.payload);
      } else if (action.type === 'task-toggle' && action.payload) {
        toggleComplete(action.payload);
      } else if (action.type === 'task-toggle-select' && action.payload) {
        ctx.handleToggleMultiSelect(action.payload, false);
      } else if (action.type === 'task-start-multiselect' && action.payload) {
        setSelectionMode(true);
        setExpandedTaskId(null);
        setMultiSelectedIds(new Set([action.payload]));
      } else if (action.type === 'task-jump-queue' && action.payload) {
        jumpToFront(action.payload);
      } else if (action.type === 'task-release-queue' && action.payload) {
        releaseFromQueue(action.payload);
      } else if (action.type === 'task-set-status' && action.payload?.id && action.payload.status) {
        setTaskStatus(action.payload.id, action.payload.status);
      } else if (action.type === 'task-copy' && action.payload?.id && action.payload.format) {
        const ids = [action.payload.id];
        if (action.payload.format === 'rich-plain') {
          void copyMultipleTasksPlainTextAction(ids);
        } else if (action.payload.format === 'markdown') {
          void copyMultipleTasksMarkdownAction(ids);
        } else {
          void copyMultipleTaskTitlesAction(ids, action.payload.format);
        }
      } else if (action.type === 'clear-completed') {
        clearCompleted();
      } else if (
        action.type === 'native-auth-success' &&
        action.payload?.baseUrl &&
        action.payload.token
      ) {
        const normalizedUrl = setConfiguredBackendUrl(action.payload.baseUrl);
        setStoredAuthToken(action.payload.token, normalizedUrl);
        void useAuthStore
          .getState()
          .refreshStatus(normalizedUrl)
          .then(() => hydrateFromApi({ force: true }));
      } else if (action.type === 'native-auth-logout') {
        void useAuthStore
          .getState()
          .logout()
          .then(() => {
            useTaskStore.setState({
              syncMode: 'local',
              dirtySinceApiSync: false,
              lastSyncedAt: null,
              lastSyncedTasks: null,
              historySource: 'local',
            });
          });
      } else if (action.type === 'native-import-markdown' && action.payload?.content) {
        importTasksMarkdown(
          action.payload.content,
          action.payload.mode === 'replace' ? 'replace' : 'append',
        );
      } else if (action.type === 'native-share-closed') {
        useShareModalStore.getState().closeShare();
      }
    });
  }, [
    addTask,
    clearCompleted,
    deleteTask,
    hydrateFromApi,
    importTasksMarkdown,
    iosNative,
    jumpToFront,
    openAuthModal,
    refreshAuthStatus,
    releaseFromQueue,
    setFilter,
    setLocale,
    setSearchQuery,
    setSelectedProject,
    setTaskStatus,
    setTheme,
    setViewMode,
    toggleComplete,
    toggleLightDark,
    updateTask,
  ]);

  useTaskKeyboardNav({
    orderedTasks: orderedVisibleTasks,
    selectedTaskId: selectionMode ? null : selectedTaskId,
    expandedTaskId,
    shortcutsOpen,
    canUndo: Boolean(undoSnapshot),
    multiSelectMode: selectionMode,
    multiSelectedCount: multiSelectedIds.size,
    onExitMultiSelect: handleExitMultiSelect,
    onSelectAllVisible: handleSelectAllVisible,
    onCopyMultiSelected: () => void copyMultipleTasksPlainTextAction([...multiSelectedIds]),
    onDeleteMultiSelected: handleBulkDelete,
    onSelectTask: setSelectedTaskId,
    onToggleExpand: handleToggleExpand,
    onCollapseExpanded: () => setExpandedTaskId(null),
    onRequestRename: handleRequestRename,
    onToggleComplete: toggleComplete,
    onSetStatus: setTaskStatus,
    onJumpToFront: jumpToFront,
    onReleaseFromQueue: releaseFromQueue,
    onDeleteTask: deleteTask,
    onSetFilter: setFilter,
    onFocusComposer: () => composerInputRef.current?.focus(),
    onFocusSearch: () => searchInputRef.current?.focus(),
    onUndo: undoLastAction,
    onToggleShortcuts: () => setShortcutsOpen((prev) => !prev),
    onCloseShortcuts: () => setShortcutsOpen(false),
  });

  return (
    <div ref={workspaceRef} className="min-h-dvh overflow-x-clip bg-canvas text-ink-primary">
      {marqueeRect && (
        <div
          aria-hidden="true"
          style={{
            left: marqueeRect.left,
            top: marqueeRect.top,
            width: marqueeRect.width,
            height: marqueeRect.height,
          }}
          className="pointer-events-none fixed z-40 rounded-[6px] border border-accent bg-accent/10"
        />
      )}
      <main
        className={`mx-auto flex w-full flex-col gap-5 px-4 transition-[max-width] duration-200 sm:gap-6 sm:px-7 sm:pb-24 sm:pt-12 ${
          isIosNativeApp()
            ? 'pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-3'
            : 'pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]'
        } ${viewMode === 'board' ? 'max-w-[1260px]' : 'max-w-[820px]'}`}
      >
        <ScheduleHeader
          tasks={tasks}
          now={now}
          lastSavedAt={lastSavedAt}
          syncMode={syncMode}
          storagePath={storagePath}
          storageSource={storageSource}
          onSetApiStoragePath={setApiStorageLocation}
          onLinkSaveFile={linkLocalSaveFile}
          onLinkOpenFile={linkLocalOpenFile}
          onUnlinkFile={unlinkLocalFile}
          onImportJson={importTasksJson}
          onImportMarkdown={importTasksMarkdown}
          onResetStarter={resetToStarterTasks}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onOpenAuth={openAuthModal}
          onOpenSync={() => setSyncModalOpen(true)}
          syncSummary={{
            isSyncing,
            pendingCount: pendingSyncCount,
            autoSync,
            liveConnected,
          }}
          authSummary={{
            showHeaderButton: authRequired || Boolean(authBackendUrl),
            authenticated,
            authRequired,
            username: authUser?.username ?? null,
          }}
          onNotify={showNotice}
          onModalVisibilityChange={setHeaderModalOpen}
        />

        {!iosNative && (
          <>
            <ProjectBar
              tasks={topLevelTasks}
              onRenameProject={renameProjectInTasks}
              onClearProject={clearProjectFromTasks}
            />

            <TaskComposer
              now={now}
              defaultProject={
                selectedProject && selectedProject !== UNASSIGNED_PROJECT_FILTER
                  ? selectedProject
                  : undefined
              }
              showWorkItemPicker={viewMode === 'grouped'}
              inputRef={composerInputRef}
              onAddTask={addTask}
            />

            <FilterBar
              filter={filter}
              counts={filterCounts}
              viewMode={viewMode}
              selectionMode={selectionMode}
              searchQuery={searchQuery}
              scopedTasks={projectScopedTasks}
              scopeLabel={
                selectedProject && selectedProject !== UNASSIGNED_PROJECT_FILTER
                  ? selectedProject
                  : undefined
              }
              searchInputRef={searchInputRef}
              onFilterChange={handleFilterChange}
              onViewModeChange={handleViewModeChange}
              onToggleSelectionMode={handleToggleSelectionMode}
              onSearchChange={setSearchQuery}
            />
          </>
        )}

        {viewMode === 'board' ? (
          <TaskBoardView
            tasks={projectScopedTasks}
            now={now}
            searchQuery={searchQuery}
            selectedProject={selectedProject}
            expandedTaskId={iosNative ? null : expandedTaskId}
            multiSelectMode={selectionMode}
            multiSelectedIds={multiSelectedIds}
            onToggleExpand={handleToggleExpand}
            onToggleMultiSelect={handleToggleMultiSelect}
            onSetStatus={setTaskStatus}
            onUpdateTask={updateTask}
            onAddTask={addTask}
          />
        ) : viewMode === 'grouped' ? (
          <WorkItemGroupList
            tasks={projectScopedTasks}
            now={now}
            filter={filter}
            searchQuery={searchQuery}
            selectedProject={selectedProject}
            highlightedTaskId={highlightedTaskId}
            highlightSeq={highlightSeq}
            selectedTaskId={selectedTaskId}
            expandedTaskId={iosNative ? null : expandedTaskId}
            renameRequest={renameRequest}
            multiSelectMode={selectionMode}
            multiSelectedIds={multiSelectedIds}
            onToggleMultiSelect={handleToggleMultiSelect}
            onSelectTask={setSelectedTaskId}
            onToggleExpand={handleToggleExpand}
            onToggleComplete={handleToggleComplete}
            onSetStatus={setTaskStatus}
            onUpdateTask={updateTask}
            onDeleteTask={deleteTask}
            onJumpToFront={handleJumpToFront}
            onReleaseFromQueue={releaseFromQueue}
            onMoveInQueue={moveInQueue}
            onAddTask={addTask}
            onRenameWorkItem={renameWorkItemInTasks}
            onClearWorkItem={clearWorkItemFromTasks}
          />
        ) : (
          <TaskList
            tasks={projectScopedTasks}
            now={now}
            filter={filter}
            searchQuery={searchQuery}
            highlightedTaskId={highlightedTaskId}
            highlightSeq={highlightSeq}
            selectedTaskId={selectedTaskId}
            expandedTaskId={iosNative ? null : expandedTaskId}
            renameRequest={renameRequest}
            completedExpanded={completedExpanded}
            multiSelectMode={selectionMode}
            multiSelectedIds={multiSelectedIds}
            onToggleMultiSelect={handleToggleMultiSelect}
            onToggleCompletedExpanded={() => setCompletedExpanded((prev) => !prev)}
            onSelectTask={setSelectedTaskId}
            onToggleExpand={handleToggleExpand}
            onToggleComplete={handleToggleComplete}
            onSetStatus={setTaskStatus}
            onUpdateTask={updateTask}
            onDeleteTask={deleteTask}
            onJumpToFront={handleJumpToFront}
            onReleaseFromQueue={releaseFromQueue}
            onMoveInQueue={moveInQueue}
            onReorderByDrop={reorderByDrop}
            onClearCompleted={clearCompleted}
          />
        )}
      </main>

      {selectionMode && !iosNative && (
        <BulkActionBar
          selectedCount={multiSelectedIds.size}
          totalVisibleCount={orderedVisibleTasks.length}
          allTasks={tasks}
          activeProjectFilter={selectedProject}
          onSelectAll={handleSelectAllVisible}
          onClearSelection={() => setMultiSelectedIds(new Set())}
          onBulkMove={handleBulkMove}
          onBulkSetStatus={handleBulkSetStatus}
          onBulkCopy={handleBulkCopy}
          onBulkDuplicate={() => duplicateMultipleTasksAction([...multiSelectedIds])}
          onBulkShare={() => openShareModalForTasks([...multiSelectedIds])}
          onBulkDelete={handleBulkDelete}
          onExit={handleExitMultiSelect}
        />
      )}

      <ToastBar toast={toast} onUndo={undoLastAction} onDismiss={dismissToast} />
      <AppContextMenu />
      <ShareExportModal />
      {shortcutsOpen && <ShortcutHelpModal onClose={() => setShortcutsOpen(false)} />}
      {syncModalOpen && <SyncHistoryModal onClose={() => setSyncModalOpen(false)} />}
      {authModalOpen && (
        <AuthModal
          onSynced={() => hydrateFromApi({ force: true })}
          onSignedOut={() =>
            useTaskStore.setState({
              syncMode: 'local',
              dirtySinceApiSync: false,
              lastSyncedAt: null,
              lastSyncedTasks: null,
              historySource: 'local',
            })
          }
          onNotify={showNotice}
          onClose={closeAuthModal}
        />
      )}
    </div>
  );
}
