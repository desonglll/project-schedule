import {
  AlertTriangle,
  ArrowUpToLine,
  CheckSquare,
  ChevronDown,
  Eye,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Share2,
  Trash2,
} from 'lucide-react';
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isTaskCompleted, isTaskQueued, type ScheduleTask, type TaskStatus } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import {
  isIosNativeApp,
  type NativeActionSheetOption,
  showNativeActionSheet,
  triggerHaptic,
} from '@/native/capacitor';
import { copyTaskTitleAction, openShareModalForTask } from '@/utils/entityCopyActions';

interface TaskRowMenuProps {
  task: ScheduleTask;
  expanded: boolean;
  onToggleExpand: () => void;
  onToggleInProgress: () => void;
  onSetStatus: (status: TaskStatus) => void;
  onEditTitle: () => void;
  onJumpToFront: () => void;
  onReleaseFromQueue: () => void;
  onDelete: () => void;
  onOpenChange?: (open: boolean) => void;
}

const MENU_WIDTH = 240;
const MENU_ESTIMATED_HEIGHT = 320;
const VIEWPORT_MARGIN = 12;

export function TaskRowMenu({
  task,
  expanded,
  onToggleExpand,
  onToggleInProgress,
  onSetStatus,
  onEditTitle,
  onJumpToFront,
  onReleaseFromQueue,
  onDelete,
  onOpenChange,
}: TaskRowMenuProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const setMenuOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setOpen((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        onOpenChange?.(resolved);
        return resolved;
      });
    },
    [onOpenChange],
  );

  const handleTriggerClick = () => {
    if (!isIosNativeApp()) {
      setMenuOpen((prev) => !prev);
      return;
    }
    triggerHaptic('selection');
    const completed = isTaskCompleted(task);
    const queued = isTaskQueued(task);
    const entries: Array<{ option: NativeActionSheetOption; action?: () => void }> = [];

    if (!completed) {
      entries.push({
        option: { title: t.shortcuts.toggleProgress },
        action: onToggleInProgress,
      });
      entries.push({
        option: { title: task.status === 'blocked' ? t.status.todo : t.status.blocked },
        action: () => onSetStatus(task.status === 'blocked' ? 'todo' : 'blocked'),
      });
      entries.push({
        option: { title: task.status === 'in_review' ? t.status.todo : t.status.in_review },
        action: () => onSetStatus(task.status === 'in_review' ? 'todo' : 'in_review'),
      });
      entries.push({
        option: { title: queued ? t.queueMenu.release : t.row.jump },
        action: queued ? onReleaseFromQueue : onJumpToFront,
      });
      entries.push({
        option: { title: t.shortcuts.renameTask },
        action: onEditTitle,
      });
    }

    entries.push({
      option: { title: expanded ? t.row.collapseDetailsAria : t.row.expandDetailsAria },
      action: onToggleExpand,
    });
    entries.push({
      option: { title: t.contextMenu.shareTask },
      action: () => openShareModalForTask(task),
    });
    entries.push({
      option: { title: t.contextMenu.copyCheckboxLevel12 },
      action: () => void copyTaskTitleAction(task, 'md-l12'),
    });
    entries.push({
      option: { title: t.shortcuts.deleteTask, style: 'destructive' },
      action: () => {
        triggerHaptic('warning');
        onDelete();
      },
    });
    entries.push({
      option: { title: t.confirm.cancel, style: 'cancel' },
    });

    void showNativeActionSheet({
      title: task.title,
      options: entries.map((e) => e.option),
    }).then((idx) => {
      if (idx !== null && entries[idx]?.action) {
        entries[idx].action?.();
      }
    });
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleTriggerClick}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${task.title} — ${t.header.dataMenuAria}`}
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] transition-colors active:scale-[0.95] md:h-6 md:w-6 ${
          open
            ? 'bg-surface-hover text-ink-primary'
            : 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
        }`}
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </button>

      {open && (
        <TaskRowMenuPopover
          task={task}
          expanded={expanded}
          triggerRef={triggerRef}
          onToggleExpand={onToggleExpand}
          onToggleInProgress={onToggleInProgress}
          onSetStatus={onSetStatus}
          onEditTitle={onEditTitle}
          onJumpToFront={onJumpToFront}
          onReleaseFromQueue={onReleaseFromQueue}
          onDelete={onDelete}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </>
  );
}

interface TaskRowMenuPopoverProps {
  task: ScheduleTask;
  expanded: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onToggleExpand: () => void;
  onToggleInProgress: () => void;
  onSetStatus: (status: TaskStatus) => void;
  onEditTitle: () => void;
  onJumpToFront: () => void;
  onReleaseFromQueue: () => void;
  onDelete: () => void;
  onClose: () => void;
}

