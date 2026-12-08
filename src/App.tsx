import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FilterBar, type FilterCounts } from '@/components/FilterBar';
import { ScheduleHeader } from '@/components/ScheduleHeader';
import { ShortcutHelpModal } from '@/components/ShortcutHelpModal';
import { TaskComposer } from '@/components/TaskComposer';
import { TaskList } from '@/components/TaskList';
import { ToastBar } from '@/components/ToastBar';
import { partitionScheduleTasks } from '@/domain/scheduleSort';
import { isTaskCompleted, isTaskQueued, type ScheduleTask } from '@/domain/task';
import { useTaskKeyboardNav } from '@/hooks/useTaskKeyboardNav';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useTaskStore } from '@/store/useTaskStore';

export function App() {
  const tasks = useTaskStore((state) => state.tasks);
  const filter = useTaskStore((state) => state.filter);
  const searchQuery = useTaskStore((state) => state.searchQuery);
  const lastSavedAt = useTaskStore((state) => state.lastSavedAt);
  const syncMode = useTaskStore((state) => state.syncMode);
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
  const resetToStarterTasks = useTaskStore((state) => state.resetToStarterTasks);
  const undoLastAction = useTaskStore((state) => state.undoLastAction);
  const dismissToast = useTaskStore((state) => state.dismissToast);
  const showNotice = useTaskStore((state) => state.showNotice);
  const syncSystemPreference = useAppearanceStore((state) => state.syncSystemPreference);

  const composerInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [now, setNow] = useState(() => new Date());
  const [completedExpanded, setCompletedExpanded] = useState(true);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [renameRequest, setRenameRequest] = useState<{ taskId: string; seq: number } | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useEffect(() => {
    void hydrateFromApi();
    const handleFocus = () => {
      setNow(new Date());
      void hydrateFromApi();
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
  }, [hydrateFromApi, syncSystemPreference]);

  const filterCounts = useMemo<FilterCounts>(() => {
    let done = 0;
    let inProgress = 0;
    let todo = 0;
    for (const task of tasks) {
      if (isTaskCompleted(task)) {
        done += 1;
      } else if (task.status === 'in_progress') {
        inProgress += 1;
      } else {
        todo += 1;
      }
    }
    return {
      all: tasks.length,
      active: tasks.length - done,
      in_progress: inProgress,
      todo,
      done,
    };
  }, [tasks]);

  const orderedVisibleTasks = useMemo<ScheduleTask[]>(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const filtered = tasks.filter((task) => {
      if (normalizedQuery && !task.title.toLowerCase().includes(normalizedQuery)) {
        return false;
      }
      if (filter === 'active') {
        return task.status !== 'done';
      }
      if (filter === 'in_progress') {
        return task.status === 'in_progress';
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
  }, [tasks, filter, searchQuery, completedExpanded]);

  useEffect(() => {
    if (selectedTaskId && !orderedVisibleTasks.some((item) => item.id === selectedTaskId)) {
      setSelectedTaskId(null);
    }
    if (expandedTaskId && !tasks.some((item) => item.id === expandedTaskId)) {
      setExpandedTaskId(null);
    }
  }, [orderedVisibleTasks, selectedTaskId, expandedTaskId, tasks]);

  const handleToggleExpand = useCallback((taskId: string) => {
    setSelectedTaskId(taskId);
    setExpandedTaskId((prev) => (prev === taskId ? null : taskId));
  }, []);

  const handleRequestRename = useCallback((taskId: string) => {
    setSelectedTaskId(taskId);
    setRenameRequest((prev) => ({ taskId, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const handleFocusQueued = useCallback(() => {
    setFilter('active');
    const firstQueued = tasks.find((item) => !isTaskCompleted(item) && isTaskQueued(item));
    if (firstQueued) {
      setSelectedTaskId(firstQueued.id);
    }
  }, [setFilter, tasks]);

  useTaskKeyboardNav({
    orderedTasks: orderedVisibleTasks,
    selectedTaskId,
    expandedTaskId,
    shortcutsOpen,
    canUndo: Boolean(undoSnapshot),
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
    <div className="min-h-dvh bg-canvas text-ink-primary">
      <main className="mx-auto flex w-full max-w-[820px] flex-col gap-5 px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] sm:gap-6 sm:px-7 sm:pb-24 sm:pt-12">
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
          onSelectFilter={setFilter}
          onFocusQueued={handleFocusQueued}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onNotify={showNotice}
        />

        <TaskComposer now={now} inputRef={composerInputRef} onAddTask={addTask} />

        <FilterBar
          filter={filter}
          counts={filterCounts}
          searchQuery={searchQuery}
          searchInputRef={searchInputRef}
          onFilterChange={setFilter}
          onSearchChange={setSearchQuery}
          onClearCompleted={clearCompleted}
        />

        <TaskList
          tasks={tasks}
          now={now}
          filter={filter}
          searchQuery={searchQuery}
          highlightedTaskId={highlightedTaskId}
          highlightSeq={highlightSeq}
          selectedTaskId={selectedTaskId}
          expandedTaskId={expandedTaskId}
          renameRequest={renameRequest}
          completedExpanded={completedExpanded}
          onToggleCompletedExpanded={() => setCompletedExpanded((prev) => !prev)}
          onSelectTask={setSelectedTaskId}
          onToggleExpand={handleToggleExpand}
          onToggleComplete={toggleComplete}
          onSetStatus={setTaskStatus}
          onUpdateTask={updateTask}
          onDeleteTask={deleteTask}
          onJumpToFront={jumpToFront}
          onReleaseFromQueue={releaseFromQueue}
          onMoveInQueue={moveInQueue}
          onReorderByDrop={reorderByDrop}
        />
      </main>

      <ToastBar toast={toast} onUndo={undoLastAction} onDismiss={dismissToast} />
      {shortcutsOpen && <ShortcutHelpModal onClose={() => setShortcutsOpen(false)} />}
    </div>
  );
}
