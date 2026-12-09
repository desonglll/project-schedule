import { Check, Folder, Plus, X } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { compareNaturalNames, getProjectColor } from '@/domain/project';
import { useI18n } from '@/i18n/useI18n';
import { isIosNativeApp, showNativeActionSheet, triggerHaptic } from '@/native/capacitor';
import { useProjectStore } from '@/store/useProjectStore';
import { useTaskStore } from '@/store/useTaskStore';

interface ProjectPickerProps {
  value: string | undefined;
  onChange: (nextProject: string | undefined) => void;
  align?: 'left' | 'right';
  size?: 'composer' | 'detail';
}

const PICKER_WIDTH = 224;
const ESTIMATED_PICKER_HEIGHT = 240;

export function ProjectPicker({
  value,
  onChange,
  align = 'right',
  size = 'composer',
}: ProjectPickerProps) {
  const { t } = useI18n();
  const tasks = useTaskStore((s) => s.tasks);
  const savedProjects = useProjectStore((s) => s.savedProjects);
  const createProject = useProjectStore((s) => s.createProject);

  const [open, setOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const computePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const preferredLeft = align === 'right' ? rect.right - PICKER_WIDTH : rect.left;
    const maxLeft = Math.max(12, window.innerWidth - PICKER_WIDTH - 12);
    const left = Math.min(Math.max(12, preferredLeft), maxLeft);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top =
      spaceBelow >= 160
        ? rect.bottom + 6
        : Math.max(12, rect.top - Math.min(ESTIMATED_PICKER_HEIGHT, rect.top - 12) - 6);
    setMenuPos({ top, left });
  }, [align]);

  const projectNames = useMemo(() => {
    const seen = new Map<string, string>();
    for (const item of savedProjects) {
      seen.set(item.name.toLowerCase(), item.name);
    }
    for (const task of tasks) {
      if (task.project?.trim()) {
        const key = task.project.trim().toLowerCase();
        if (!seen.has(key)) {
          seen.set(key, task.project.trim());
        }
      }
    }
    return [...seen.values()].sort(compareNaturalNames);
  }, [savedProjects, tasks]);

  const colorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of savedProjects) {
      if (p.colorId) map.set(p.name.toLowerCase(), p.colorId);
    }
    return map;
  }, [savedProjects]);

  useEffect(() => {
    if (!open) return;
    computePos();
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', computePos);
    window.addEventListener('scroll', computePos, true);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', computePos);
      window.removeEventListener('scroll', computePos, true);
    };
  }, [open, computePos]);

  const activeColor = value ? getProjectColor(value, colorMap.get(value.toLowerCase())) : null;

  const handleCreateSubmit = (event: FormEvent) => {
    event.preventDefault();
    const created = createProject(draftName);
    if (!created) return;
    onChange(created);
    setDraftName('');
    setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          if (isIosNativeApp()) {
            triggerHaptic('selection');
            const options = [
              { title: !value ? `✓ ${t.projects.noProject}` : t.projects.noProject },
              ...projectNames.map((name) => ({
                title: value?.toLowerCase() === name.toLowerCase() ? `✓ ${name}` : name,
              })),
              { title: `+ ${t.projects.newButton}` },
              { title: t.confirm.cancel, style: 'cancel' as const },
            ];
            void showNativeActionSheet({
              title: t.projects.assignTitle,
              options,
            }).then((idx) => {
              if (idx === null) return;
              if (idx === 0) {
                triggerHaptic('light');
                onChange(undefined);
              } else if (idx <= projectNames.length) {
                const chosen = projectNames[idx - 1];
                if (chosen) {
                  triggerHaptic('light');
                  onChange(chosen);
                }
              } else if (idx === projectNames.length + 1) {
                computePos();
                setOpen(true);
              }
            });
            return;
          }
          if (!open) computePos();
          setOpen((prev) => !prev);
        }}
        aria-expanded={open}
        aria-haspopup="listbox"
        title={t.projects.assignTitle}
        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] transition-colors active:scale-[0.97] ${
          size === 'detail'
            ? 'h-7 border border-line bg-surface px-2 text-[var(--text-micro)] hover:border-line-strong'
            : 'h-8 px-2 text-[var(--text-caption)] hover:bg-surface-hover'
        } ${value ? 'font-medium text-ink-primary' : 'text-ink-muted hover:text-ink-primary'}`}
      >
        {activeColor ? (
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: activeColor.dot }}
            aria-hidden="true"
          />
        ) : (
          <Folder className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="max-w-[96px] truncate">{value ?? t.projects.noProjectShort}</span>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={{ top: menuPos.top, left: menuPos.left, width: PICKER_WIDTH }}
            className="surface-floating animate-popover-enter fixed z-50 rounded-[var(--radius-card)] border border-line p-1.5 shadow-[var(--shadow-floating)]"
          >
            <div className="max-h-48 space-y-0.5 overflow-y-auto">
              <button
                type="button"
                onClick={() => {
                  onChange(undefined);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] transition-colors ${
                  !value
                    ? 'bg-surface-hover font-medium text-ink-primary'
                    : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
                }`}
              >
                <span className="flex items-center gap-2">
                  <X className="h-3 w-3 shrink-0 text-ink-muted" />
                  <span>{t.projects.noProject}</span>
                </span>
                {!value && <Check className="h-3 w-3 shrink-0 text-ink-primary" />}
              </button>

              {projectNames.map((name) => {
                const color = getProjectColor(name, colorMap.get(name.toLowerCase()));
                const active = value?.toLowerCase() === name.toLowerCase();
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      onChange(name);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] transition-colors ${
                      active
                        ? 'bg-surface-hover font-medium text-ink-primary'
                        : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: color.dot }}
                      />
                      <span className="truncate">{name}</span>
                    </span>
                    {active && <Check className="h-3 w-3 shrink-0 text-ink-primary" />}
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={handleCreateSubmit}
              className="mt-1.5 flex items-center gap-1 border-t border-line/70 pt-1.5"
            >
              <input
                type="text"
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                placeholder={t.projects.newPlaceholder}
                maxLength={48}
                className="h-7 min-w-0 flex-1 rounded-[6px] border border-line bg-surface-subtle px-2 text-[12px] text-ink-primary placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draftName.trim()}
                aria-label={t.projects.createAria}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-accent text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-35"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>,
          document.body,
        )}
    </>
  );
}
