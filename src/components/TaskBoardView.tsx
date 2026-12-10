import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { Plus } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatLocalIsoDate } from '@/domain/deadline';
import {
  normalizeProjectName,
  normalizeWorkItemName,
  UNASSIGNED_PROJECT_FILTER,
} from '@/domain/project';
import { sortTasksForSchedule } from '@/domain/scheduleSort';
import {
  type ActiveTaskStatus,
  buildChildrenByParentMap,
  type CreateTaskInput,
  matchesTaskSearch,
  type ScheduleTask,
  TASK_STATUSES,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { useTaskStore } from '@/store/useTaskStore';
import { BoardProgressPanel, UNGROUPED_BOARD_GROUP_KEY } from './BoardProgressPanel';
import { TaskBoardCard } from './TaskBoardCard';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import { StatusIcon } from './TaskStatusBadge';

interface TaskBoardViewProps {
  tasks: ScheduleTask[];
  childrenByParentId?: ReadonlyMap<string, ScheduleTask[]>;
  now: Date;
  searchQuery: string;
  selectedProject: string | null;
  selectedTaskId?: string | null;
  expandedTaskId: string | null;
  multiSelectMode: boolean;
  multiSelectedIds: ReadonlySet<string>;
  onToggleExpand: (taskId: string) => void;
  onToggleMultiSelect: (taskId: string, shiftKey: boolean) => void;
  onSetStatus: (taskId: string, status: TaskStatus) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onAddTask: (input: CreateTaskInput) => void;
}

const COLUMN_PREFIX = 'board-col:';

interface BoardColumnProps {
  status: TaskStatus;
  tasks: ScheduleTask[];
  childrenByParentId: ReadonlyMap<string, ScheduleTask[]>;
  now: Date;
  selectedTaskId?: string | null;
  expandedTaskId: string | null;
  multiSelectMode: boolean;
  multiSelectedIds: ReadonlySet<string>;
  isAdding: boolean;
  addDraft: string;
  onStartAdd: () => void;
  onCancelAdd: () => void;
  onAddDraftChange: (value: string) => void;
  onAddSubmit: (event: FormEvent) => void;
  onToggleExpand: (taskId: string) => void;
  onToggleMultiSelect: (taskId: string, shiftKey: boolean) => void;
  onSetStatus: (taskId: string, status: TaskStatus) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
}

function BoardColumn({
  status,
  tasks,
  childrenByParentId,
  now,
  selectedTaskId,
  expandedTaskId,
  multiSelectMode,
  multiSelectedIds,
  isAdding,
  addDraft,
  onStartAdd,
  onCancelAdd,
  onAddDraftChange,
  onAddSubmit,
  onToggleExpand,
  onToggleMultiSelect,
  onSetStatus,
  onUpdateTask,
}: BoardColumnProps) {
  const { t } = useI18n();
  const { isOver, setNodeRef } = useDroppable({ id: `${COLUMN_PREFIX}${status}` });
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isAdding) {
      inputRef.current?.focus();
    }
  }, [isAdding]);

  const canQuickAdd = status !== 'done';

  return (
    <section
      ref={setNodeRef}
      aria-label={t.status[status]}
      className={`flex min-h-[260px] w-[min(84vw,300px)] shrink-0 snap-start flex-col rounded-[var(--radius-card)] border p-2.5 transition-colors lg:w-auto lg:min-w-0 lg:flex-1 ${
        isOver
          ? 'border-line-strong bg-surface-hover/70 ring-1 ring-inset ring-ink-primary/15'
          : 'border-line bg-surface-subtle/55'
      }`}
    >
      <header className="mb-2.5 flex items-center justify-between gap-2 px-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <StatusIcon status={status} />
          <h2 className="truncate text-[var(--text-caption)] font-semibold text-ink-primary">
            {t.status[status]}
          </h2>
          <span className="rounded-full bg-surface px-1.5 py-px text-[11px] font-medium tabular-nums text-ink-muted shadow-[var(--shadow-card)]">
            {tasks.length}
          </span>
        </div>

        {canQuickAdd && !multiSelectMode && (
          <button
            type="button"
            onClick={onStartAdd}
            title={t.board.addInColumn}
            aria-label={t.board.addInColumn}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface hover:text-ink-primary"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </header>

      <div className="flex flex-1 flex-col gap-2">
        {tasks.map((task) => (
          <TaskBoardCard
            key={task.id}
            task={task}
            childTasks={childrenByParentId.get(task.id)}
            now={now}
            isSelected={selectedTaskId === task.id}
            isExpanded={expandedTaskId === task.id}
            multiSelectMode={multiSelectMode}
            isMultiSelected={multiSelectedIds.has(task.id)}
            multiSelectedIds={multiSelectedIds}
            onToggleExpand={() => onToggleExpand(task.id)}
            onToggleMultiSelect={onToggleMultiSelect}
            onSetStatus={onSetStatus}
            onUpdateTask={onUpdateTask}
          />
        ))}

        {tasks.length === 0 && !isAdding && (
          <div className="flex flex-1 items-center justify-center rounded-[var(--radius-control)] border border-dashed border-line/80 px-3 py-8 text-center text-[var(--text-micro)] text-ink-muted/80">
            {t.board.columnEmpty}
          </div>
        )}

        {isAdding && canQuickAdd && (
          <form
            onSubmit={onAddSubmit}
            className="space-y-2 rounded-[var(--radius-control)] border border-line-strong bg-surface p-2 shadow-[var(--shadow-card)]"
          >
            <input
              ref={inputRef}
              type="text"
              value={addDraft}
              onChange={(event) => onAddDraftChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  onCancelAdd();
                }
              }}
              placeholder={t.board.addPlaceholder}
              className="h-7 w-full bg-transparent text-[var(--text-caption)] text-ink-primary placeholder:text-ink-muted/75 focus:outline-none"
            />
            <div className="flex items-center justify-end gap-1">
              <button
                type="button"
                onClick={onCancelAdd}
                className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-[6px] px-2 text-[11px] text-ink-muted hover:bg-surface-hover hover:text-ink-primary"
              >
                {t.confirm.cancel}
              </button>
              <button
                type="submit"
                disabled={!addDraft.trim()}
                className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-[6px] bg-accent px-2.5 text-[11px] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-35"
              >
                {t.composer.add}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

export function TaskBoardView({
  tasks,
  childrenByParentId: propChildrenByParentId,
  now,
  searchQuery,
  selectedProject,
  selectedTaskId,
  expandedTaskId,
  multiSelectMode,
  multiSelectedIds,
  onToggleExpand,
  onToggleMultiSelect,
  onSetStatus,
  onUpdateTask,
  onAddTask,
}: TaskBoardViewProps) {
  const { t } = useI18n();
  const fallbackAllTasks = useTaskStore((state) =>
    propChildrenByParentId ? undefined : state.tasks,
  );
  const childrenByParentId = useMemo(
    () => propChildrenByParentId ?? buildChildrenByParentMap(fallbackAllTasks ?? []),
    [propChildrenByParentId, fallbackAllTasks],
  );
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [addingStatus, setAddingStatus] = useState<ActiveTaskStatus | null>(null);
  const [addDraft, setAddDraft] = useState('');
  const [groupSelection, setGroupSelection] = useState<{
    project: string | null;
    key: string | null;
  }>({ project: selectedProject, key: null });

  const activeGroupKey = groupSelection.project === selectedProject ? groupSelection.key : null;

  const setActiveGroupKey = (key: string | null) => {
    setGroupSelection({ project: selectedProject, key });
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const effectiveProject =
    selectedProject && selectedProject !== UNASSIGNED_PROJECT_FILTER ? selectedProject : undefined;

  const hasMilestonesInScope = useMemo(
    () => tasks.some((item) => Boolean(normalizeWorkItemName(item.workItem))),
    [tasks],
  );
  const groupByMilestone = hasMilestonesInScope || selectedProject !== null;

  const searchFilteredTasks = useMemo(() => {
    if (!normalizedQuery) return tasks;
    return tasks.filter((task) =>
      matchesTaskSearch(task, childrenByParentId.get(task.id), normalizedQuery),
    );
  }, [childrenByParentId, normalizedQuery, tasks]);

  const groupedByStatus = useMemo(() => {
    const map: Record<TaskStatus, ScheduleTask[]> = {
      todo: [],
      in_progress: [],
      blocked: [],
      in_review: [],
      done: [],
    };
    const filtered = activeGroupKey
      ? searchFilteredTasks.filter((task) => {
          const val = groupByMilestone
            ? normalizeWorkItemName(task.workItem)
            : normalizeProjectName(task.project);
          const key = val ? val.toLowerCase() : UNGROUPED_BOARD_GROUP_KEY;
          return key === activeGroupKey;
        })
      : searchFilteredTasks;
    for (const task of sortTasksForSchedule(filtered)) {
      map[task.status].push(task);
    }
    return map;
  }, [activeGroupKey, groupByMilestone, searchFilteredTasks]);

  const expandedTask = useMemo(
    () => (expandedTaskId ? (tasks.find((item) => item.id === expandedTaskId) ?? null) : null),
    [expandedTaskId, tasks],
  );

  const draggingTask = useMemo(
    () => (draggingId ? (tasks.find((item) => item.id === draggingId) ?? null) : null),
    [draggingId, tasks],
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setDraggingId(String(event.active.id));
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      setDraggingId(null);
      const { active, over } = event;
      if (!over) return;
      const overId = String(over.id);
      if (!overId.startsWith(COLUMN_PREFIX)) return;
      const targetStatus = overId.slice(COLUMN_PREFIX.length) as TaskStatus;
      const task = tasks.find((item) => item.id === String(active.id));
      if (task && task.status !== targetStatus) {
        onSetStatus(task.id, targetStatus);
      }
    },
    [onSetStatus, tasks],
  );

  const activeGroupMetadata = useMemo(() => {
    if (!activeGroupKey || activeGroupKey === UNGROUPED_BOARD_GROUP_KEY) {
      return { project: effectiveProject, workItem: undefined as string | undefined };
    }
    if (groupByMilestone) {
      const matched = searchFilteredTasks.find(
        (task) => normalizeWorkItemName(task.workItem)?.toLowerCase() === activeGroupKey,
      );
      const matchedWorkItem = matched ? normalizeWorkItemName(matched.workItem) : undefined;
      const inferredProject =
        effectiveProject ?? (matched ? normalizeProjectName(matched.project) : undefined);
      return { project: inferredProject, workItem: matchedWorkItem };
    }
    const matched = searchFilteredTasks.find(
      (task) => normalizeProjectName(task.project)?.toLowerCase() === activeGroupKey,
    );
    return {
      project: matched ? normalizeProjectName(matched.project) : effectiveProject,
      workItem: undefined as string | undefined,
    };
  }, [activeGroupKey, effectiveProject, groupByMilestone, searchFilteredTasks]);

  const handleAddSubmit = (event: FormEvent, status: ActiveTaskStatus) => {
    event.preventDefault();
    const trimmed = addDraft.trim();
    if (!trimmed) return;
    onAddTask({
      title: trimmed,
      deadline: formatLocalIsoDate(now),
      status,
      project: activeGroupMetadata.project,
      workItem: activeGroupMetadata.workItem,
    });
    setAddDraft('');
    setAddingStatus(null);
  };

  return (
    <div className="space-y-4">
      <div data-no-marquee="true">
        <BoardProgressPanel
          tasks={searchFilteredTasks}
          selectedProject={selectedProject}
          activeGroupKey={activeGroupKey}
          onSelectGroupKey={setActiveGroupKey}
        />
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setDraggingId(null)}
      >
        <section
          aria-label={t.board.ariaLabel}
          className={`-mx-4 flex items-stretch gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0 lg:grid lg:grid-cols-5 lg:overflow-x-visible ${
            draggingId ? '' : 'snap-x snap-mandatory'
          }`}
        >
          {TASK_STATUSES.map((status) => (
            <BoardColumn
              key={status}
              status={status}
              tasks={groupedByStatus[status]}
              childrenByParentId={childrenByParentId}
              now={now}
              selectedTaskId={selectedTaskId}
              expandedTaskId={expandedTaskId}
              multiSelectMode={multiSelectMode}
              multiSelectedIds={multiSelectedIds}
              isAdding={addingStatus === status}
              addDraft={addDraft}
              onStartAdd={() => {
                if (status === 'done') return;
                setAddingStatus(status);
                setAddDraft('');
              }}
              onCancelAdd={() => {
                setAddingStatus(null);
                setAddDraft('');
              }}
              onAddDraftChange={setAddDraft}
              onAddSubmit={(event) => {
                if (status !== 'done') handleAddSubmit(event, status);
              }}
              onToggleExpand={onToggleExpand}
              onToggleMultiSelect={onToggleMultiSelect}
              onSetStatus={onSetStatus}
              onUpdateTask={onUpdateTask}
            />
          ))}
        </section>

        <DragOverlay>
          {draggingTask ? (
            <div className="w-[min(80vw,280px)] lg:w-[244px]">
              <TaskBoardCard
                task={draggingTask}
                childTasks={childrenByParentId.get(draggingTask.id)}
                now={now}
                isExpanded={false}
                multiSelectMode={false}
                isMultiSelected={false}
                onToggleExpand={() => {}}
                onToggleMultiSelect={() => {}}
                onSetStatus={onSetStatus}
                onUpdateTask={onUpdateTask}
                isDragPreview
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {expandedTask && !multiSelectMode && (
        <TaskDetailDrawer
          key={expandedTask.id}
          task={expandedTask}
          now={now}
          onClose={() => onToggleExpand(expandedTask.id)}
          onSetStatus={onSetStatus}
          onUpdateTask={onUpdateTask}
        />
      )}
    </div>
  );
}
