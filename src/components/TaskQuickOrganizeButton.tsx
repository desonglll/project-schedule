import { Check, FolderInput, Layers, Plus, X } from 'lucide-react';
import {
  type FormEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { getProjectColor, normalizeProjectName, normalizeWorkItemName } from '@/domain/project';
import type { ScheduleTask, UpdateTaskPatch } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { useProjectStore } from '@/store/useProjectStore';
import { useTaskStore } from '@/store/useTaskStore';

const POPOVER_WIDTH = 288;
const ESTIMATED_HEIGHT = 310;
const VIEWPORT_MARGIN = 12;
const HOVER_OPEN_DELAY_MS = 130;
const HOVER_CLOSE_DELAY_MS = 180;

// Ensure at most one hover/click quick-classify popover is open across the entire list
const activeCloseListeners = new Map<string, () => void>();
function notifyOpened(instanceId: string) {
  for (const [id, closeFn] of activeCloseListeners) {
    if (id !== instanceId) {
      closeFn();
    }
  }
}

export function useHoverQuickOrganize(
  triggerRef: RefObject<HTMLElement | null>,
  align: 'left' | 'right',
  disabled: boolean,
  onOpenChange?: (open: boolean) => void,
) {
  const instanceId = useId();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const popoverRef = useRef<HTMLDivElement>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const updatePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const preferredLeft = align === 'right' ? rect.right - POPOVER_WIDTH : rect.left;
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - POPOVER_WIDTH - VIEWPORT_MARGIN);
    const left = Math.min(Math.max(VIEWPORT_MARGIN, preferredLeft), maxLeft);
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
    const top =
      spaceBelow >= 200
        ? rect.bottom + 6
        : Math.max(VIEWPORT_MARGIN, rect.top - Math.min(ESTIMATED_HEIGHT, rect.top - 12) - 6);
    setPos({ top, left });
  }, [align, triggerRef]);

  const setOpenState = useCallback(
    (next: boolean) => {
      if (next) {
        notifyOpened(instanceId);
        updatePos();
      }
      setOpen(next);
      onOpenChange?.(next);
    },
    [instanceId, onOpenChange, updatePos],
  );

  useEffect(() => {
    activeCloseListeners.set(instanceId, () => {
      clearTimers();
      setOpen(false);
      onOpenChange?.(false);
    });
    return () => {
      clearTimers();
      activeCloseListeners.delete(instanceId);
    };
  }, [clearTimers, instanceId, onOpenChange]);

  useEffect(() => {
    if (disabled && open) {
      clearTimers();
      setOpenState(false);
    }
  }, [clearTimers, disabled, open, setOpenState]);

  useEffect(() => {
    if (!open) return;
    updatePos();
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      clearTimers();
      setOpenState(false);
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        clearTimers();
        setOpenState(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [clearTimers, open, setOpenState, triggerRef, updatePos]);

  const handleMouseEnterTrigger = useCallback(() => {
    if (disabled) return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (open) return;
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
    }
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      setOpenState(true);
    }, HOVER_OPEN_DELAY_MS);
  }, [disabled, open, setOpenState]);

  const scheduleClose = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      // Keep open while typing inside an input inside the popover
      const activeEl = document.activeElement;
      if (activeEl && popoverRef.current?.contains(activeEl) && activeEl.tagName === 'INPUT') {
        return;
      }
      setOpenState(false);
    }, HOVER_CLOSE_DELAY_MS);
  }, [setOpenState]);

  const handleMouseEnterPopover = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const toggleNow = useCallback(() => {
    if (disabled) return;
    clearTimers();
    setOpenState(!open);
  }, [clearTimers, disabled, open, setOpenState]);

  return {
    open,
    pos,
    popoverRef,
    handleMouseEnterTrigger,
    scheduleClose,
    handleMouseEnterPopover,
    toggleNow,
  };
}

