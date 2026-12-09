import { AlertTriangle, Check, CheckCircle2, Circle, Eye } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TASK_STATUSES, type TaskStatus } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { isIosNativeApp, showNativeActionSheet, triggerHaptic } from '@/native/capacitor';

interface TaskStatusBadgeProps {
  status: TaskStatus;
  onChange: (nextStatus: TaskStatus) => void;
  onOpenChange?: (open: boolean) => void;
}

const MENU_WIDTH = 168;
const VIEWPORT_MARGIN = 12;

export function getStatusVisual(status: TaskStatus): {
  pillClass: string;
  barClass: string;
  dotClass: string;
} {
  switch (status) {
    case 'in_progress':
      return {
        pillClass: 'bg-progress-bg/90 text-progress-fg hover:bg-progress-bg',
        barClass: 'bg-progress-fg/85',
        dotClass: 'bg-progress-fg',
      };
    case 'blocked':
      return {
        pillClass: 'bg-blocked-bg/95 text-blocked-fg hover:bg-blocked-bg',
        barClass: 'bg-blocked-fg/85',
        dotClass: 'bg-blocked-fg',
      };
    case 'in_review':
      return {
        pillClass: 'bg-review-bg/95 text-review-fg hover:bg-review-bg',
        barClass: 'bg-review-fg/85',
        dotClass: 'bg-review-fg',
      };
    case 'done':
      return {
        pillClass: 'bg-done-bg/95 text-done-fg hover:bg-done-bg',
        barClass: 'bg-done-fg/85',
        dotClass: 'bg-done-fg',
      };
    default:
      return {
        pillClass: 'bg-surface-subtle text-ink-secondary hover:bg-surface-hover',
        barClass: 'bg-ink-muted/50',
        dotClass: 'bg-ink-muted',
      };
  }
}

export function StatusIcon({
  status,
  className = 'h-3 w-3 shrink-0',
}: {
  status: TaskStatus;
  className?: string;
}) {
  if (status === 'in_progress') {
    return (
      <span
        className="animate-live-pulse inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-progress-fg"
        aria-hidden="true"
      />
    );
  }
  if (status === 'blocked') {
    return <AlertTriangle className={`${className} text-blocked-fg`} aria-hidden="true" />;
  }
  if (status === 'in_review') {
    return <Eye className={`${className} text-review-fg`} aria-hidden="true" />;
  }
  if (status === 'done') {
    return <CheckCircle2 className={`${className} text-done-fg`} aria-hidden="true" />;
  }
  return <Circle className={`${className} text-ink-muted`} aria-hidden="true" />;
}

export function TaskStatusBadge({ status, onChange, onOpenChange }: TaskStatusBadgeProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const setOpenState = useCallback(
    (next: boolean) => {
      setOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );

  const updatePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - MENU_WIDTH - VIEWPORT_MARGIN);
    const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.right - MENU_WIDTH), maxLeft);
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
    const top = spaceBelow >= 190 ? rect.bottom + 6 : Math.max(VIEWPORT_MARGIN, rect.top - 190 - 6);
    setPos({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePos();
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) {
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

  const visual = getStatusVisual(status);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          if (isIosNativeApp()) {
            triggerHaptic('selection');
            void showNativeActionSheet({
              title: t.board.statusMenuAria,
              options: [
                ...TASK_STATUSES.map((candidate) => ({
                  title: candidate === status ? `✓ ${t.status[candidate]}` : t.status[candidate],
                })),
                { title: t.confirm.cancel, style: 'cancel' as const },
              ],
            }).then((idx) => {
              const chosen = idx !== null ? TASK_STATUSES[idx] : undefined;
              if (chosen && chosen !== status) {
                triggerHaptic(chosen === 'done' ? 'success' : 'light');
                onChange(chosen);
              }
            });
            return;
          }
          if (!open) updatePos();
          setOpenState(!open);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t.board.statusMenuAria}
        title={t.board.statusMenuAria}
        className={`inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[var(--text-micro)] font-medium transition-colors active:scale-[0.97] ${visual.pillClass}`}
      >
        <StatusIcon status={status} />
        <span>{t.status[status]}</span>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={t.board.statusMenuAria}
            onMouseDown={(event) => event.stopPropagation()}
            style={{ top: pos.top, left: pos.left, width: MENU_WIDTH }}
            className="surface-floating animate-popover-enter fixed z-50 space-y-0.5 rounded-[var(--radius-card)] border border-line p-1.5 shadow-[var(--shadow-floating)]"
          >
            {TASK_STATUSES.map((candidate) => {
              const active = candidate === status;
              return (
                <button
                  key={candidate}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onChange(candidate);
                    setOpenState(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[var(--text-caption)] transition-colors ${
                    active
                      ? 'bg-surface-hover font-medium text-ink-primary'
                      : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <StatusIcon status={candidate} />
                    <span>{t.status[candidate]}</span>
                  </span>
                  {active && <Check className="h-3 w-3 shrink-0 text-ink-primary" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
