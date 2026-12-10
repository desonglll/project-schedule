import { Check, FolderPlus, Pencil, Trash2 } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  getProjectColor,
  normalizeProjectName,
  PROJECT_COLORS,
  UNASSIGNED_PROJECT_FILTER,
} from '@/domain/project';
import { isTaskCompleted, type ScheduleTask } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { useProjectStore } from '@/store/useProjectStore';
import { openProjectContextMenu } from '@/utils/openEntityContextMenu';

interface ProjectBarProps {
  tasks: readonly ScheduleTask[];
  onRenameProject: (oldName: string, newName: string) => void;
  onClearProject: (name: string) => void;
}

const POPOVER_WIDTH = 288;
const POPOVER_ESTIMATED_HEIGHT = 240;

function computePopoverPosition(anchor: HTMLElement | null): { top: number; left: number } {
  if (!anchor || typeof window === 'undefined') {
    return { top: 80, left: 16 };
  }
  const rect = anchor.getBoundingClientRect();
  const maxLeft = Math.max(12, window.innerWidth - POPOVER_WIDTH - 12);
  const left = Math.min(Math.max(12, rect.left), maxLeft);
  const spaceBelow = window.innerHeight - rect.bottom - 12;
  const top =
    spaceBelow >= POPOVER_ESTIMATED_HEIGHT
      ? rect.bottom + 8
      : Math.max(12, rect.top - POPOVER_ESTIMATED_HEIGHT - 8);
  return { top, left };
}

