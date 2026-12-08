import { Check, FolderPlus, Pencil, Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  getProjectColor,
  normalizeProjectName,
  PROJECT_COLORS,
  UNASSIGNED_PROJECT_FILTER,
} from '@/domain/project';
import { isTaskCompleted, type ScheduleTask } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { useProjectStore } from '@/store/useProjectStore';

interface ProjectBarProps {
  tasks: readonly ScheduleTask[];
  onRenameProject: (oldName: string, newName: string) => void;
  onClearProject: (name: string) => void;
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
  const popoverRef = useRef<HTMLDivElement>(null);
  const createInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (createOpen) {
      createInputRef.current?.focus();
    } else if (manageTarget) {
      renameInputRef.current?.focus();
    }
  }, [createOpen, manageTarget]);

  useEffect(() => {
    if (!createOpen && !manageTarget) return;
    const handleOutside = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setCreateOpen(false);
        setManageTarget(null);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCreateOpen(false);
        setManageTarget(null);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [createOpen, manageTarget]);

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
    <div className="relative" ref={popoverRef}>
      <div
        role="tablist"
        aria-label={t.projects.barAria}
        className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedProject === null}
          onClick={() => setSelectedProject(null)}
          className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] px-2.5 text-[var(--text-micro)] font-medium transition-colors ${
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
          return (
            <div key={group.name} className="inline-flex shrink-0 items-center">
              <button
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedProject(active ? null : group.name)}
                className={`inline-flex h-7 items-center gap-1.5 px-2.5 text-[var(--text-micro)] font-medium transition-colors ${
                  active
                    ? 'rounded-l-[var(--radius-pill)] bg-surface-hover text-ink-primary ring-1 ring-inset ring-line-strong'
                    : 'rounded-[var(--radius-pill)] border border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink-primary'
                }`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: color.dot }}
                  aria-hidden="true"
                />
                <span className="max-w-[120px] truncate">{group.name}</span>
                {group.active > 0 && (
                  <span className="tabular-nums text-[11px] opacity-65">{group.active}</span>
                )}
              </button>
              {active && (
                <button
                  type="button"
                  onClick={() => {
                    setCreateOpen(false);
                    setManageTarget(manageTarget === group.name ? null : group.name);
                    setRenameDraft(group.name);
                  }}
                  title={t.projects.manageAria}
                  aria-label={t.projects.manageAria}
                  className="inline-flex h-7 items-center justify-center rounded-r-[var(--radius-pill)] bg-surface-hover pl-1 pr-2 text-ink-muted ring-1 ring-inset ring-line-strong transition-colors hover:text-ink-primary"
                >
                  <Pencil className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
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
            className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] px-2.5 text-[var(--text-micro)] font-medium transition-colors ${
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
          type="button"
          onClick={() => {
            setManageTarget(null);
            setCreateOpen((prev) => !prev);
          }}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-pill)] border border-dashed border-line px-2.5 text-[var(--text-micro)] text-ink-muted transition-colors hover:border-line-strong hover:bg-surface hover:text-ink-primary"
        >
          <FolderPlus className="h-3 w-3" />
          <span>{t.projects.newButton}</span>
        </button>
      </div>

      {createOpen && (
        <form
          onSubmit={handleCreate}
          className="surface-floating animate-popover-enter absolute left-0 top-9 z-30 w-64 space-y-2.5 rounded-[var(--radius-card)] border border-line p-3 shadow-[var(--shadow-floating)]"
        >
          <div className="text-[var(--text-micro)] font-semibold text-ink-primary">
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
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setNewColorId(c.id)}
                  aria-label={c.id}
                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full transition-transform ${
                    newColorId === c.id
                      ? 'scale-110 ring-2 ring-ink-primary ring-offset-1 ring-offset-surface'
                      : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: c.dot }}
                >
                  {newColorId === c.id && <Check className="h-2.5 w-2.5 text-white" />}
                </button>
              ))}
            </div>
            <button
              type="submit"
              disabled={!newName.trim()}
              className="inline-flex h-7 items-center rounded-[var(--radius-control)] bg-accent px-2.5 text-[var(--text-micro)] font-medium text-accent-fg hover:bg-accent-hover disabled:opacity-40"
            >
              {t.projects.createSubmit}
            </button>
          </div>
        </form>
      )}

      {manageTarget && (
        <div className="surface-floating animate-popover-enter absolute left-0 top-9 z-30 w-64 space-y-2.5 rounded-[var(--radius-card)] border border-line p-3 shadow-[var(--shadow-floating)]">
          <form onSubmit={handleRenameSubmit} className="space-y-2">
            <div className="text-[var(--text-micro)] font-semibold text-ink-primary">
              {t.projects.manageTitle}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                ref={renameInputRef}
                type="text"
                value={renameDraft}
                onChange={(event) => setRenameDraft(event.target.value)}
                maxLength={48}
                className="h-8 min-w-0 flex-1 rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 text-[var(--text-caption)] text-ink-primary focus:border-line-strong focus:outline-none"
              />
              <button
                type="submit"
                disabled={!renameDraft.trim()}
                className="inline-flex h-8 shrink-0 items-center rounded-[var(--radius-control)] bg-accent px-2.5 text-[var(--text-micro)] font-medium text-accent-fg hover:bg-accent-hover disabled:opacity-40"
              >
                {t.projects.saveRename}
              </button>
            </div>
          </form>

          <div className="flex items-center justify-between border-t border-line/70 pt-2">
            <div className="flex items-center gap-1.5">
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
                    className={`inline-flex h-4 w-4 items-center justify-center rounded-full transition-transform ${
                      activeColor
                        ? 'scale-110 ring-2 ring-ink-primary ring-offset-1 ring-offset-surface'
                        : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: c.dot }}
                  />
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => handleDeleteGroup(manageTarget)}
              title={t.projects.removeHint}
              className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] px-2 text-[11px] text-ink-muted transition-colors hover:bg-overdue-bg hover:text-overdue-fg"
            >
              <Trash2 className="h-3 w-3" />
              <span>{t.projects.removeButton}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
