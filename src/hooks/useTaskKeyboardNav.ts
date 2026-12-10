import { useEffect } from 'react';
import {
  isTaskCompleted,
  isTaskQueued,
  type ScheduleTask,
  type TaskFilter,
  type TaskStatus,
} from '@/domain/task';

export const FILTER_SHORTCUT_MAP: Record<string, TaskFilter> = {
  '1': 'all',
  '2': 'active',
  '3': 'in_progress',
  '4': 'todo',
  '5': 'done',
};

export function isEditableElement(target: EventTarget | null): boolean {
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

export function stepSelectionId(
  orderedIds: readonly string[],
  currentId: string | null,
  delta: -1 | 1,
): string | null {
  if (orderedIds.length === 0) {
    return null;
  }
  if (!currentId) {
    return delta > 0 ? (orderedIds[0] ?? null) : (orderedIds[orderedIds.length - 1] ?? null);
  }
  const idx = orderedIds.indexOf(currentId);
  if (idx === -1) {
    return orderedIds[0] ?? null;
  }
  const nextIdx = Math.max(0, Math.min(orderedIds.length - 1, idx + delta));
  return orderedIds[nextIdx] ?? null;
}

export function pickNextSelectionAfterDelete(
  orderedIds: readonly string[],
  deletedId: string,
): string | null {
  const idx = orderedIds.indexOf(deletedId);
  if (idx === -1) {
    return null;
  }
  if (idx + 1 < orderedIds.length) {
    return orderedIds[idx + 1] ?? null;
  }
  if (idx - 1 >= 0) {
    return orderedIds[idx - 1] ?? null;
  }
  return null;
}

interface UseTaskKeyboardNavOptions {
  orderedTasks: readonly ScheduleTask[];
  selectedTaskId: string | null;
  expandedTaskId: string | null;
  shortcutsOpen: boolean;
  canUndo: boolean;
  multiSelectMode?: boolean;
  multiSelectedCount?: number;
  onExitMultiSelect?: () => void;
  onSelectAllVisible?: () => void;
  onCopyMultiSelected?: () => void;
  onDeleteMultiSelected?: () => void;
  onSelectTask: (taskId: string | null) => void;
  onToggleExpand: (taskId: string) => void;
  onCollapseExpanded: () => void;
  onRequestRename: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onSetStatus: (taskId: string, status: TaskStatus) => void;
  onJumpToFront: (taskId: string) => void;
  onReleaseFromQueue: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onSetFilter: (filter: TaskFilter) => void;
  onFocusComposer: () => void;
  onFocusSearch: () => void;
  onUndo: () => void;
  onToggleShortcuts: () => void;
  onCloseShortcuts: () => void;
}

function hasBlockingModal(): boolean {
  return Boolean(document.querySelector('[aria-modal="true"]'));
}

export function useTaskKeyboardNav({
  orderedTasks,
  selectedTaskId,
  expandedTaskId,
  shortcutsOpen,
  canUndo,
  multiSelectMode = false,
  multiSelectedCount = 0,
  onExitMultiSelect,
  onSelectAllVisible,
  onCopyMultiSelected,
  onDeleteMultiSelected,
  onSelectTask,
  onToggleExpand,
  onCollapseExpanded,
  onRequestRename,
  onToggleComplete,
  onSetStatus,
  onJumpToFront,
  onReleaseFromQueue,
  onDeleteTask,
  onSetFilter,
  onFocusComposer,
  onFocusSearch,
  onUndo,
  onToggleShortcuts,
  onCloseShortcuts,
}: UseTaskKeyboardNavOptions): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const modalOpen = hasBlockingModal();

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
        if (!isEditableElement(event.target) && !modalOpen && canUndo) {
          event.preventDefault();
          onUndo();
        }
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a' && !event.shiftKey) {
        if (
          !isEditableElement(event.target) &&
          !shortcutsOpen &&
          !modalOpen &&
          onSelectAllVisible &&
          orderedTasks.length > 0
        ) {
          event.preventDefault();
          onSelectAllVisible();
        }
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c' && !event.shiftKey) {
        if (
          multiSelectMode &&
          multiSelectedCount > 0 &&
          !isEditableElement(event.target) &&
          !modalOpen &&
          !window.getSelection()?.toString() &&
          onCopyMultiSelected
        ) {
          event.preventDefault();
          onCopyMultiSelected();
        }
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey || isEditableElement(event.target)) {
        return;
      }

      if (event.key === '?' || (event.key === '/' && event.shiftKey)) {
        if (!shortcutsOpen && modalOpen) {
          return;
        }
        event.preventDefault();
        onToggleShortcuts();
        return;
      }

      if (event.key === 'Escape') {
        if (document.querySelector('[role="menu"]')) {
          return;
        }
        if (shortcutsOpen) {
          event.preventDefault();
          onCloseShortcuts();
          return;
        }
        if (modalOpen) {
          return;
        }
        if (multiSelectMode && onExitMultiSelect) {
          event.preventDefault();
          onExitMultiSelect();
          return;
        }
        if (expandedTaskId) {
          event.preventDefault();
          onCollapseExpanded();
          return;
        }
        if (selectedTaskId) {
          event.preventDefault();
          onSelectTask(null);
        }
        return;
      }

      if (shortcutsOpen || modalOpen) {
        return;
      }

      if (
        multiSelectMode &&
        multiSelectedCount > 0 &&
        (event.key === 'Backspace' || event.key === 'Delete') &&
        onDeleteMultiSelected
      ) {
        event.preventDefault();
        onDeleteMultiSelected();
        return;
      }

      const lower = event.key.toLowerCase();

      if (lower === 'n') {
        event.preventDefault();
        onFocusComposer();
        return;
      }

      if (event.key === '/') {
        event.preventDefault();
        onFocusSearch();
        return;
      }

      const mappedFilter = FILTER_SHORTCUT_MAP[event.key];
      if (mappedFilter) {
        event.preventDefault();
        onSetFilter(mappedFilter);
        return;
      }

      const orderedIds = orderedTasks.map((task) => task.id);

      if (event.key === 'ArrowDown' || lower === 'j') {
        event.preventDefault();
        onSelectTask(stepSelectionId(orderedIds, selectedTaskId, 1));
        return;
      }

      if (event.key === 'ArrowUp' || lower === 'k') {
        event.preventDefault();
        onSelectTask(stepSelectionId(orderedIds, selectedTaskId, -1));
        return;
      }

      if (!selectedTaskId) {
        return;
      }

      const selectedTask = orderedTasks.find((task) => task.id === selectedTaskId);
      if (!selectedTask) {
        return;
      }

      if (event.key === 'Enter') {
        event.preventDefault();
        onToggleExpand(selectedTask.id);
        return;
      }

      if (event.key === ' ' || lower === 'x') {
        event.preventDefault();
        onToggleComplete(selectedTask.id);
        return;
      }

      if (lower === 's' && !isTaskCompleted(selectedTask)) {
        event.preventDefault();
        onSetStatus(
          selectedTask.id,
          selectedTask.status === 'in_progress' ? 'todo' : 'in_progress',
        );
        return;
      }

      if (lower === 'p' && !isTaskCompleted(selectedTask)) {
        event.preventDefault();
        if (isTaskQueued(selectedTask)) {
          onReleaseFromQueue(selectedTask.id);
        } else {
          onJumpToFront(selectedTask.id);
        }
        return;
      }

      if (lower === 'e' && !isTaskCompleted(selectedTask)) {
        event.preventDefault();
        onRequestRename(selectedTask.id);
        return;
      }

      if (event.key === 'Backspace' || event.key === 'Delete') {
        event.preventDefault();
        const nextId = pickNextSelectionAfterDelete(orderedIds, selectedTask.id);
        onDeleteTask(selectedTask.id);
        onSelectTask(nextId);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    canUndo,
    expandedTaskId,
    multiSelectMode,
    multiSelectedCount,
    onCloseShortcuts,
    onCollapseExpanded,
    onCopyMultiSelected,
    onDeleteMultiSelected,
    onDeleteTask,
    onExitMultiSelect,
    onFocusComposer,
    onFocusSearch,
    onJumpToFront,
    onReleaseFromQueue,
    onRequestRename,
    onSelectAllVisible,
    onSelectTask,
    onSetFilter,
    onSetStatus,
    onToggleComplete,
    onToggleExpand,
    onToggleShortcuts,
    onUndo,
    orderedTasks,
    selectedTaskId,
    shortcutsOpen,
  ]);
}