function TaskRowMenuPopover({
  task,
  expanded,
  triggerRef,
  onToggleExpand,
  onToggleInProgress,
  onSetStatus,
  onEditTitle,
  onJumpToFront,
  onReleaseFromQueue,
  onDelete,
  onClose,
}: TaskRowMenuPopoverProps) {
  const { t } = useI18n();
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const completed = isTaskCompleted(task);
  const queued = isTaskQueued(task);
  const inProgress = task.status === 'in_progress';

  const updatePosition = useCallback(() => {
    const mobile = window.innerWidth < 640;
    setIsMobile(mobile);
    if (mobile) {
      setCoords({ top: 0, left: 0 });
      return;
    }
    const trigger = triggerRef.current;
    if (!trigger) {
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const menuHeight = menuRef.current?.offsetHeight || MENU_ESTIMATED_HEIGHT;
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
    const top =
      spaceBelow >= menuHeight
        ? rect.bottom + 6
        : Math.max(VIEWPORT_MARGIN, rect.top - menuHeight - 6);
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - VIEWPORT_MARGIN),
    );
    setCoords({ top, left });
  }, [triggerRef]);

  useLayoutEffect(() => {
    updatePosition();
  }, [updatePosition]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [onClose, triggerRef, updatePosition]);

  if (!coords) {
    return null;
  }

  const run = (action: () => void) => {
    onClose();
    action();
  };

  const itemClass =
    'flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-body)] text-ink-primary transition-colors hover:bg-surface-hover sm:py-1.5 sm:text-[var(--text-caption)]';

  const items = (
    <>
      {!completed && (
        <button
          type="button"
          role="menuitem"
          onClick={() => run(onToggleInProgress)}
          className={itemClass}
        >
          <span className="flex min-w-0 items-center gap-2">
            {inProgress ? (
              <Pause className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
            ) : (
              <Play className="h-3.5 w-3.5 shrink-0 text-progress-fg" />
            )}
            <span className="truncate">{t.shortcuts.toggleProgress}</span>
          </span>
          <kbd className="hidden shrink-0 font-mono text-[var(--text-micro)] text-ink-muted sm:inline">
            S
          </kbd>
        </button>
      )}

      {!completed && (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(() => onSetStatus(task.status === 'blocked' ? 'todo' : 'blocked'))}
            className={itemClass}
          >
            <span className="flex min-w-0 items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-blocked-fg" />
              <span className="truncate">
                {task.status === 'blocked' ? t.status.todo : t.status.blocked}
              </span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() =>
              run(() => onSetStatus(task.status === 'in_review' ? 'todo' : 'in_review'))
            }
            className={itemClass}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Eye className="h-3.5 w-3.5 shrink-0 text-review-fg" />
              <span className="truncate">
                {task.status === 'in_review' ? t.status.todo : t.status.in_review}
              </span>
            </span>
          </button>
        </>
      )}

      {!completed && (
        <button
          type="button"
          role="menuitem"
          onClick={() => run(queued ? onReleaseFromQueue : onJumpToFront)}
          className={itemClass}
        >
          <span className="flex min-w-0 items-center gap-2">
            {queued ? (
              <RotateCcw className="h-3.5 w-3.5 shrink-0 text-queue-fg" />
            ) : (
              <ArrowUpToLine className="h-3.5 w-3.5 shrink-0 text-queue-fg" />
            )}
            <span className="truncate">{queued ? t.queueMenu.release : t.row.jump}</span>
          </span>
          <kbd className="hidden shrink-0 font-mono text-[var(--text-micro)] text-ink-muted sm:inline">
            P
          </kbd>
        </button>
      )}

      {!completed && (
        <button
          type="button"
          role="menuitem"
          onClick={() => run(onEditTitle)}
          className={itemClass}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Pencil className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
            <span className="truncate">{t.shortcuts.renameTask}</span>
          </span>
          <kbd className="hidden shrink-0 font-mono text-[var(--text-micro)] text-ink-muted sm:inline">
            E
          </kbd>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        onClick={() => run(onToggleExpand)}
        className={itemClass}
      >
        <span className="flex min-w-0 items-center gap-2">
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-ink-secondary transition-transform ${expanded ? 'rotate-180' : ''}`}
          />
          <span className="truncate">
            {expanded ? t.row.collapseDetailsAria : t.row.expandDetailsAria}
          </span>
        </span>
        <kbd className="hidden shrink-0 font-mono text-[var(--text-micro)] text-ink-muted sm:inline">
          ↵
        </kbd>
      </button>

      <div className="my-1 border-t border-line/70" />

      <button
        type="button"
        role="menuitem"
        onClick={() => run(() => openShareModalForTask(task))}
        className={itemClass}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Share2 className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
          <span className="truncate">{t.contextMenu.shareTask}</span>
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => run(() => void copyTaskTitleAction(task, 'md-l12'))}
        className={itemClass}
      >
        <span className="flex min-w-0 items-center gap-2">
          <CheckSquare className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
          <span className="truncate">{t.contextMenu.copyCheckboxLevel12}</span>
        </span>
      </button>

      <div className="my-1 border-t border-line/70" />

      <button
        type="button"
        role="menuitem"
        onClick={() => run(onDelete)}
        className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[var(--text-body)] text-overdue-fg transition-colors hover:bg-overdue-bg sm:py-1.5 sm:text-[var(--text-caption)]"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Trash2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t.shortcuts.deleteTask}</span>
        </span>
        <kbd className="hidden shrink-0 font-mono text-[var(--text-micro)] opacity-70 sm:inline">
          ⌫
        </kbd>
      </button>
    </>
  );

  if (isMobile) {
    return createPortal(
      <div className="fixed inset-0 z-50 flex items-end">
        <button
          type="button"
          aria-label={t.queueMenu.closeAria}
          onClick={onClose}
          className="animate-scrim-enter fixed inset-0 bg-black/40 backdrop-blur-[2px]"
        />
        <div
          ref={menuRef}
          role="menu"
          className="surface-floating animate-sheet-enter relative z-10 w-full rounded-t-[20px] border-t border-line p-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-floating)]"
        >
          <div className="mx-auto mb-2.5 h-1 w-9 rounded-full bg-line-strong" />
          {items}
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      style={{ top: coords.top, left: coords.left, width: MENU_WIDTH }}
      className="surface-floating animate-popover-enter fixed z-50 rounded-[var(--radius-card)] border border-line p-1.5 shadow-[var(--shadow-floating)]"
    >
      {items}
    </div>,
    document.body,
  );
}
