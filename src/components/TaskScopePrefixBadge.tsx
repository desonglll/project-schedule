import { Layers } from 'lucide-react';
import { type MouseEvent as ReactMouseEvent, useRef } from 'react';
import { getProjectColor } from '@/domain/project';
import type { ScheduleTask, UpdateTaskPatch } from '@/domain/task';
import { useProjectStore } from '@/store/useProjectStore';
import { QuickOrganizePopoverContent, useHoverQuickOrganize } from './TaskQuickOrganizeButton';

interface TaskScopePrefixBadgeProps {
  task: ScheduleTask;
  hideWorkItemBadge: boolean;
  disabled: boolean;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
}

/**
 * Leading Project / Work Item pill placed before the todo title for crisp left alignment.
 * Hovering automatically opens the quick-classify floating popover; clicking filters by scope.
 */
export function TaskScopePrefixBadge({
  task,
  hideWorkItemBadge,
  disabled,
  onUpdateTask,
}: TaskScopePrefixBadgeProps) {
  const selectedProject = useProjectStore((s) => s.selectedProject);
  const savedProjects = useProjectStore((s) => s.savedProjects);
  const setSelectedProject = useProjectStore((s) => s.setSelectedProject);
  const setViewMode = useProjectStore((s) => s.setViewMode);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const showProject = selectedProject === null && Boolean(task.project);
  const showWorkItem = !hideWorkItemBadge && Boolean(task.workItem);
  const hasVisibleBadge = showProject || showWorkItem;

  const {
    open,
    pos,
    popoverRef,
    handleMouseEnterTrigger,
    scheduleClose,
    handleMouseEnterPopover,
    syncDraftState,
    closeAndCommit,
    closeAndDiscard,
  } = useHoverQuickOrganize(triggerRef, 'left', disabled || !hasVisibleBadge);

  if (!hasVisibleBadge) {
    return null;
  }

  const colorId = task.project
    ? savedProjects.find((p) => p.name.toLowerCase() === task.project?.toLowerCase())?.colorId
    : undefined;
  const pColor = task.project ? getProjectColor(task.project, colorId) : null;

  const handleClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    event.stopPropagation();
    closeAndCommit();
    if (showWorkItem) {
      if (selectedProject === null && task.project) {
        setSelectedProject(task.project);
      }
      setViewMode('grouped');
    } else if (showProject && task.project) {
      setSelectedProject(task.project);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onMouseEnter={handleMouseEnterTrigger}
        onMouseLeave={scheduleClose}
        onClick={handleClick}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={[task.project, showWorkItem ? task.workItem : undefined].filter(Boolean).join(' / ')}
        className={`inline-flex h-[21px] max-w-full shrink-0 self-start items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[11.5px] font-medium transition-opacity hover:opacity-85 md:h-[22px] md:self-auto md:text-[12px] ${
          showProject && pColor
            ? ''
            : 'border border-line/80 bg-surface-subtle/90 text-ink-secondary hover:border-line-strong hover:text-ink-primary'
        }`}
        style={showProject && pColor ? { backgroundColor: pColor.bg, color: pColor.fg } : undefined}
      >
        {showProject && pColor ? (
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: pColor.dot }}
            aria-hidden="true"
          />
        ) : (
          <Layers className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true" />
        )}
        {showProject && (
          <span className="min-w-0 max-w-[128px] truncate md:max-w-[104px]">{task.project}</span>
        )}
        {showProject && showWorkItem && (
          <span className="shrink-0 opacity-45" aria-hidden="true">
            /
          </span>
        )}
        {showWorkItem && (
          <span className="min-w-0 max-w-[140px] truncate md:max-w-[112px]">{task.workItem}</span>
        )}
      </button>

      {open && (
        <QuickOrganizePopoverContent
          task={task}
          pos={pos}
          popoverRef={popoverRef}
          onUpdateTask={onUpdateTask}
          onMouseEnter={handleMouseEnterPopover}
          onMouseLeave={scheduleClose}
          onDraftSync={syncDraftState}
          onConfirmAndClose={closeAndCommit}
          onDiscardAndClose={closeAndDiscard}
        />
      )}
    </>
  );
}
