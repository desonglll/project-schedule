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
import {
  compareNaturalNames,
  getProjectColor,
  normalizeProjectName,
  normalizeWorkItemName,
} from '@/domain/project';
import type { ScheduleTask, UpdateTaskPatch } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { useProjectStore } from '@/store/useProjectStore';
import { useTaskStore } from '@/store/useTaskStore';

const POPOVER_MAX_WIDTH = 368;
const ESTIMATED_HEIGHT = 410;
const VIEWPORT_MARGIN = 12;
const HOVER_OPEN_DELAY_MS = 200;
const HOVER_CLOSE_DELAY_MS = 340;
const SCROLL_COMMIT_THRESHOLD_PX = 56;

// Ensure at most one hover/click quick-classify popover is open across the entire list
const activeCloseListeners = new Map<string, () => void>();
function notifyOpened(instanceId: string) {
  for (const [id, closeFn] of activeCloseListeners) {
    if (id !== instanceId) {
      closeFn();
    }
  }
}

export interface PopoverPosition {
  top: number;
  left: number;
  width: number;
  placement: 'below' | 'above';
}

export function useHoverQuickOrganize(
  triggerRef: RefObject<HTMLElement | null>,
  align: 'left' | 'right',
  disabled: boolean,
  onOpenChange?: (open: boolean) => void,
) {
  const instanceId = useId();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPosition>({
    top: 0,
    left: 0,
    width: POPOVER_MAX_WIDTH,
    placement: 'below',
  });
  const popoverRef = useRef<HTMLDivElement>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const isDirtyRef = useRef(false);
  const commitDraftRef = useRef<(() => void) | null>(null);
  const openScrollYRef = useRef(0);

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
    const width = Math.min(
      POPOVER_MAX_WIDTH,
      Math.max(260, window.innerWidth - VIEWPORT_MARGIN * 2),
    );
    const preferredLeft = align === 'right' ? rect.right - width : rect.left;
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
    const left = Math.min(Math.max(VIEWPORT_MARGIN, preferredLeft), maxLeft);
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
    const actualHeight = popoverRef.current?.offsetHeight || ESTIMATED_HEIGHT;
    const fitsBelow = spaceBelow >= Math.min(actualHeight, 280) || spaceBelow >= rect.top;
    if (fitsBelow) {
      setPos({ top: rect.bottom + 8, left, width, placement: 'below' });
    } else {
      const top = Math.max(VIEWPORT_MARGIN, rect.top - actualHeight - 8);
      setPos({ top, left, width, placement: 'above' });
    }
  }, [align, triggerRef]);

  const setOpenState = useCallback(
    (next: boolean, shouldCommit: boolean = false) => {
      if (next) {
        notifyOpened(instanceId);
        openScrollYRef.current = typeof window !== 'undefined' ? window.scrollY : 0;
        updatePos();
      } else {
        if (shouldCommit && isDirtyRef.current) {
          commitDraftRef.current?.();
        }
        isDirtyRef.current = false;
        commitDraftRef.current = null;
      }
      setOpen(next);
      onOpenChange?.(next);
    },
    [instanceId, onOpenChange, updatePos],
  );

  const closeAndCommit = useCallback(() => {
    clearTimers();
    setOpenState(false, true);
  }, [clearTimers, setOpenState]);

  const closeAndDiscard = useCallback(() => {
    clearTimers();
    setOpenState(false, false);
  }, [clearTimers, setOpenState]);

  const syncDraftState = useCallback((dirty: boolean, commitFn: () => void) => {
    isDirtyRef.current = dirty;
    commitDraftRef.current = commitFn;
  }, []);

  useEffect(() => {
    activeCloseListeners.set(instanceId, () => {
      clearTimers();
      if (isDirtyRef.current) {
        commitDraftRef.current?.();
      }
      isDirtyRef.current = false;
      commitDraftRef.current = null;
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
      closeAndDiscard();
    }
  }, [closeAndDiscard, disabled, open]);

  useEffect(() => {
    if (!open) return;
    updatePos();
    const rafId = window.requestAnimationFrame(updatePos);

    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      closeAndCommit();
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeAndDiscard();
        triggerRef.current?.focus();
      }
    };
    const handleScroll = (event: Event) => {
      // Ignore scrolling inside the popover's own pill list
      if (
        popoverRef.current &&
        event.target instanceof Node &&
        popoverRef.current.contains(event.target)
      ) {
        return;
      }
      if (Math.abs(window.scrollY - openScrollYRef.current) >= SCROLL_COMMIT_THRESHOLD_PX) {
        closeAndCommit();
        return;
      }
      updatePos();
    };
    const handleWindowBlur = () => {
      if (isDirtyRef.current) {
        closeAndCommit();
      }
    };

    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [closeAndCommit, closeAndDiscard, open, triggerRef, updatePos]);

  const handleMouseEnterTrigger = useCallback(() => {
    if (disabled) return;
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      !window.matchMedia('(hover: hover)').matches
    ) {
      return;
    }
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
    // Once user has made a tentative selection, keep the popover open until they
    // explicitly confirm, cancel, click outside, or scroll away.
    if (isDirtyRef.current) {
      return;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      if (isDirtyRef.current) {
        return;
      }
      const activeEl = document.activeElement;
      if (activeEl && popoverRef.current?.contains(activeEl) && activeEl.tagName === 'INPUT') {
        return;
      }
      setOpenState(false, false);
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
    if (open) {
      setOpenState(false, true);
    } else {
      setOpenState(true);
    }
  }, [clearTimers, disabled, open, setOpenState]);

  return {
    open,
    pos,
    popoverRef,
    handleMouseEnterTrigger,
    scheduleClose,
    handleMouseEnterPopover,
    toggleNow,
    syncDraftState,
    closeAndCommit,
    closeAndDiscard,
  };
}

