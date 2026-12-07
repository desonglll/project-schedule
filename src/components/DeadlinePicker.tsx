import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  buildMonthGrid,
  buildQuickDatePresets,
  CALENDAR_WEEKDAYS,
  parseIsoDateParts,
  shiftCalendarMonth,
} from '@/domain/calendar';
import { type DeadlineUrgency, describeDeadline } from '@/domain/deadline';

interface DeadlinePickerProps {
  value: string;
  todayIso: string;
  onChange: (nextIso: string) => void;
  variant?: 'composer' | 'badge';
  completed?: boolean;
  align?: 'left' | 'right';
}

interface PopoverCoords {
  top: number;
  left: number;
  placement: 'bottom' | 'top';
}

const POPOVER_WIDTH = 276;
const POPOVER_ESTIMATED_HEIGHT = 352;
const VIEWPORT_MARGIN = 12;

const BADGE_URGENCY_STYLES: Record<DeadlineUrgency, string> = {
  overdue: 'border-overdue-line bg-overdue-bg text-overdue-fg hover:border-overdue-fg/40',
  today: 'border-today-line bg-today-bg text-today-fg hover:border-today-fg/40',
  soon: 'border-line bg-surface-subtle text-ink-primary hover:border-line-strong',
  upcoming: 'border-line bg-surface-subtle text-ink-secondary hover:border-line-strong',
};