export function ProjectBar({ tasks, onRenameProject, onClearProject }: ProjectBarProps) {
  const { t } = useI18n();
  const savedProjects = useProjectStore((s) => s.savedProjects);
  const selectedProject = useProjectStore((s) => s.selectedProject);
  const setSelectedProject = useProjectStore((s) => s.setSelectedProject);
  const createProject = useProjectStore((s) => s.createProject);
  const setProjectColor = useProjectStore((s) => s.setProjectColor);
  const renameSavedProject = useProjectStore((s) => s.renameSavedProject);
  const removeSavedProject = useProjectStore((s) => s.removeSavedProject);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newColorId, setNewColorId] = useState<string>('indigo');

  const [manageTarget, setManageTarget] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({
    top: 80,
    left: 16,
  });

  const createBtnRef = useRef<HTMLButtonElement>(null);
  const manageAnchorRef = useRef<HTMLElement | null>(null);
  const popoverElRef = useRef<HTMLDivElement>(null);
  const createInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  const closeAll = useCallback(() => {
    setCreateOpen(false);
    setManageTarget(null);
  }, []);

  useEffect(() => {
    if (createOpen) {
      createInputRef.current?.focus();
    } else if (manageTarget) {
      renameInputRef.current?.focus();
    }
  }, [createOpen, manageTarget]);

  useEffect(() => {
    if (!createOpen && !manageTarget) return;
    const syncPos = () => {
      const anchor = createOpen ? createBtnRef.current : manageAnchorRef.current;
      setPopoverPos(computePopoverPosition(anchor));
    };
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverElRef.current?.contains(target)) return;
      if (createOpen && createBtnRef.current?.contains(target)) return;
      if (manageTarget && manageAnchorRef.current?.contains(target)) return;
      closeAll();
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAll();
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
  }, [closeAll, createOpen, manageTarget]);

  const { groups, totalActive, unassignedActive } = useMemo(() => {
    const map = new Map<
      string,
      { name: string; active: number; total: number; colorId?: string }
    >();
    for (const saved of savedProjects) {
      map.set(saved.name.toLowerCase(), {
        name: saved.name,
        active: 0,
        total: 0,
        colorId: saved.colorId,
      });
    }
    let allActive = 0;
    let unActive = 0;
    for (const task of tasks) {
      const active = !isTaskCompleted(task);
      if (active) allActive += 1;
      const pname = normalizeProjectName(task.project);
      if (!pname) {
        if (active) unActive += 1;
        continue;
      }
      const key = pname.toLowerCase();
      const entry = map.get(key) ?? { name: pname, active: 0, total: 0 };
      entry.total += 1;
      if (active) entry.active += 1;
      map.set(key, entry);
    }
    return {
      groups: [...map.values()],
      totalActive: allActive,
      unassignedActive: unActive,
    };
  }, [savedProjects, tasks]);

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    const created = createProject(newName, newColorId);
    if (!created) return;
    setSelectedProject(created);
    setNewName('');
    setCreateOpen(false);
  };

  const handleRenameSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!manageTarget) return;
    const renamed = renameSavedProject(manageTarget, renameDraft);
    if (!renamed) return;
    if (renamed !== manageTarget) {
      onRenameProject(manageTarget, renamed);
    }
    setManageTarget(null);
  };

  const handleDeleteGroup = (name: string) => {
    removeSavedProject(name);
    onClearProject(name);
    setManageTarget(null);
  };

  const showUnassignedPill = groups.length > 0 && unassignedActive > 0;

  return (
    <div data-no-marquee="true" className="-mx-4 px-4 sm:mx-0 sm:px-0">
      <div
        role="tablist"
        aria-label={t.projects.barAria}
        className="flex touch-pan-x items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedProject === null}
          onClick={() => setSelectedProject(null)}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] px-3 text-[12px] font-medium transition-colors sm:h-7 sm:px-2.5 sm:text-[var(--text-micro)] ${
            selectedProject === null
              ? 'bg-ink-primary text-canvas shadow-[var(--shadow-card)]'
              : 'border border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink-primary'
          }`}
        >
          <span>{t.projects.all}</span>
          <span className="tabular-nums opacity-70">{totalActive}</span>
        </button>

        {groups.map((group) => {
          const active = selectedProject?.toLowerCase() === group.name.toLowerCase();
          const color = getProjectColor(group.name, group.colorId);
          return active ? (
            <div
              key={group.name}
              className="inline-flex h-8 shrink-0 items-center rounded-[var(--radius-pill)] bg-surface-hover ring-1 ring-inset ring-line-strong sm:h-7"
            >
              <button
                type="button"
                role="tab"
                aria-selected
                onClick={() => setSelectedProject(null)}
                onContextMenu={(event) => {
                  const anchor = event.currentTarget;
                  openProjectContextMenu(event, {
                    project: group.name,
                    onOpenManage: () => {
                      setCreateOpen(false);
                      manageAnchorRef.current = anchor;
                      setPopoverPos(computePopoverPosition(anchor));
                      setManageTarget(group.name);
                      setRenameDraft(group.name);
                    },
                  });
                }}
                className="inline-flex h-full items-center gap-1.5 whitespace-nowrap pl-3 pr-2 text-[12px] font-medium text-ink-primary sm:pl-2.5 sm:pr-1.5 sm:text-[var(--text-micro)]"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: color.dot }}
                  aria-hidden="true"
                />
                <span className="max-w-[112px] truncate sm:max-w-[120px]">{group.name}</span>
                {group.active > 0 && (
                  <span className="tabular-nums text-[11px] opacity-65">{group.active}</span>
                )}
              </button>
              <span className="h-3.5 w-px bg-line-strong/60 sm:h-3" aria-hidden="true" />
              <button
                type="button"
                onClick={(event) => {
                  setCreateOpen(false);
                  if (manageTarget === group.name) {
                    setManageTarget(null);
                  } else {
                    manageAnchorRef.current = event.currentTarget;
                    setPopoverPos(computePopoverPosition(event.currentTarget));
                    setManageTarget(group.name);
                    setRenameDraft(group.name);
                  }
                }}
                title={t.projects.manageAria}
                aria-label={t.projects.manageAria}
                className="inline-flex h-full items-center justify-center pl-2 pr-2.5 text-ink-muted transition-colors hover:text-ink-primary sm:pl-1.5 sm:pr-2"
              >
                <Pencil className="h-3 w-3 sm:h-2.5 sm:w-2.5" />
              </button>
            </div>
          ) : (
            <button
              key={group.name}
              type="button"
              role="tab"
              aria-selected={false}
              onClick={() => setSelectedProject(group.name)}
              onContextMenu={(event) => {
                const anchor = event.currentTarget;
                openProjectContextMenu(event, {
                  project: group.name,
                  onOpenManage: () => {
                    setCreateOpen(false);
                    manageAnchorRef.current = anchor;
                    setPopoverPos(computePopoverPosition(anchor));
                    setManageTarget(group.name);
                    setRenameDraft(group.name);
                  },
                });
              }}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] border border-line bg-surface px-3 text-[12px] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary sm:h-7 sm:px-2.5 sm:text-[var(--text-micro)]"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: color.dot }}
                aria-hidden="true"
              />
              <span className="max-w-[112px] truncate sm:max-w-[120px]">{group.name}</span>
              {group.active > 0 && (
                <span className="tabular-nums text-[11px] opacity-65">{group.active}</span>
              )}
            </button>
          );
        })}

        {showUnassignedPill && (
          <button
            type="button"
            role="tab"
            aria-selected={selectedProject === UNASSIGNED_PROJECT_FILTER}
            onClick={() =>
              setSelectedProject(
                selectedProject === UNASSIGNED_PROJECT_FILTER ? null : UNASSIGNED_PROJECT_FILTER,
              )
            }
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] px-3 text-[12px] font-medium transition-colors sm:h-7 sm:px-2.5 sm:text-[var(--text-micro)] ${
              selectedProject === UNASSIGNED_PROJECT_FILTER
                ? 'bg-surface-hover text-ink-primary ring-1 ring-inset ring-line-strong'
                : 'border border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink-primary'
            }`}
          >
            <span>{t.projects.unassigned}</span>
            <span className="tabular-nums opacity-70">{unassignedActive}</span>
          </button>
        )}

        <button
          ref={createBtnRef}
          type="button"
          onClick={() => {
            setManageTarget(null);
            if (createOpen) {
              setCreateOpen(false);
            } else {
              setPopoverPos(computePopoverPosition(createBtnRef.current));
              setCreateOpen(true);
            }
          }}
          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] border border-dashed border-line px-3 text-[12px] text-ink-muted transition-colors hover:border-line-strong hover:bg-surface hover:text-ink-primary sm:h-7 sm:px-2.5 sm:text-[var(--text-micro)]"
        >
          <FolderPlus className="h-3 w-3 shrink-0" />
          <span>{t.projects.newButton}</span>
        </button>
      </div>

      {createOpen &&
        createPortal(
          <div
            ref={popoverElRef}
            style={{ top: popoverPos.top, left: popoverPos.left, width: POPOVER_WIDTH }}
            className="surface-floating animate-popover-enter fixed z-50 max-h-[calc(100dvh-24px)] overflow-y-auto rounded-[var(--radius-card)] border border-line p-3.5 shadow-[var(--shadow-floating)]"
          >
            <form onSubmit={handleCreate} className="space-y-3">
              <div className="text-[var(--text-caption)] font-semibold text-ink-primary">
                {t.projects.newTitle}
              </div>
              <input
                ref={createInputRef}
                type="text"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder={t.projects.newPlaceholder}
                maxLength={48}
                className="h-8 w-full rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 text-[var(--text-caption)] text-ink-primary placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
              />
              <div className="flex items-center justify-between px-0.5">
                {PROJECT_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setNewColorId(c.id)}
                    aria-label={c.id}
                    className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-transform ${
                      newColorId === c.id
                        ? 'scale-110 ring-2 ring-ink-primary ring-offset-2 ring-offset-surface'
                        : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: c.dot }}
                  >
                    {newColorId === c.id && <Check className="h-2.5 w-2.5 text-white" />}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-end gap-1.5 border-t border-line/70 pt-2.5">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-control)] px-2.5 text-[var(--text-micro)] text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary"
                >
                  {t.confirm.cancel}
                </button>
                <button
                  type="submit"
                  disabled={!newName.trim()}
                  className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-control)] bg-accent px-3 text-[var(--text-micro)] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-40"
                >
                  {t.projects.createSubmit}
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}

      {manageTarget &&
        createPortal(
          <div
            ref={popoverElRef}
            style={{ top: popoverPos.top, left: popoverPos.left, width: POPOVER_WIDTH }}
            className="surface-floating animate-popover-enter fixed z-50 space-y-3 rounded-[var(--radius-card)] border border-line p-3.5 shadow-[var(--shadow-floating)]"
          >
            <form onSubmit={handleRenameSubmit} className="space-y-3">
              <div className="text-[var(--text-caption)] font-semibold text-ink-primary">
                {t.projects.manageTitle}
              </div>
              <input
                ref={renameInputRef}
                type="text"
                value={renameDraft}
                onChange={(event) => setRenameDraft(event.target.value)}
                maxLength={48}
                className="h-8 w-full rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 text-[var(--text-caption)] text-ink-primary focus:border-line-strong focus:outline-none"
              />

              <div className="flex items-center justify-between px-0.5">
                {PROJECT_COLORS.map((c) => {
                  const currentColorId = savedProjects.find(
                    (p) => p.name.toLowerCase() === manageTarget.toLowerCase(),
                  )?.colorId;
                  const activeColor = getProjectColor(manageTarget, currentColorId).id === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setProjectColor(manageTarget, c.id)}
                      aria-label={c.id}
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-transform ${
                        activeColor
                          ? 'scale-110 ring-2 ring-ink-primary ring-offset-2 ring-offset-surface'
                          : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: c.dot }}
                    >
                      {activeColor && <Check className="h-2.5 w-2.5 text-white" />}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2.5">
                <button
                  type="button"
                  onClick={() => handleDeleteGroup(manageTarget)}
                  title={t.projects.removeHint}
                  className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] px-2 text-[var(--text-micro)] text-ink-muted transition-colors hover:bg-overdue-bg hover:text-overdue-fg"
                >
                  <Trash2 className="h-3 w-3 shrink-0" />
                  <span>{t.projects.removeButton}</span>
                </button>

                <button
                  type="submit"
                  disabled={!renameDraft.trim()}
                  className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-control)] bg-accent px-3 text-[var(--text-micro)] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-40"
                >
                  {t.projects.saveRename}
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}
    </div>
  );
}
