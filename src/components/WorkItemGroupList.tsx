import { ChevronRight, Inbox, Layers, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatLocalIsoDate } from '@/domain/deadline';
import {
  compareNaturalNames,
  normalizeProjectName,
  normalizeWorkItemName,
  UNASSIGNED_PROJECT_FILTER,
} from '@/domain/project';
import { sortTasksForSchedule } from '@/domain/scheduleSort';
import { findMilestoneSkillConfig } from '@/domain/skill';
import {
  type CreateTaskInput,
  isTaskCompleted,
  matchesTaskSearch,
  type ScheduleTask,
  type TaskFilter,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { loadStoredUiViewState, saveStoredUiViewState } from '@/storage/uiViewState';
import { useMilestoneSkillStore } from '@/store/useMilestoneSkillStore';
import { useProjectStore } from '@/store/useProjectStore';
import { openShareModalForMilestone } from '@/utils/entityCopyActions';
import { openMilestoneContextMenu } from '@/utils/openEntityContextMenu';
import { MilestoneSkillsModal } from './MilestoneSkillsModal';
import { TaskRow } from './TaskRow';
import { WorkItemCard } from './WorkItemCard';

interface WorkItemGroupListProps {
  tasks: ScheduleTask[];
  childrenByParentId?: ReadonlyMap<string, ScheduleTask[]>;
  now: Date;
  filter: TaskFilter;
  searchQuery: string;
  selectedProject: string | null;
  highlightedTaskId: string | null;
  highlightSeq: number;
  selectedTaskId: string | null;
  expandedTaskId: string | null;
  renameRequest: { taskId: string; seq: number } | null;
  multiSelectMode?: boolean;
  multiSelectedIds?: ReadonlySet<string>;
  onToggleMultiSelect?: (taskId: string, shiftKey: boolean) => void;
  onResetFilters?: () => void;
  onSelectTask: (taskId: string | null) => void;
  onToggleExpand: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onSetStatus: (taskId: string, status: TaskStatus) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onDeleteTask: (taskId: string) => void;
  onJumpToFront: (taskId: string) => void;
  onReleaseFromQueue: (taskId: string) => void;
  onMoveInQueue: (taskId: string, delta: -1 | 1) => void;
  onAddTask: (input: CreateTaskInput) => void;
  onRenameWorkItem: (project: string | null, oldName: string, newName: string) => void;
  onClearWorkItem: (project: string | null, name: string) => void;
}

interface WorkItemGroup {
  name: string;
  total: number;
  done: number;
  visibleTasks: ScheduleTask[];
}

const POPOVER_WIDTH = 272;
const POPOVER_ESTIMATED_HEIGHT = 180;

function computePopoverPosition(anchor: HTMLElement | null): { top: number; left: number } {
  if (!anchor || typeof window === 'undefined') {
    return { top: 80, left: 16 };
  }
  const rect = anchor.getBoundingClientRect();
  const maxLeft = Math.max(12, window.innerWidth - POPOVER_WIDTH - 12);
  const left = Math.min(Math.max(12, rect.right - POPOVER_WIDTH), maxLeft);
  const spaceBelow = window.innerHeight - rect.bottom - 12;
  const top =
    spaceBelow >= POPOVER_ESTIMATED_HEIGHT
      ? rect.bottom + 8
      : Math.max(12, rect.top - POPOVER_ESTIMATED_HEIGHT - 8);
  return { top, left };
}

function matchesTaskFilter(
  task: ScheduleTask,
  children: readonly ScheduleTask[] | undefined,
  filter: TaskFilter,
  query: string,
): boolean {
  if (query && !matchesTaskSearch(task, children, query)) {
    return false;
  }
  if (filter === 'active') return task.status !== 'done';
  if (filter === 'in_progress') return task.status === 'in_progress';
  if (filter === 'blocked') return task.status === 'blocked';
  if (filter === 'in_review') return task.status === 'in_review';
  if (filter === 'todo') return task.status === 'todo';
  if (filter === 'done') return task.status === 'done';
  return true;
}

export function WorkItemGroupList({
  tasks,
  childrenByParentId,
  now,
  filter,
  searchQuery,
  selectedProject,
  highlightedTaskId,
  highlightSeq,
  selectedTaskId,
  expandedTaskId,
  renameRequest,
  multiSelectMode = false,
  multiSelectedIds,
  onToggleMultiSelect,
  onResetFilters,
  onSelectTask,
  onToggleExpand,
  onToggleComplete,
  onSetStatus,
  onUpdateTask,
  onDeleteTask,
  onJumpToFront,
  onReleaseFromQueue,
  onMoveInQueue,
  onAddTask,
  onRenameWorkItem,
  onClearWorkItem,
}: WorkItemGroupListProps) {
  const { t } = useI18n();
  const savedWorkItems = useProjectStore((s) => s.savedWorkItems);
  const createWorkItem = useProjectStore((s) => s.createWorkItem);
  const renameSavedWorkItem = useProjectStore((s) => s.renameSavedWorkItem);
  const removeSavedWorkItem = useProjectStore((s) => s.removeSavedWorkItem);
  const milestoneSkills = useMilestoneSkillStore((s) => s.items);
  const [skillsModalTarget, setSkillsModalTarget] = useState<{
    project?: string;
    workItem: string;
  } | null>(null);

  const [collapsedKeys, setCollapsedKeys] = useState<Record<string, boolean>>(
    () => loadStoredUiViewState().collapsedWorkItems,
  );
  const [quickAddTarget, setQuickAddTarget] = useState<string | null>(null);
  const [quickAddDraft, setQuickAddDraft] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [newItemDraft, setNewItemDraft] = useState('');
  const createInputRef = useRef<HTMLInputElement>(null);

  const [manageTarget, setManageTarget] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({
    top: 80,
    left: 16,
  });
  const manageAnchorRef = useRef<HTMLElement | null>(null);
  const popoverElRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  const effectiveProject =
    selectedProject && selectedProject !== UNASSIGNED_PROJECT_FILTER ? selectedProject : undefined;
  const normalizedQuery = searchQuery.trim().toLowerCase();

  useEffect(() => {
    if (createOpen) {
      createInputRef.current?.focus();
    }
  }, [createOpen]);

  useEffect(() => {
    if (manageTarget) {
      renameInputRef.current?.focus();
    }
  }, [manageTarget]);

  useEffect(() => {
    if (!manageTarget) return;
    const syncPos = () => setPopoverPos(computePopoverPosition(manageAnchorRef.current));
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverElRef.current?.contains(target) || manageAnchorRef.current?.contains(target)) {
        return;
      }
      setManageTarget(null);
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setManageTarget(null);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', syncPos);
    window.addEventListener('scroll', syncPos, true);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', syncPos);
      window.removeEventListener('scroll', syncPos, true);
    };
  }, [manageTarget]);

  const { groups, directTasks } = useMemo(() => {
    const map = new Map<string, WorkItemGroup>();
    const scopeProjLower = effectiveProject?.toLowerCase() ?? null;

    for (const saved of savedWorkItems) {
      const savedProjLower = normalizeProjectName(saved.project)?.toLowerCase() ?? null;
      if (selectedProject === UNASSIGNED_PROJECT_FILTER && savedProjLower !== null) continue;
      if (scopeProjLower && savedProjLower !== scopeProjLower) continue;
      const key = saved.name.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { name: saved.name, total: 0, done: 0, visibleTasks: [] });
      }
    }

    const directAll: ScheduleTask[] = [];
    for (const task of tasks) {
      const wiName = normalizeWorkItemName(task.workItem);
      const visible = matchesTaskFilter(
        task,
        childrenByParentId?.get(task.id),
        filter,
        normalizedQuery,
      );
      if (!wiName) {
        if (visible) directAll.push(task);
        continue;
      }
      const key = wiName.toLowerCase();
      const entry = map.get(key) ?? { name: wiName, total: 0, done: 0, visibleTasks: [] };
      entry.total += 1;
      if (isTaskCompleted(task)) {
        entry.done += 1;
      }
      if (visible) {
        entry.visibleTasks.push(task);
      }
      map.set(key, entry);
    }

    const sortedGroups: WorkItemGroup[] = [];
    for (const entry of map.values()) {
      if (normalizedQuery && entry.visibleTasks.length === 0) {
        continue;
      }
      entry.visibleTasks = sortTasksForSchedule(entry.visibleTasks);
      sortedGroups.push(entry);
    }

    sortedGroups.sort((a, b) => {
      const activeA = a.total - a.done;
      const activeB = b.total - b.done;
      if (activeA === 0 && activeB > 0) return 1;
      if (activeB === 0 && activeA > 0) return -1;
      return compareNaturalNames(a.name, b.name);
    });

    return {
      groups: sortedGroups,
      directTasks: sortTasksForSchedule(directAll),
    };
  }, [
    childrenByParentId,
    effectiveProject,
    filter,
    normalizedQuery,
    savedWorkItems,
    selectedProject,
    tasks,
  ]);

  const toggleCollapsed = useCallback((key: string) => {
    setCollapsedKeys((prev) => {
      const next = { ...prev };
      if (next[key]) {
        delete next[key];
      } else {
        next[key] = true;
      }
      saveStoredUiViewState({ collapsedWorkItems: next });
      return next;
    });
  }, []);

  const handleCreateWorkItem = (event: FormEvent) => {
    event.preventDefault();
    const created = createWorkItem(newItemDraft, effectiveProject);
    if (!created) return;
    setNewItemDraft('');
    setCreateOpen(false);
    setQuickAddTarget(created);
    setQuickAddDraft('');
  };

  const handleQuickAddSubmit = (event: FormEvent, workItemName?: string) => {
    event.preventDefault();
    const trimmed = quickAddDraft.trim();
    if (!trimmed) return;
    onAddTask({
      title: trimmed,
      deadline: formatLocalIsoDate(now),
      project: effectiveProject,
      workItem: workItemName,
    });
    setQuickAddDraft('');
  };

  const handleRenameSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!manageTarget) return;
    const scopeProject = selectedProject ?? undefined;
    const renamed = renameSavedWorkItem(scopeProject, manageTarget, renameDraft);
    if (!renamed) return;
    if (renamed !== manageTarget) {
      onRenameWorkItem(selectedProject, manageTarget, renamed);
    }
    setManageTarget(null);
  };

  const handleRemoveWorkItem = (name: string) => {
    const scopeProject = selectedProject ?? undefined;
    removeSavedWorkItem(scopeProject, name);
    onClearWorkItem(selectedProject, name);
    setManageTarget(null);
  };

  const renderTaskRows = (list: ScheduleTask[]) => (
    <ul className="divide-y divide-line/65">
      {list.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          childTasks={childrenByParentId?.get(task.id)}
          now={now}
          dragMode="none"
          hideWorkItemBadge
          multiSelectMode={multiSelectMode}
          isMultiSelected={Boolean(multiSelectedIds?.has(task.id))}
          multiSelectedIds={multiSelectedIds}
          isHighlighted={highlightedTaskId === task.id}
          highlightSeq={highlightSeq}
          isSelected={selectedTaskId === task.id}
          isExpanded={expandedTaskId === task.id}
          renameRequestSeq={renameRequest?.taskId === task.id ? renameRequest.seq : undefined}
          onSelect={() => onSelectTask(task.id)}
          onToggleMultiSelect={onToggleMultiSelect}
          onToggleExpand={() => onToggleExpand(task.id)}
          onToggleComplete={onToggleComplete}
          onSetStatus={onSetStatus}
          onUpdateTask={onUpdateTask}
          onDeleteTask={onDeleteTask}
          onJumpToFront={onJumpToFront}
          onReleaseFromQueue={onReleaseFromQueue}
          onMoveInQueue={onMoveInQueue}
        />
      ))}
    </ul>
  );

  const isEmptyAll = groups.length === 0 && directTasks.length === 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <span className="inline-flex items-center gap-1.5 text-[var(--text-micro)] font-semibold uppercase tracking-[0.05em] text-ink-muted">
          <Layers className="h-3.5 w-3.5 shrink-0" />
          <span className="whitespace-nowrap">{t.workItems.countLabel(groups.length)}</span>
        </span>

        {createOpen ? (
          <form onSubmit={handleCreateWorkItem} className="flex items-center gap-1.5">
            <input
              ref={createInputRef}
              type="text"
              value={newItemDraft}
              onChange={(event) => setNewItemDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setCreateOpen(false);
                  setNewItemDraft('');
                }
              }}
              placeholder={t.workItems.newPlaceholder}
              maxLength={60}
              className="h-7 w-48 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 text-[var(--text-micro)] text-ink-primary placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none sm:w-56"
            />
            <button
              type="submit"
              disabled={!newItemDraft.trim()}
              className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-control)] bg-accent px-2.5 text-[var(--text-micro)] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-35"
            >
              {t.workItems.createSubmit}
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setNewItemDraft('');
              }}
              className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-control)] px-2 text-[var(--text-micro)] text-ink-muted hover:bg-surface-hover hover:text-ink-primary"
            >
              {t.confirm.cancel}
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] border border-dashed border-line px-2.5 text-[var(--text-micro)] text-ink-muted transition-colors hover:border-line-strong hover:bg-surface hover:text-ink-primary"
          >
            <Plus className="h-3 w-3 shrink-0" />
            <span>{t.workItems.newButton}</span>
          </button>
        )}
      </div>

      {isEmptyAll && (
        <div className="flex flex-col items-center justify-center rounded-[var(--radius-card)] border border-line bg-surface/65 px-6 py-14 text-center">
          <span className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface-subtle text-ink-muted">
            <Inbox className="h-5 w-5" />
          </span>
          <p className="text-[var(--text-body)] font-medium text-ink-primary">
            {normalizedQuery || filter !== 'all'
              ? t.list.emptySearchTitle
              : t.workItems.emptyViewTitle}
          </p>
          <p className="mt-1 text-[var(--text-caption)] text-ink-muted">
            {normalizedQuery || filter !== 'all'
              ? t.list.emptySearchHint
              : t.workItems.emptyViewHint}
          </p>
          {(normalizedQuery || filter !== 'all') && onResetFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="mt-4 inline-flex h-8 items-center rounded-[var(--radius-pill)] border border-line bg-surface px-3.5 text-[var(--text-caption)] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary"
            >
              {t.filters.labels.all}
            </button>
          )}
        </div>
      )}

      {groups.map((group) => {
        const key = `wi:${group.name.toLowerCase()}`;
        const collapsed = Boolean(collapsedKeys[key]);
        const isQuickAdding = quickAddTarget === group.name;
        const inferredProject =
          effectiveProject ??
          tasks.find(
            (task) =>
              normalizeWorkItemName(task.workItem)?.toLowerCase() === group.name.toLowerCase() &&
              normalizeProjectName(task.project),
          )?.project;
        const skillConfig = findMilestoneSkillConfig(milestoneSkills, inferredProject, group.name);

        return (
          <WorkItemCard
            key={group.name}
            name={group.name}
            total={group.total}
            done={group.done}
            hasVisibleTasks={group.visibleTasks.length > 0}
            collapsed={collapsed}
            isQuickAdding={isQuickAdding}
            quickAddDraft={quickAddDraft}
            skillConfig={skillConfig}
            onToggleCollapse={() => toggleCollapsed(key)}
            onToggleQuickAdd={() => {
              if (collapsed) {
                setCollapsedKeys((prev) => ({ ...prev, [key]: false }));
              }
              setQuickAddTarget(isQuickAdding ? null : group.name);
              setQuickAddDraft('');
            }}
            onQuickAddDraftChange={setQuickAddDraft}
            onQuickAddCancel={() => {
              setQuickAddTarget(null);
              setQuickAddDraft('');
            }}
            onQuickAddSubmit={(event) => handleQuickAddSubmit(event, group.name)}
            onOpenSkills={() =>
              setSkillsModalTarget({ project: inferredProject, workItem: group.name })
            }
            onShare={() => openShareModalForMilestone(inferredProject, group.name)}
            onHeaderContextMenu={(event) => {
              const anchor = event.currentTarget;
              openMilestoneContextMenu(event, {
                project: inferredProject,
                workItem: group.name,
                onOpenSkills: () =>
                  setSkillsModalTarget({ project: inferredProject, workItem: group.name }),
                onOpenManage: () => {
                  manageAnchorRef.current = anchor;
                  setPopoverPos(computePopoverPosition(anchor));
                  setManageTarget(group.name);
                  setRenameDraft(group.name);
                },
              });
            }}
            onOpenManage={(event) => {
              if (manageTarget === group.name) {
                setManageTarget(null);
              } else {
                manageAnchorRef.current = event.currentTarget;
                setPopoverPos(computePopoverPosition(event.currentTarget));
                setManageTarget(group.name);
                setRenameDraft(group.name);
              }
            }}
          >
            {renderTaskRows(group.visibleTasks)}
          </WorkItemCard>
        );
      })}

      {directTasks.length > 0 && (
        <section
          aria-label={effectiveProject ? t.workItems.directSection : t.workItems.directSectionAll}
          className="overflow-hidden rounded-[var(--radius-card)] border border-line/85 bg-surface shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line/65 bg-surface-subtle/30 px-3.5 py-2 md:px-4">
            <button
              type="button"
              onClick={() => toggleCollapsed('__direct__')}
              aria-expanded={!collapsedKeys.__direct__}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-200 ease-[var(--ease-spring)] ${
                  collapsedKeys.__direct__ ? '' : 'rotate-90'
                }`}
              />
              <span className="truncate text-[var(--text-caption)] font-medium text-ink-secondary">
                {effectiveProject ? t.workItems.directSection : t.workItems.directSectionAll}
              </span>
              <span className="text-[var(--text-micro)] tabular-nums text-ink-muted">
                {directTasks.length}
              </span>
            </button>
          </div>

          {!collapsedKeys.__direct__ && renderTaskRows(directTasks)}
        </section>
      )}

      {manageTarget &&
        createPortal(
          <div
            ref={popoverElRef}
            style={{ top: popoverPos.top, left: popoverPos.left, width: POPOVER_WIDTH }}
            className="surface-floating animate-popover-enter fixed z-50 max-h-[calc(100dvh-24px)] overflow-y-auto rounded-[var(--radius-card)] border border-line p-3.5 shadow-[var(--shadow-floating)]"
          >
            <form onSubmit={handleRenameSubmit} className="space-y-3">
              <div className="text-[var(--text-caption)] font-semibold text-ink-primary">
                {t.workItems.manageTitle}
              </div>
              <input
                ref={renameInputRef}
                type="text"
                value={renameDraft}
                onChange={(event) => setRenameDraft(event.target.value)}
                maxLength={60}
                className="h-8 w-full rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 text-[var(--text-caption)] text-ink-primary focus:border-line-strong focus:outline-none"
              />
              <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2.5">
                <button
                  type="button"
                  onClick={() => handleRemoveWorkItem(manageTarget)}
                  title={t.workItems.removeHint}
                  className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] px-2 text-[var(--text-micro)] text-ink-muted transition-colors hover:bg-overdue-bg hover:text-overdue-fg"
                >
                  <Trash2 className="h-3 w-3 shrink-0" />
                  <span>{t.workItems.removeButton}</span>
                </button>
                <button
                  type="submit"
                  disabled={!renameDraft.trim()}
                  className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-control)] bg-accent px-3 text-[var(--text-micro)] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-40"
                >
                  {t.workItems.saveRename}
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}

      {skillsModalTarget && (
        <MilestoneSkillsModal
          project={skillsModalTarget.project}
          workItem={skillsModalTarget.workItem}
          onClose={() => setSkillsModalTarget(null)}
        />
      )}
    </div>
  );
}