export function DeadlinePicker({
  value,
  todayIso,
  onChange,
  variant = 'badge',
  completed = false,
  align = 'right',
}: DeadlinePickerProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const initialParts = parseIsoDateParts(value);
  const [viewMonth, setViewMonth] = useState({
    year: initialParts.year,
    month: initialParts.month,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const deadlineMeta = useMemo(() => describeDeadline(value, todayIso), [value, todayIso]);
  const presets = useMemo(() => buildQuickDatePresets(todayIso), [todayIso]);
  const cells = useMemo(
    () => buildMonthGrid(viewMonth.year, viewMonth.month),
    [viewMonth.year, viewMonth.month],
  );
  const todayParts = useMemo(() => parseIsoDateParts(todayIso), [todayIso]);
  const viewingTodayMonth =
    viewMonth.year === todayParts.year && viewMonth.month === todayParts.month;

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) {
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - VIEWPORT_MARGIN;
    const placement: 'bottom' | 'top' =
      spaceBelow >= POPOVER_ESTIMATED_HEIGHT || spaceBelow >= spaceAbove ? 'bottom' : 'top';

    const preferredLeft = align === 'right' ? rect.right - POPOVER_WIDTH : rect.left;
    const clampedLeft = Math.max(
      VIEWPORT_MARGIN,
      Math.min(preferredLeft, window.innerWidth - POPOVER_WIDTH - VIEWPORT_MARGIN),
    );
    const top =
      placement === 'bottom'
        ? Math.min(rect.bottom + 6, window.innerHeight - POPOVER_ESTIMATED_HEIGHT - VIEWPORT_MARGIN)
        : Math.max(VIEWPORT_MARGIN, rect.top - POPOVER_ESTIMATED_HEIGHT - 6);

    setCoords({ top, left: clampedLeft, placement });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const parts = parseIsoDateParts(value);
    setViewMonth({ year: parts.year, month: parts.month });
    updatePosition();
  }, [open, value, updatePosition]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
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
  }, [open, updatePosition]);

  const handleSelectDate = (iso: string) => {
    onChange(iso);
    setOpen(false);
  };

  const triggerClass =
    variant === 'composer'
      ? `inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 text-[var(--text-caption)] tabular-nums transition-all active:scale-[0.98] ${
          open
            ? 'border-ink-primary bg-surface text-ink-primary'
            : 'border-line bg-surface-subtle text-ink-primary hover:border-line-strong hover:bg-surface'
        }`
      : `inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-pill)] border px-2.5 text-[var(--text-micro)] tabular-nums transition-all active:scale-[0.97] ${
          completed
            ? 'border-line bg-surface-subtle text-ink-muted hover:border-line-strong'
            : open
              ? 'border-ink-primary bg-surface text-ink-primary'
              : BADGE_URGENCY_STYLES[deadlineMeta.urgency]
        }`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`截止日期：${value}（点击选择）`}
        className={triggerClass}
      >
        <Calendar className={variant === 'composer' ? 'h-3.5 w-3.5 text-ink-muted' : 'h-3 w-3'} />
        <span className="font-medium">{deadlineMeta.shortDateLabel}</span>
        {variant === 'composer' ? (
          <span className="text-[var(--text-micro)] text-ink-muted">
            {deadlineMeta.daysDiff === 0
              ? '今天'
              : deadlineMeta.daysDiff === 1
                ? '明天'
                : deadlineMeta.relativeLabel}
          </span>
        ) : (
          !completed && (
            <span className="hidden opacity-85 md:inline">· {deadlineMeta.relativeLabel}</span>
          )
        )}
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="选择截止日期"
            style={{ top: coords.top, left: coords.left, width: POPOVER_WIDTH }}
            className="animate-popover-enter fixed z-50 rounded-[14px] border border-line bg-surface p-3 shadow-[var(--shadow-floating)]"
          >
            <div className="grid grid-cols-2 gap-1.5 pb-2.5">
              {presets.map((preset) => {
                const selected = value === preset.iso;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handleSelectDate(preset.iso)}
                    className={`flex items-center justify-between rounded-[8px] border px-2.5 py-1.5 text-left transition-colors ${
                      selected
                        ? 'border-accent bg-accent text-white'
                        : 'border-line/80 bg-surface-subtle text-ink-primary hover:border-line-strong hover:bg-surface-hover'
                    }`}
                  >
                    <span className="text-[var(--text-caption)] font-medium">{preset.label}</span>
                    <span
                      className={`text-[var(--text-micro)] tabular-nums ${
                        selected ? 'text-white/75' : 'text-ink-muted'
                      }`}
                    >
                      {preset.sublabel}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-line pt-2.5">
              <div className="mb-2 flex items-center justify-between px-0.5">
                <span className="text-[var(--text-caption)] font-semibold tabular-nums text-ink-primary">
                  {viewMonth.year}年 {viewMonth.month}月
                </span>
                <div className="flex items-center gap-1">
                  {!viewingTodayMonth && (
                    <button
                      type="button"
                      onClick={() =>
                        setViewMonth({ year: todayParts.year, month: todayParts.month })
                      }
                      className="mr-1 rounded-[6px] px-1.5 py-0.5 text-[var(--text-micro)] text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary"
                    >
                      本月
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setViewMonth((prev) => shiftCalendarMonth(prev.year, prev.month, -1))
                    }
                    aria-label="上个月"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setViewMonth((prev) => shiftCalendarMonth(prev.year, prev.month, 1))
                    }
                    aria-label="下个月"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="mb-1 grid grid-cols-7 text-center text-[var(--text-micro)] text-ink-muted">
                {CALENDAR_WEEKDAYS.map((day) => (
                  <span key={day} className="py-0.5">
                    {day}
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-y-0.5">
                {cells.map((cell) => {
                  const isSelected = cell.iso === value;
                  const isToday = cell.iso === todayIso;
                  const isPast = cell.iso < todayIso;

                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => handleSelectDate(cell.iso)}
                      aria-label={cell.iso}
                      aria-pressed={isSelected}
                      className={`relative mx-auto flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--text-caption)] tabular-nums transition-all active:scale-95 ${
                        isSelected
                          ? 'bg-accent font-semibold text-white'
                          : isToday
                            ? 'border border-ink-primary/35 font-semibold text-ink-primary hover:bg-surface-hover'
                            : !cell.inCurrentMonth
                              ? 'text-ink-muted/40 hover:bg-surface-hover hover:text-ink-secondary'
                              : isPast
                                ? 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
                                : 'text-ink-primary hover:bg-surface-hover'
                      }`}
                    >
                      {cell.day}
                      {isToday && !isSelected && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-1 h-1 w-1 rounded-full bg-ink-primary"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
