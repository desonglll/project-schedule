import { Check, Layers, Plus, X } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { compareNaturalNames, normalizeProjectName, normalizeWorkItemName } from '@/domain/project';
import { useI18n } from '@/i18n/useI18n';
import { isIosNativeApp, showNativeActionSheet, triggerHaptic } from '@/native/capacitor';
import { useProjectStore } from '@/store/useProjectStore';
import { useTaskStore } from '@/store/useTaskStore';

interface WorkItemPickerProps {
  project: string | undefined;
  value: string | undefined;
  onChange: (nextWorkItem: string | undefined) => void;
  align?: 'left' | 'right';
  size?: 'composer' | 'detail';
}

const PICKER_WIDTH = 236;
const ESTIMATED_PICKER_HEIGHT = 240;

export function WorkItemPicker({
  project,
  value,
  onChange,
  align = 'right',
  size = 'composer',
}: WorkItemPickerProps) {
  const { t } = useI18n();
  const tasks = useTaskStore((s) => s.tasks);
  const savedWorkItems = useProjectStore((s) => s.savedWorkItems);
  const createWorkItem = useProjectStore((s) => s.createWorkItem);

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

  const workItemNames = useMemo(() => {
    const normProj = normalizeProjectName(project)?.toLowerCase() ?? null;
    const seen = new Map<string, string>();
    for (const item of savedWorkItems) {
      const itemProj = normalizeProjectName(item.project)?.toLowerCase() ?? null;
      if (normProj && itemProj && itemProj !== normProj) continue;
      if (normProj && !itemProj) continue;
      const key = item.name.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, item.name);
      }
    }
    for (const task of tasks) {
      const wi = normalizeWorkItemName(task.workItem);
      if (!wi) continue;
      if (normProj) {
        const taskProj = normalizeProjectName(task.project)?.toLowerCase() ?? null;
        if (taskProj !== normProj) continue;
      }
      const key = wi.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, wi);
      }
    }
    if (value) {
      const key = value.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, value);
      }
    }
    return [...seen.values()].sort(compareNaturalNames);
  }, [project, savedWorkItems, tasks, value]);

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

  const handleCreateSubmit = (event: FormEvent) => {
    event.preventDefault();
    const created = createWorkItem(draftName, project);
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
              { title: !value ? `✓ ${t.workItems.noWorkItem}` : t.workItems.noWorkItem },
              ...workItemNames.map((name) => ({
                title: value?.toLowerCase() === name.toLowerCase() ? `✓ ${name}` : name,
              })),
              { title: `+ ${t.workItems.newButton}` },
              { title: t.confirm.cancel, style: 'cancel' as const },
            ];
            void showNativeActionSheet({
              title: t.workItems.pickerTitle,
              options,
            }).then((idx) => {
              if (idx === null) return;
              if (idx === 0) {
                triggerHaptic('light');
                onChange(undefined);
              } else if (idx <= workItemNames.length) {
                const chosen = workItemNames[idx - 1];
                if (chosen) {
                  triggerHaptic('light');
                  onChange(chosen);
                }
              } else if (idx === workItemNames.length + 1) {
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
        title={t.workItems.pickerTitle}
        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] transition-colors active:scale-[0.97] ${
          size === 'detail'
            ? 'h-7 border border-line bg-surface px-2 text-[var(--text-micro)] hover:border-line-strong'
            : 'h-8 px-2 text-[var(--text-caption)] hover:bg-surface-hover'
        } ${value ? 'font-medium text-ink-primary' : 'text-ink-muted hover:text-ink-primary'}`}
      >
        <Layers className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
        <span className="max-w-[104px] truncate">{value ?? t.workItems.noWorkItemShort}</span>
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
                <span className="flex min-w-0 items-center gap-2">
                  <X className="h-3 w-3 shrink-0 text-ink-muted" />
                  <span className="truncate">{t.workItems.noWorkItem}</span>
                </span>
                {!value && <Check className="h-3 w-3 shrink-0 text-ink-primary" />}
              </button>

              {workItemNames.map((name) => {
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
                      <Layers className="h-3 w-3 shrink-0 text-ink-muted" />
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
                placeholder={t.workItems.newPlaceholder}
                maxLength={60}
                className="h-7 min-w-0 flex-1 rounded-[6px] border border-line bg-surface-subtle px-2 text-[12px] text-ink-primary placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draftName.trim()}
                aria-label={t.workItems.createAria}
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
