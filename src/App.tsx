import { useEffect, useMemo, useRef, useState } from 'react';
import { FilterBar, type FilterCounts } from '@/components/FilterBar';
import { ScheduleHeader } from '@/components/ScheduleHeader';
import { TaskComposer } from '@/components/TaskComposer';
import { TaskList } from '@/components/TaskList';
import { ToastBar } from '@/components/ToastBar';
import { isTaskCompleted } from '@/domain/task';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useTaskStore } from '@/store/useTaskStore';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName;
  return (
    tagName === 'INPUT' ||
    tagName === 'TEXTAREA' ||
    tagName === 'SELECT' ||
    target.isContentEditable
  );
}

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

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
        if (!isEditableElement(event.target) && undoSnapshot) {
          event.preventDefault();
          undoLastAction();
        }
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey || isEditableElement(event.target)) {
        return;
      }

      if (event.key.toLowerCase() === 'n') {
        event.preventDefault();
        composerInputRef.current?.focus();
      } else if (event.key === '/') {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undoLastAction, undoSnapshot]);

  return (
    <div className="min-h-dvh bg-canvas text-ink-primary">
      <main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-3.5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))] sm:gap-5 sm:px-6 sm:pb-20 sm:pt-10">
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
    </div>
  );
}
