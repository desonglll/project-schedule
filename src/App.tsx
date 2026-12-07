import { FilterBar } from '@/components/FilterBar';
import { ScheduleHeader } from '@/components/ScheduleHeader';
import { TaskComposer } from '@/components/TaskComposer';
import { TaskList } from '@/components/TaskList';
import { isTaskCompleted } from '@/domain/task';
import { useTaskStore } from '@/store/useTaskStore';

export function App() {
  const tasks = useTaskStore((state) => state.tasks);
  const filter = useTaskStore((state) => state.filter);
  const searchQuery = useTaskStore((state) => state.searchQuery);
  const lastSavedAt = useTaskStore((state) => state.lastSavedAt);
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
  const resetToStarterTasks = useTaskStore((state) => state.resetToStarterTasks);

  const completedCount = tasks.filter(isTaskCompleted).length;

  return (
    <div className="min-h-screen bg-canvas text-ink-primary">
      <main className="mx-auto flex w-full max-w-[880px] flex-col gap-5 px-4 py-8 sm:px-6 sm:py-10">
        <ScheduleHeader
          tasks={tasks}
          lastSavedAt={lastSavedAt}
          onImportJson={importTasksJson}
          onResetStarter={resetToStarterTasks}
        />

        <TaskComposer onAddTask={addTask} />

        <FilterBar
          filter={filter}
          searchQuery={searchQuery}
          completedCount={completedCount}
          onFilterChange={setFilter}
          onSearchChange={setSearchQuery}
          onClearCompleted={clearCompleted}
        />

        <TaskList
          tasks={tasks}
          filter={filter}
          searchQuery={searchQuery}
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
    </div>
  );
}
