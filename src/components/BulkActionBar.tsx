import {
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronUp,
  Copy,
  CopyPlus,
  FileCode2,
  FolderInput,
  Layers,
  ListTree,
  MessageSquareText,
  Plus,
  Share2,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  compareNaturalNames,
  getProjectColor,
  normalizeProjectName,
  normalizeWorkItemName,
  UNASSIGNED_PROJECT_FILTER,
} from '@/domain/project';
import {
  type ScheduleTask,
  TASK_STATUSES,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { isIosNativeApp, showNativeActionSheet, triggerHaptic } from '@/native/capacitor';
import { useProjectStore } from '@/store/useProjectStore';
import { getStatusVisual } from './TaskStatusBadge';

export type BulkCopyFormat =
  | 'plain-l1'
  | 'plain-l12'
  | 'md-l1'
  | 'md-l12'
  | 'rich-plain'
  | 'markdown';

interface BulkActionBarProps {
  selectedCount: number;
  totalVisibleCount: number;
  allTasks: readonly ScheduleTask[];
  activeProjectFilter: string | null;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onBulkMove: (patch: UpdateTaskPatch) => void;
  onBulkSetStatus: (status: TaskStatus) => void;
  onBulkCopy: (format: BulkCopyFormat) => void;
  onBulkDuplicate: () => void;
  onBulkShare: () => void;
  onBulkDelete: () => void;
  onExit: () => void;
}

type FieldSelection = { kind: 'keep' } | { kind: 'clear' } | { kind: 'set'; value: string };
type OpenPopover = 'none' | 'copy' | 'status' | 'move';

const POPOVER_WIDTH = 312;
const COMPACT_MENU_WIDTH = 240;

export function BulkActionBar({
  selectedCount,
  totalVisibleCount,
  allTasks,
  activeProjectFilter,
  onSelectAll,
  onClearSelection,
  onBulkMove,
  onBulkSetStatus,
  onBulkCopy,
  onBulkDuplicate,
  onBulkShare,
  onBulkDelete,
  onExit,
}: BulkActionBarProps) {
  const { t } = useI18n();
  const savedProjects = useProjectStore((s) => s.savedProjects);
  const savedWorkItems = useProjectStore((s) => s.savedWorkItems);
  const createProject = useProjectStore((s) => s.createProject);
  const createWorkItem = useProjectStore((s) => s.createWorkItem);

  const [openMenu, setOpenMenu] = useState<OpenPopover>('none');
  const [projectChoice, setProjectChoice] = useState<FieldSelection>({ kind: 'keep' });
  const [workItemChoice, setWorkItemChoice] = useState<FieldSelection>({ kind: 'keep' });
  const [newProjectDraft, setNewProjectDraft] = useState('');
  const [newWorkItemDraft, setNewWorkItemDraft] = useState('');
  const [popoverPos, setPopoverPos] = useState<{ bottom: number; left: number; width: number }>({
    bottom: 80,
    left: 16,
    width: POPOVER_WIDTH,
  });

  const moveBtnRef = useRef<HTMLButtonElement>(null);
  const copyBtnRef = useRef<HTMLButtonElement>(null);
  const statusBtnRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const computePosFor = useCallback((kind: OpenPopover) => {
    const el =
      kind === 'move'
        ? moveBtnRef.current
        : kind === 'copy'
          ? copyBtnRef.current
          : kind === 'status'
            ? statusBtnRef.current
            : null;
    if (!el || typeof window === 'undefined') return;
    const width = kind === 'move' ? POPOVER_WIDTH : COMPACT_MENU_WIDTH;
    const effectiveWidth = Math.min(width, window.innerWidth - 24);
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(12, window.innerWidth - effectiveWidth - 12);
    const centered = rect.left + rect.width / 2 - effectiveWidth / 2;
    const left = Math.min(Math.max(12, centered), maxLeft);
    const bottom = Math.max(12, window.innerHeight - rect.top + 10);
    setPopoverPos({ bottom, left, width: effectiveWidth });
  }, []);

  useEffect(() => {
    if (selectedCount === 0 && openMenu !== 'none') {
      setOpenMenu('none');
    }
  }, [openMenu, selectedCount]);

  useEffect(() => {
    if (openMenu === 'none') return;
    computePosFor(openMenu);
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        popoverRef.current?.contains(target) ||
        moveBtnRef.current?.contains(target) ||
        copyBtnRef.current?.contains(target) ||
        statusBtnRef.current?.contains(target)
      ) {
        return;
      }
      setOpenMenu('none');
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpenMenu('none');
      }
    };
    const handleResize = () => computePosFor(openMenu);
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', handleResize);
    };
  }, [computePosFor, openMenu]);

  const { projectNames, colorMap } = useMemo(() => {
    const seen = new Map<string, string>();
    const colors = new Map<string, string>();
    for (const p of savedProjects) {
      seen.set(p.name.toLowerCase(), p.name);
      if (p.colorId) colors.set(p.name.toLowerCase(), p.colorId);
    }
    for (const task of allTasks) {
      const p = normalizeProjectName(task.project);
      if (p && !seen.has(p.toLowerCase())) {
        seen.set(p.toLowerCase(), p);
      }
    }
    return {
      projectNames: [...seen.values()].sort(compareNaturalNames),
      colorMap: colors,
    };
  }, [allTasks, savedProjects]);

  const scopeProjectForWorkItems = useMemo(() => {
    if (projectChoice.kind === 'set') return projectChoice.value;
    if (projectChoice.kind === 'clear') return undefined;
    if (activeProjectFilter && activeProjectFilter !== UNASSIGNED_PROJECT_FILTER) {
      return activeProjectFilter;
    }
    return undefined;
  }, [activeProjectFilter, projectChoice]);

  const workItemNames = useMemo(() => {
    const normProj = normalizeProjectName(scopeProjectForWorkItems)?.toLowerCase() ?? null;
    const seen = new Map<string, string>();
    for (const item of savedWorkItems) {
      const itemProj = normalizeProjectName(item.project)?.toLowerCase() ?? null;
      if (normProj && itemProj !== normProj) continue;
      if (!seen.has(item.name.toLowerCase())) {
        seen.set(item.name.toLowerCase(), item.name);
      }
    }
    for (const task of allTasks) {
      const wi = normalizeWorkItemName(task.workItem);
      if (!wi) continue;
      if (normProj) {
        const taskProj = normalizeProjectName(task.project)?.toLowerCase() ?? null;
        if (taskProj !== normProj) continue;
      }
      if (!seen.has(wi.toLowerCase())) {
        seen.set(wi.toLowerCase(), wi);
      }
    }
    if (workItemChoice.kind === 'set' && !seen.has(workItemChoice.value.toLowerCase())) {
      seen.set(workItemChoice.value.toLowerCase(), workItemChoice.value);
    }
    return [...seen.values()].sort(compareNaturalNames);
  }, [allTasks, savedWorkItems, scopeProjectForWorkItems, workItemChoice]);

  const canApply = projectChoice.kind !== 'keep' || workItemChoice.kind !== 'keep';

  const handleOpenMove = () => {
    if (openMenu === 'move') {
      setOpenMenu('none');
      return;
    }
    setProjectChoice({ kind: 'keep' });
    setWorkItemChoice({ kind: 'keep' });
    setNewProjectDraft('');
    setNewWorkItemDraft('');
    computePosFor('move');
    setOpenMenu('move');
  };

  const handleToggleCopyMenu = () => {
    if (isIosNativeApp()) {
      triggerHaptic('selection');
      const copyOptions: Array<{ format: BulkCopyFormat; title: string }> = [
        { format: 'plain-l1', title: t.contextMenu.copyLevel1Plain },
        { format: 'plain-l12', title: t.contextMenu.copyLevel12Plain },
        { format: 'md-l1', title: `${t.contextMenu.copyCheckboxLevel1} (- [ ])` },
        { format: 'md-l12', title: t.contextMenu.copyCheckboxLevel12 },
        { format: 'rich-plain', title: t.contextMenu.copyRichPlainText },
        { format: 'markdown', title: t.contextMenu.copyCompactMarkdown },
      ];
      void showNativeActionSheet({
        title: t.contextMenu.copySelectedMenuLabel(selectedCount),
        options: [
          ...copyOptions.map((o) => ({ title: o.title })),
          { title: t.confirm.cancel, style: 'cancel' as const },
        ],
      }).then((idx) => {
        if (idx !== null && copyOptions[idx]) {
          triggerHaptic('success');
          onBulkCopy(copyOptions[idx].format);
        }
      });
      return;
    }
    if (openMenu === 'copy') {
      setOpenMenu('none');
      return;
    }
    computePosFor('copy');
    setOpenMenu('copy');
  };

  const handleToggleStatusMenu = () => {
    if (isIosNativeApp()) {
      triggerHaptic('selection');
      void showNativeActionSheet({
        title: t.bulk.statusButton,
        options: [
          ...TASK_STATUSES.map((st) => ({ title: t.status[st] })),
          { title: t.confirm.cancel, style: 'cancel' as const },
        ],
      }).then((idx) => {
        if (idx !== null && TASK_STATUSES[idx]) {
          triggerHaptic('success');
          onBulkSetStatus(TASK_STATUSES[idx]);
        }
      });
      return;
    }
    if (openMenu === 'status') {
      setOpenMenu('none');
      return;
    }
    computePosFor('status');
    setOpenMenu('status');
  };

  const handleCreateProject = (event: FormEvent) => {
    event.preventDefault();
    const created = createProject(newProjectDraft);
    if (!created) return;
    setProjectChoice({ kind: 'set', value: created });
    setNewProjectDraft('');
  };

  const handleCreateWorkItem = (event: FormEvent) => {
    event.preventDefault();
    const created = createWorkItem(newWorkItemDraft, scopeProjectForWorkItems);
    if (!created) return;
    setWorkItemChoice({ kind: 'set', value: created });
    setNewWorkItemDraft('');
  };

  const handleApplyMove = () => {
    if (!canApply || selectedCount === 0) return;
    const patch: UpdateTaskPatch = {};
    if (projectChoice.kind === 'clear') {
      patch.project = null;
    } else if (projectChoice.kind === 'set') {
      patch.project = projectChoice.value;
    }
    if (workItemChoice.kind === 'clear') {
      patch.workItem = null;
    } else if (workItemChoice.kind === 'set') {
      patch.workItem = workItemChoice.value;
    }
    onBulkMove(patch);
    setOpenMenu('none');
  };

  const allSelected = totalVisibleCount > 0 && selectedCount >= totalVisibleCount;

  return (
    <>
      <section
        data-no-marquee="true"
        aria-label={t.bulk.toggleSelect}
        className={`animate-popover-enter fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-40 flex w-[calc(100vw-1.5rem)] max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 rounded-[22px] px-2.5 py-2 sm:w-auto sm:flex-nowrap sm:gap-2 sm:rounded-[var(--radius-pill)] sm:px-3 ${
          isIosNativeApp()
            ? 'ios-liquid-glass'
            : 'surface-floating border border-line-strong shadow-[var(--shadow-floating)]'
        }`}
      >
        <span className="shrink-0 whitespace-nowrap pl-1 text-[var(--text-caption)] font-medium text-ink-primary tabular-nums">
          {selectedCount > 0 ? t.bulk.selectedCount(selectedCount) : t.bulk.pickHint}
        </span>

        {totalVisibleCount > 0 && (
          <button
            type="button"
            onClick={allSelected ? onClearSelection : onSelectAll}
            className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-pill)] px-2.5 text-[var(--text-micro)] font-medium text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary"
          >
            {allSelected ? t.bulk.clearSelection : t.bulk.selectAll}
          </button>
        )}

        <button
          type="button"
          disabled={selectedCount === 0}
          onClick={onBulkShare}
          title={t.contextMenu.shareSelected(selectedCount)}
          className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] border border-line bg-surface px-2.5 text-[var(--text-micro)] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover disabled:opacity-35"
        >
          <Share2 className="h-3.5 w-3.5 shrink-0" />
          <span>{t.contextMenu.bulkShareButton}</span>
        </button>

        <button
          ref={copyBtnRef}
          type="button"
          disabled={selectedCount === 0}
          aria-haspopup="menu"
          aria-expanded={openMenu === 'copy'}
          onClick={handleToggleCopyMenu}
          title={t.contextMenu.copySelectedMenuLabel(selectedCount)}
          className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] border px-2.5 text-[var(--text-micro)] font-medium transition-colors disabled:opacity-35 ${
            openMenu === 'copy'
              ? 'border-ink-primary bg-ink-primary text-canvas'
              : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink-primary'
          }`}
        >
          <Copy className="h-3.5 w-3.5 shrink-0" />
          <span>{t.contextMenu.bulkCopyButton}</span>
          <ChevronUp className="h-3 w-3 shrink-0 opacity-65" />
        </button>

        <button
          ref={statusBtnRef}
          type="button"
          disabled={selectedCount === 0}
          aria-haspopup="menu"
          aria-expanded={openMenu === 'status'}
          onClick={handleToggleStatusMenu}
          title={t.bulk.statusButton}
          className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] border px-2.5 text-[var(--text-micro)] font-medium transition-colors disabled:opacity-35 ${
            openMenu === 'status'
              ? 'border-ink-primary bg-ink-primary text-canvas'
              : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink-primary'
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{t.bulk.statusButton}</span>
          <ChevronUp className="h-3 w-3 shrink-0 opacity-65" />
        </button>

        <button
          type="button"
          disabled={selectedCount === 0}
          onClick={onBulkDuplicate}
          title={t.contextMenu.duplicateSelected(selectedCount)}
          className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] border border-line bg-surface px-2.5 text-[var(--text-micro)] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary disabled:opacity-35"
        >
          <CopyPlus className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">{t.contextMenu.bulkDuplicateButton}</span>
        </button>

        <button
          ref={moveBtnRef}
          type="button"
          disabled={selectedCount === 0}
          onClick={handleOpenMove}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] bg-accent px-3 text-[var(--text-micro)] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-35"
        >
          <FolderInput className="h-3.5 w-3.5 shrink-0" />
          <span>{t.bulk.moveButton}</span>
        </button>

        <button
          type="button"
          disabled={selectedCount === 0}
          onClick={onBulkDelete}
          title={`${t.bulk.deleteButton} (⌫)`}
          aria-label={t.bulk.deleteButton}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-pill)] text-ink-muted transition-colors hover:bg-overdue-bg hover:text-overdue-fg disabled:opacity-35"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onExit}
          title={`${t.bulk.doneButton} (Esc)`}
          aria-label={t.bulk.doneButton}
          className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[var(--text-micro)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
        >
          <X className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">{t.bulk.doneButton}</span>
        </button>
      </section>

      {openMenu === 'copy' &&
        createPortal(
          <div
            ref={popoverRef}
            role="menu"
            style={{
              bottom: popoverPos.bottom,
              left: popoverPos.left,
              width: popoverPos.width,
            }}
            className="surface-floating animate-popover-enter fixed z-50 rounded-[var(--radius-card)] border border-line p-1.5 shadow-[var(--shadow-floating)]"
          >
            {(
              [
                {
                  format: 'plain-l1',
                  label: t.contextMenu.copyLevel1Plain,
                  icon: <Type className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />,
                },
                {
                  format: 'plain-l12',
                  label: t.contextMenu.copyLevel12Plain,
                  icon: <ListTree className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />,
                },
                {
                  format: 'md-l1',
                  label: `${t.contextMenu.copyCheckboxLevel1} (- [ ])`,
                  icon: <CheckSquare className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />,
                },
                {
                  format: 'md-l12',
                  label: t.contextMenu.copyCheckboxLevel12,
                  icon: <CheckSquare className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />,
                },
              ] as Array<{ format: BulkCopyFormat; label: string; icon: React.ReactNode }>
            ).map((opt) => (
              <button
                key={opt.format}
                type="button"
                role="menuitem"
                onClick={() => {
                  onBulkCopy(opt.format);
                  setOpenMenu('none');
                }}
                className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover sm:py-1.5"
              >
                {opt.icon}
                <span className="truncate">{opt.label}</span>
              </button>
            ))}
            <div className="my-1 border-t border-line/70" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onBulkCopy('rich-plain');
                setOpenMenu('none');
              }}
              className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover sm:py-1.5"
            >
              <MessageSquareText className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
              <span className="truncate">{t.contextMenu.copyRichPlainText}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onBulkCopy('markdown');
                setOpenMenu('none');
              }}
              className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover sm:py-1.5"
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
              <span className="truncate">{t.contextMenu.copyCompactMarkdown}</span>
            </button>
          </div>,
          document.body,
        )}

      {openMenu === 'status' &&
        createPortal(
          <div
            ref={popoverRef}
            role="menu"
            style={{
              bottom: popoverPos.bottom,
              left: popoverPos.left,
              width: popoverPos.width,
            }}
            className="surface-floating animate-popover-enter fixed z-50 rounded-[var(--radius-card)] border border-line p-1.5 shadow-[var(--shadow-floating)]"
          >
            {TASK_STATUSES.map((status) => {
              const visual = getStatusVisual(status);
              return (
                <button
                  key={status}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onBulkSetStatus(status);
                    setOpenMenu('none');
                  }}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover sm:py-1.5"
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${visual.dotClass}`} />
                  <span className="truncate">{t.status[status]}</span>
                </button>
              );
            })}
          </div>,
          document.body,
        )}

      {openMenu === 'move' &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              bottom: popoverPos.bottom,
              left: popoverPos.left,
              width: popoverPos.width,
            }}
            className="surface-floating animate-popover-enter fixed z-50 space-y-3 rounded-[var(--radius-card)] border border-line p-3.5 shadow-[var(--shadow-floating)]"
          >
            <div className="text-[var(--text-caption)] font-semibold text-ink-primary">
              {t.bulk.moveTitle(selectedCount)}
            </div>

            {/* Target Project Group */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-muted">
                {t.workItems.projectSectionLabel}
              </div>
              <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => setProjectChoice({ kind: 'keep' })}
                  className={`inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[11px] transition-colors ${
                    projectChoice.kind === 'keep'
                      ? 'bg-ink-primary font-medium text-canvas'
                      : 'border border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
                  }`}
                >
                  {t.bulk.keepUnchanged}
                </button>
                <button
                  type="button"
                  onClick={() => setProjectChoice({ kind: 'clear' })}
                  className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[11px] transition-colors ${
                    projectChoice.kind === 'clear'
                      ? 'bg-ink-primary font-medium text-canvas'
                      : 'border border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
                  }`}
                >
                  <X className="h-2.5 w-2.5 shrink-0" />
                  <span>{t.projects.noProject}</span>
                </button>
                {projectNames.map((name) => {
                  const color = getProjectColor(name, colorMap.get(name.toLowerCase()));
                  const active =
                    projectChoice.kind === 'set' &&
                    projectChoice.value.toLowerCase() === name.toLowerCase();
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setProjectChoice({ kind: 'set', value: name })}
                      className={`inline-flex h-6 max-w-[136px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[11px] font-medium transition-colors ${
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

            {/* Target Work Item */}
            <div className="space-y-1.5 border-t border-line/70 pt-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-muted">
                {t.workItems.workItemSectionLabel}
              </div>
              <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => setWorkItemChoice({ kind: 'keep' })}
                  className={`inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[11px] transition-colors ${
                    workItemChoice.kind === 'keep'
                      ? 'bg-ink-primary font-medium text-canvas'
                      : 'border border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
                  }`}
                >
                  {t.bulk.keepUnchanged}
                </button>
                <button
                  type="button"
                  onClick={() => setWorkItemChoice({ kind: 'clear' })}
                  className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[11px] transition-colors ${
                    workItemChoice.kind === 'clear'
                      ? 'bg-ink-primary font-medium text-canvas'
                      : 'border border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
                  }`}
                >
                  <X className="h-2.5 w-2.5 shrink-0" />
                  <span>{t.workItems.noWorkItemShort}</span>
                </button>
                {workItemNames.map((name) => {
                  const active =
                    workItemChoice.kind === 'set' &&
                    workItemChoice.value.toLowerCase() === name.toLowerCase();
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setWorkItemChoice({ kind: 'set', value: name })}
                      className={`inline-flex h-6 max-w-[144px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[11px] font-medium transition-colors ${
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

            <div className="flex items-center justify-end gap-1.5 border-t border-line/70 pt-2.5">
              <button
                type="button"
                onClick={() => setOpenMenu('none')}
                className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-control)] px-2.5 text-[var(--text-micro)] text-ink-secondary hover:bg-surface-hover hover:text-ink-primary"
              >
                {t.confirm.cancel}
              </button>
              <button
                type="button"
                disabled={!canApply}
                onClick={handleApplyMove}
                className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-control)] bg-accent px-3 text-[var(--text-micro)] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-35"
              >
                {t.bulk.applyMove(selectedCount)}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
