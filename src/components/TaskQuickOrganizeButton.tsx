import { Check, FolderInput, Layers, Plus, X } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getProjectColor, normalizeProjectName, normalizeWorkItemName } from '@/domain/project';
import type { ScheduleTask, UpdateTaskPatch } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { useProjectStore } from '@/store/useProjectStore';
import { useTaskStore } from '@/store/useTaskStore';

interface TaskQuickOrganizeButtonProps {
  task: ScheduleTask;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onOpenChange?: (open: boolean) => void;
}

const POPOVER_WIDTH = 288;
const ESTIMATED_HEIGHT = 310;
const VIEWPORT_MARGIN = 12;

export function TaskQuickOrganizeButton({
  task,
  onUpdateTask,
  onOpenChange,
}: TaskQuickOrganizeButtonProps) {
  const { t } = useI18n();
  const tasks = useTaskStore((s) => s.tasks);
  const savedProjects = useProjectStore((s) => s.savedProjects);
  const savedWorkItems = useProjectStore((s) => s.savedWorkItems);
  const createProject = useProjectStore((s) => s.createProject);
  const createWorkItem = useProjectStore((s) => s.createWorkItem);

  const [open, setOpen] = useState(false);
  const [newProjectDraft, setNewProjectDraft] = useState('');
  const [newWorkItemDraft, setNewWorkItemDraft] = useState('');
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const setOpenState = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setOpen((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        onOpenChange?.(resolved);
        return resolved;
      });
    },
    [onOpenChange],
  );

  const updatePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - POPOVER_WIDTH - VIEWPORT_MARGIN);
    const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.right - POPOVER_WIDTH), maxLeft);
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
    const top =
      spaceBelow >= 200
        ? rect.bottom + 6
        : Math.max(VIEWPORT_MARGIN, rect.top - Math.min(ESTIMATED_HEIGHT, rect.top - 12) - 6);
    setPos({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePos();
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      setOpenState(false);
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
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
  }, [open, setOpenState, updatePos]);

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

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          if (!open) updatePos();
          setOpenState((prev) => !prev);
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

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={t.workItems.quickOrganizeTitle}
            onMouseDown={(event) => event.stopPropagation()}
            style={{ top: pos.top, left: pos.left, width: POPOVER_WIDTH }}
            className="surface-floating animate-popover-enter fixed z-50 space-y-3 rounded-[var(--radius-card)] border border-line p-3 shadow-[var(--shadow-floating)]"
          >
            {/* Section 1: Project Group */}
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

            {/* Section 2: Optional Work Item */}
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
        )}
    </>
  );
}