interface QuickOrganizePopoverContentProps {
  task: ScheduleTask;
  pos: { top: number; left: number };
  popoverRef: RefObject<HTMLDivElement | null>;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

export function QuickOrganizePopoverContent({
  task,
  pos,
  popoverRef,
  onUpdateTask,
  onMouseEnter,
  onMouseLeave,
}: QuickOrganizePopoverContentProps) {
  const { t } = useI18n();
  const tasks = useTaskStore((s) => s.tasks);
  const savedProjects = useProjectStore((s) => s.savedProjects);
  const savedWorkItems = useProjectStore((s) => s.savedWorkItems);
  const createProject = useProjectStore((s) => s.createProject);
  const createWorkItem = useProjectStore((s) => s.createWorkItem);

  const [newProjectDraft, setNewProjectDraft] = useState('');
  const [newWorkItemDraft, setNewWorkItemDraft] = useState('');

  const { projectNames, colorMap } = useMemo(() => {
    const seen = new Map<string, string>();
    const colors = new Map<string, string>();
    for (const p of savedProjects) {
      seen.set(p.name.toLowerCase(), p.name);
      if (p.colorId) colors.set(p.name.toLowerCase(), p.colorId);
    }
    for (const item of tasks) {
      const p = normalizeProjectName(item.project);
      if (p && !seen.has(p.toLowerCase())) {
        seen.set(p.toLowerCase(), p);
      }
    }
    return {
      projectNames: [...seen.values()].sort((a, b) => a.localeCompare(b)),
      colorMap: colors,
    };
  }, [savedProjects, tasks]);

  const workItemNames = useMemo(() => {
    const normProj = normalizeProjectName(task.project)?.toLowerCase() ?? null;
    const seen = new Map<string, string>();
    for (const item of savedWorkItems) {
      const itemProj = normalizeProjectName(item.project)?.toLowerCase() ?? null;
      if (normProj && itemProj !== normProj) continue;
      if (!seen.has(item.name.toLowerCase())) {
        seen.set(item.name.toLowerCase(), item.name);
      }
    }
    for (const item of tasks) {
      const wi = normalizeWorkItemName(item.workItem);
      if (!wi) continue;
      if (normProj) {
        const itemProj = normalizeProjectName(item.project)?.toLowerCase() ?? null;
        if (itemProj !== normProj) continue;
      }
      if (!seen.has(wi.toLowerCase())) {
        seen.set(wi.toLowerCase(), wi);
      }
    }
    if (task.workItem && !seen.has(task.workItem.toLowerCase())) {
      seen.set(task.workItem.toLowerCase(), task.workItem);
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [savedWorkItems, task.project, task.workItem, tasks]);

  const handleCreateProject = (event: FormEvent) => {
    event.preventDefault();
    const created = createProject(newProjectDraft);
    if (!created) return;
    onUpdateTask(task.id, { project: created });
    setNewProjectDraft('');
  };

  const handleCreateWorkItem = (event: FormEvent) => {
    event.preventDefault();
    const created = createWorkItem(newWorkItemDraft, task.project);
    if (!created) return;
    onUpdateTask(task.id, { workItem: created });
    setNewWorkItemDraft('');
  };

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={t.workItems.quickOrganizeTitle}
      onMouseDown={(event) => event.stopPropagation()}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{ top: pos.top, left: pos.left, width: POPOVER_WIDTH }}
      className="surface-floating animate-popover-enter fixed z-50 space-y-3 rounded-[var(--radius-card)] border border-line p-3 shadow-[var(--shadow-floating)]"
    >
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-muted">
          {t.workItems.projectSectionLabel}
        </div>
        <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
          <button
            type="button"
            onClick={() => onUpdateTask(task.id, { project: null })}
            className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[11px] transition-colors ${
              !task.project
                ? 'bg-ink-primary font-medium text-canvas'
                : 'border border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
            }`}
          >
            <X className="h-2.5 w-2.5 shrink-0" />
            <span>{t.projects.noProject}</span>
          </button>
          {projectNames.map((name) => {
            const color = getProjectColor(name, colorMap.get(name.toLowerCase()));
            const active = task.project?.toLowerCase() === name.toLowerCase();
            return (
              <button
                key={name}
                type="button"
                onClick={() => onUpdateTask(task.id, { project: name })}
                className={`inline-flex h-6 max-w-[130px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[11px] font-medium transition-colors ${
                  active
                    ? 'ring-1 ring-inset ring-ink-primary/40'
                    : 'border border-line bg-surface hover:border-line-strong'
                }`}
                style={active ? { backgroundColor: color.bg, color: color.fg } : undefined}
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: color.dot }}
                />
                <span className="truncate">{name}</span>
                {active && <Check className="h-2.5 w-2.5 shrink-0" />}
              </button>
            );
          })}
        </div>
        <form onSubmit={handleCreateProject} className="flex items-center gap-1 pt-0.5">
          <input
            type="text"
            value={newProjectDraft}
            onChange={(event) => setNewProjectDraft(event.target.value)}
            placeholder={t.projects.newPlaceholder}
            maxLength={48}
            className="h-7 min-w-0 flex-1 rounded-[6px] border border-line bg-surface-subtle px-2 text-[12px] text-ink-primary placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newProjectDraft.trim()}
            aria-label={t.projects.createAria}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-accent text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-35"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>

      <div className="space-y-1.5 border-t border-line/70 pt-2.5">
        <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-muted">
          {t.workItems.workItemSectionLabel}
        </div>
        <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
          <button
            type="button"
            onClick={() => onUpdateTask(task.id, { workItem: null })}
            className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[11px] transition-colors ${
              !task.workItem
                ? 'bg-ink-primary font-medium text-canvas'
                : 'border border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
            }`}
          >
            <X className="h-2.5 w-2.5 shrink-0" />
            <span>{t.workItems.noWorkItemShort}</span>
          </button>
          {workItemNames.map((name) => {
            const active = task.workItem?.toLowerCase() === name.toLowerCase();
            return (
              <button
                key={name}
                type="button"
                onClick={() => onUpdateTask(task.id, { workItem: name })}
                className={`inline-flex h-6 max-w-[140px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-surface-hover text-ink-primary ring-1 ring-inset ring-line-strong'
                    : 'border border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink-primary'
                }`}
              >
                <Layers className="h-2.5 w-2.5 shrink-0 opacity-75" />
                <span className="truncate">{name}</span>
                {active && <Check className="h-2.5 w-2.5 shrink-0" />}
              </button>
            );
          })}
        </div>
        <form onSubmit={handleCreateWorkItem} className="flex items-center gap-1 pt-0.5">
          <input
            type="text"
            value={newWorkItemDraft}
            onChange={(event) => setNewWorkItemDraft(event.target.value)}
            placeholder={t.workItems.newPlaceholder}
            maxLength={60}
            className="h-7 min-w-0 flex-1 rounded-[6px] border border-line bg-surface-subtle px-2 text-[12px] text-ink-primary placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newWorkItemDraft.trim()}
            aria-label={t.workItems.createAria}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-accent text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-35"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>
    </div>,
    document.body,
  );
}

interface TaskQuickOrganizeButtonProps {
  task: ScheduleTask;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onOpenChange?: (open: boolean) => void;
}

export function TaskQuickOrganizeButton({
  task,
  onUpdateTask,
  onOpenChange,
}: TaskQuickOrganizeButtonProps) {
  const { t } = useI18n();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const {
    open,
    pos,
    popoverRef,
    handleMouseEnterTrigger,
    scheduleClose,
    handleMouseEnterPopover,
    toggleNow,
  } = useHoverQuickOrganize(triggerRef, 'right', false, onOpenChange);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onMouseEnter={handleMouseEnterTrigger}
        onMouseLeave={scheduleClose}
        onClick={(event) => {
          event.stopPropagation();
          toggleNow();
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t.workItems.quickOrganizeAria}
        title={t.workItems.quickOrganizeTitle}
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] transition-colors active:scale-[0.95] md:h-6 md:w-6 ${
          open
            ? 'bg-surface-hover text-ink-primary'
            : 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
        }`}
      >
        <FolderInput className="h-3.5 w-3.5" />
      </button>

      {open && (
        <QuickOrganizePopoverContent
          task={task}
          pos={pos}
          popoverRef={popoverRef}
          onUpdateTask={onUpdateTask}
          onMouseEnter={handleMouseEnterPopover}
          onMouseLeave={scheduleClose}
        />
      )}
    </>
  );
}