interface QuickOrganizePopoverContentProps {
  task: ScheduleTask;
  pos: PopoverPosition;
  popoverRef: RefObject<HTMLDivElement | null>;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onDraftSync: (isDirty: boolean, commitFn: () => void) => void;
  onConfirmAndClose: () => void;
  onDiscardAndClose: () => void;
}

export function QuickOrganizePopoverContent({
  task,
  pos,
  popoverRef,
  onUpdateTask,
  onMouseEnter,
  onMouseLeave,
  onDraftSync,
  onConfirmAndClose,
  onDiscardAndClose,
}: QuickOrganizePopoverContentProps) {
  const { t } = useI18n();
  const tasks = useTaskStore((s) => s.tasks);
  const savedProjects = useProjectStore((s) => s.savedProjects);
  const savedWorkItems = useProjectStore((s) => s.savedWorkItems);
  const createProject = useProjectStore((s) => s.createProject);
  const createWorkItem = useProjectStore((s) => s.createWorkItem);

  const [draftProject, setDraftProject] = useState<string | undefined>(() =>
    normalizeProjectName(task.project),
  );
  const [draftWorkItem, setDraftWorkItem] = useState<string | undefined>(() =>
    normalizeWorkItemName(task.workItem),
  );
  const [newProjectDraft, setNewProjectDraft] = useState('');
  const [newWorkItemDraft, setNewWorkItemDraft] = useState('');

  const initialProjectNorm = normalizeProjectName(task.project);
  const initialWorkItemNorm = normalizeWorkItemName(task.workItem);
  const draftProjectNorm = normalizeProjectName(draftProject);
  const draftWorkItemNorm = normalizeWorkItemName(draftWorkItem);

  const projectChanged =
    (draftProjectNorm ?? '').toLowerCase() !== (initialProjectNorm ?? '').toLowerCase();
  const workItemChanged =
    (draftWorkItemNorm ?? '').toLowerCase() !== (initialWorkItemNorm ?? '').toLowerCase();
  const isDirty = projectChanged || workItemChanged;

  const commitDraft = useCallback(() => {
    if (!projectChanged && !workItemChanged) {
      return;
    }
    const patch: UpdateTaskPatch = {};
    if (projectChanged) {
      patch.project = draftProjectNorm ?? null;
    }
    if (workItemChanged) {
      patch.workItem = draftWorkItemNorm ?? null;
    }
    onUpdateTask(task.id, patch);
  }, [draftProjectNorm, draftWorkItemNorm, onUpdateTask, projectChanged, task.id, workItemChanged]);

  useEffect(() => {
    onDraftSync(isDirty, commitDraft);
  }, [commitDraft, isDirty, onDraftSync]);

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
    if (draftProjectNorm && !seen.has(draftProjectNorm.toLowerCase())) {
      seen.set(draftProjectNorm.toLowerCase(), draftProjectNorm);
    }
    return {
      projectNames: [...seen.values()].sort(compareNaturalNames),
      colorMap: colors,
    };
  }, [draftProjectNorm, savedProjects, tasks]);

  const workItemNames = useMemo(() => {
    const normProj = draftProjectNorm?.toLowerCase() ?? null;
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
    if (draftWorkItemNorm && !seen.has(draftWorkItemNorm.toLowerCase())) {
      seen.set(draftWorkItemNorm.toLowerCase(), draftWorkItemNorm);
    }
    return [...seen.values()].sort(compareNaturalNames);
  }, [draftProjectNorm, draftWorkItemNorm, savedWorkItems, tasks]);

  const handleCreateProject = (event: FormEvent) => {
    event.preventDefault();
    const created = createProject(newProjectDraft);
    if (!created) return;
    setDraftProject(created);
    setNewProjectDraft('');
  };

  const handleCreateWorkItem = (event: FormEvent) => {
    event.preventDefault();
    const created = createWorkItem(newWorkItemDraft, draftProjectNorm);
    if (!created) return;
    setDraftWorkItem(created);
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
      style={{ top: pos.top, left: pos.left, width: pos.width }}
      className="surface-floating animate-popover-enter fixed z-50 space-y-3.5 rounded-[var(--radius-card)] border border-line p-4 shadow-[var(--shadow-floating)]"
    >
      {/* Invisible hover bridge so moving cursor across the trigger-to-popover gap never drops it */}
      <div
        aria-hidden="true"
        className={`pointer-events-auto absolute left-0 right-0 h-3 ${
          pos.placement === 'below' ? '-top-3' : '-bottom-3'
        }`}
      />

      <div className="flex items-center justify-between gap-2">
        <div className="text-[13px] font-semibold text-ink-primary">
          {t.workItems.quickOrganizeTitle}
        </div>
        <button
          type="button"
          onClick={onDiscardAndClose}
          aria-label={t.workItems.cancelMove}
          className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-2">
        <div className="text-[12px] font-medium text-ink-secondary">
          {t.workItems.projectSectionLabel}
        </div>
        <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto pr-0.5">
          <button
            type="button"
            onClick={() => setDraftProject(undefined)}
            className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] px-3 py-1 text-[13px] transition-colors ${
              !draftProjectNorm
                ? 'bg-ink-primary font-medium text-canvas'
                : 'border border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
            }`}
          >
            <X className="h-3.5 w-3.5 shrink-0" />
            <span>{t.projects.noProject}</span>
          </button>
          {projectNames.map((name) => {
            const color = getProjectColor(name, colorMap.get(name.toLowerCase()));
            const active = draftProjectNorm?.toLowerCase() === name.toLowerCase();
            return (
              <button
                key={name}
                type="button"
                onClick={() => setDraftProject(name)}
                className={`inline-flex min-h-[32px] max-w-[220px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] px-3 py-1 text-[13px] font-medium transition-colors ${
                  active
                    ? 'ring-2 ring-inset ring-ink-primary/45'
                    : 'border border-line bg-surface text-ink-primary hover:border-line-strong hover:bg-surface-subtle'
                }`}
                style={active ? { backgroundColor: color.bg, color: color.fg } : undefined}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: color.dot }}
                />
                <span className="truncate">{name}</span>
                {active && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
        <form onSubmit={handleCreateProject} className="flex items-center gap-1.5 pt-0.5">
          <input
            type="text"
            value={newProjectDraft}
            onChange={(event) => setNewProjectDraft(event.target.value)}
            placeholder={t.projects.newPlaceholder}
            maxLength={48}
            className="h-9 min-w-0 flex-1 rounded-[var(--radius-control)] border border-line bg-surface-subtle px-3 text-[13px] text-ink-primary placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newProjectDraft.trim()}
            aria-label={t.projects.createAria}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-accent text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-35"
          >
            <Plus className="h-4 w-4" />
          </button>
        </form>
      </div>

      <div className="space-y-2 border-t border-line/70 pt-3">
        <div className="text-[12px] font-medium text-ink-secondary">
          {t.workItems.workItemSectionLabel}
        </div>
        <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto pr-0.5">
          <button
            type="button"
            onClick={() => setDraftWorkItem(undefined)}
            className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] px-3 py-1 text-[13px] transition-colors ${
              !draftWorkItemNorm
                ? 'bg-ink-primary font-medium text-canvas'
                : 'border border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
            }`}
          >
            <X className="h-3.5 w-3.5 shrink-0" />
            <span>{t.workItems.noWorkItemShort}</span>
          </button>
          {workItemNames.map((name) => {
            const active = draftWorkItemNorm?.toLowerCase() === name.toLowerCase();
            return (
              <button
                key={name}
                type="button"
                onClick={() => setDraftWorkItem(name)}
                className={`inline-flex min-h-[32px] max-w-[230px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] px-3 py-1 text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-surface-hover text-ink-primary ring-2 ring-inset ring-ink-primary/40'
                    : 'border border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink-primary'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0 opacity-75" />
                <span className="truncate">{name}</span>
                {active && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
        <form onSubmit={handleCreateWorkItem} className="flex items-center gap-1.5 pt-0.5">
          <input
            type="text"
            value={newWorkItemDraft}
            onChange={(event) => setNewWorkItemDraft(event.target.value)}
            placeholder={t.workItems.newPlaceholder}
            maxLength={60}
            className="h-9 min-w-0 flex-1 rounded-[var(--radius-control)] border border-line bg-surface-subtle px-3 text-[13px] text-ink-primary placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newWorkItemDraft.trim()}
            aria-label={t.workItems.createAria}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-accent text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-35"
          >
            <Plus className="h-4 w-4" />
          </button>
        </form>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-3">
        {isDirty ? (
          <>
            <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-secondary">
              <span className="h-2 w-2 shrink-0 rounded-full bg-queue-fg" aria-hidden="true" />
              <span className="truncate">{t.workItems.pendingApplyHint}</span>
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={onDiscardAndClose}
                className="inline-flex h-8 items-center rounded-[var(--radius-control)] border border-line px-2.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary"
              >
                {t.workItems.cancelMove}
              </button>
              <button
                type="button"
                onClick={onConfirmAndClose}
                className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] bg-accent px-3 text-[13px] font-medium text-accent-fg transition-colors hover:bg-accent-hover active:scale-[0.98]"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{t.workItems.confirmMove}</span>
              </button>
            </div>
          </>
        ) : (
          <span className="text-[12px] text-ink-muted">{t.workItems.idleOrganizeHint}</span>
        )}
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
    syncDraftState,
    closeAndCommit,
    closeAndDiscard,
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
          onDraftSync={syncDraftState}
          onConfirmAndClose={closeAndCommit}
          onDiscardAndClose={closeAndDiscard}
        />
      )}
    </>
  );
}
