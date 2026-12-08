import { ChevronLeft, ChevronRight, Clock, X, Zap } from 'lucide-react';
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  buildMonthGrid,
  buildQuickDateTimePresets,
  getCalendarWeekdays,
  getDayPeriodLabel,
  parseIsoDateParts,
  QUICK_TIME_SLOTS,
  shiftCalendarMonth,
} from '@/domain/calendar';
import {
  combineLocalDateAndTime,
  extractLocalDateTimeParts,
  formatLocalIsoDate,
} from '@/domain/deadline';
import { useI18n } from '@/i18n/useI18n';

interface DeadlinePickerPopoverProps {
  value: string;
  now: Date;
  align: 'left' | 'right';
  triggerRef: RefObject<HTMLButtonElement | null>;
  onApply: (iso: string) => void;
  onClose: () => void;
}

const VIEWPORT_MARGIN = 12;
const TRIGGER_GAP = 8;

export function DeadlinePickerPopover({
  value,
  now,
  align,
  triggerRef,
  onApply,
  onClose,
}: DeadlinePickerPopoverProps) {
  const { locale, t } = useI18n();
  const initialParts = useMemo(() => extractLocalDateTimeParts(value), [value]);
  const initialDateParts = parseIsoDateParts(initialParts.dateIso);

  const [draftDate, setDraftDate] = useState(initialParts.dateIso);
  const [includeTime, setIncludeTime] = useState(initialParts.hasTime);
  const [draftHours, setDraftHours] = useState(initialParts.hours);
  const [draftMinutes, setDraftMinutes] = useState(initialParts.minutes);
  const [viewMonth, setViewMonth] = useState({
    year: initialDateParts.year,
    month: initialDateParts.month,
  });
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );
  const [coords, setCoords] = useState<{ top: number; left: number; ready: boolean }>({
    top: -9999,
    left: -9999,
    ready: false,
  });
  const popoverRef = useRef<HTMLDivElement>(null);

  const todayIso = useMemo(() => formatLocalIsoDate(now), [now]);
  const todayParts = useMemo(() => parseIsoDateParts(todayIso), [todayIso]);
  const currentPeriod = useMemo(() => getDayPeriodLabel(now.getHours(), locale), [now, locale]);
  const currentClockText = useMemo(
    () => `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    [now],
  );

  const presets = useMemo(() => buildQuickDateTimePresets(now, locale), [now, locale]);
  const weekdays = useMemo(() => getCalendarWeekdays(locale), [locale]);
  const upcomingPresets = useMemo(() => presets.filter((p) => p.group === 'upcoming'), [presets]);
  const compactPresets = useMemo(
    () => presets.filter((p) => p.group === 'relative' || p.group === 'milestone'),
    [presets],
  );

  const cells = useMemo(
    () => buildMonthGrid(viewMonth.year, viewMonth.month),
    [viewMonth.year, viewMonth.month],
  );
  const viewingTodayMonth =
    viewMonth.year === todayParts.year && viewMonth.month === todayParts.month;

  const updatePosition = useCallback(() => {
    const mobile = window.innerWidth < 640;
    setIsMobile(mobile);
    if (mobile) {
      setCoords({ top: 0, left: 0, ready: true });
      return;
    }

    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover) {
      return;
    }

    const triggerRect = trigger.getBoundingClientRect();
    const popWidth = popover.offsetWidth;
    const popHeight = popover.offsetHeight;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    const spaceBelow = viewportH - triggerRect.bottom - TRIGGER_GAP - VIEWPORT_MARGIN;
    const spaceAbove = triggerRect.top - TRIGGER_GAP - VIEWPORT_MARGIN;

    let top: number;
    if (spaceBelow >= popHeight) {
      top = triggerRect.bottom + TRIGGER_GAP;
    } else if (spaceAbove >= popHeight) {
      top = triggerRect.top - popHeight - TRIGGER_GAP;
    } else if (spaceBelow >= spaceAbove) {
      top = Math.max(VIEWPORT_MARGIN, viewportH - popHeight - VIEWPORT_MARGIN);
    } else {
      top = VIEWPORT_MARGIN;
    }

    const preferredLeft = align === 'right' ? triggerRect.right - popWidth : triggerRect.left;
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(preferredLeft, viewportW - popWidth - VIEWPORT_MARGIN),
    );

    setCoords({ top, left, ready: true });
  }, [align, triggerRef]);

  useLayoutEffect(() => {
    updatePosition();
  }, [updatePosition]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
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

  const handleConfirm = () => {
    if (!includeTime) {
      onApply(draftDate);
      return;
    }
    onApply(combineLocalDateAndTime(draftDate, draftHours, draftMinutes));
  };

  const handleTimeInputChange = (timeValue: string) => {
    const [rawH, rawM] = timeValue.split(':').map(Number);
    if (
      rawH !== undefined &&
      rawM !== undefined &&
      !Number.isNaN(rawH) &&
      !Number.isNaN(rawM) &&
      rawH >= 0 &&
      rawH <= 23 &&
      rawM >= 0 &&
      rawM <= 59
    ) {
      setIncludeTime(true);
      setDraftHours(rawH);
      setDraftMinutes(rawM);
    }
  };

  const formattedDraftTime = `${String(draftHours).padStart(2, '0')}:${String(draftMinutes).padStart(2, '0')}`;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const body = (
    <div className="flex flex-col sm:flex-row">
      {/* Left column: contextual quick presets */}
      <div className="flex w-full shrink-0 flex-col gap-3 border-b border-line bg-surface-subtle/55 p-3 sm:w-[264px] sm:justify-between sm:border-b-0 sm:border-r">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 px-0.5 text-[var(--text-micro)] text-ink-muted">
            <span className="inline-flex min-w-0 items-center gap-1 truncate font-medium text-ink-secondary">
              <Zap className="h-3 w-3 shrink-0" />
              <span className="truncate">
                {t.picker.nowHeader(currentPeriod, currentClockText)}
              </span>
            </span>
            <span className="shrink-0 whitespace-nowrap text-[11px]">{t.picker.instantApply}</span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-1 sm:gap-1">
            {upcomingPresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApply(preset.iso)}
                className="flex w-full min-w-0 items-center justify-between gap-2 rounded-[var(--radius-control)] border border-line/80 bg-surface px-2.5 py-2 text-left transition-colors hover:border-ink-primary/35 hover:bg-surface-hover active:scale-[0.99] sm:py-1.5"
              >
                <span className="min-w-0 truncate text-[var(--text-caption)] font-medium tabular-nums text-ink-primary">
                  {preset.label}
                </span>
                <span className="shrink-0 whitespace-nowrap text-[var(--text-micro)] tabular-nums text-ink-muted">
                  {preset.sublabel}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-line pt-2.5">
          <div className="grid grid-cols-2 gap-1.5">
            {compactPresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApply(preset.iso)}
                className="flex min-w-0 flex-col items-start gap-0.5 rounded-[var(--radius-control)] border border-line/70 bg-surface px-2.5 py-1.5 text-left transition-colors hover:border-line-strong hover:bg-surface-hover active:scale-[0.98]"
              >
                <span className="w-full truncate text-[var(--text-micro)] font-medium leading-tight text-ink-primary">
                  {preset.label}
                </span>
                <span className="w-full truncate text-[10px] leading-tight tabular-nums text-ink-muted">
                  {preset.sublabel}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right column: calendar + exact time */}
      <div className="flex w-full shrink-0 flex-col justify-between p-3 sm:w-[304px]">
        <div>
          <div className="mb-1.5 flex items-center justify-between px-0.5">
            <span className="text-[var(--text-caption)] font-semibold tabular-nums text-ink-primary">
              {t.picker.monthHeading(viewMonth.year, viewMonth.month)}
            </span>
            <div className="flex items-center gap-1">
              {!viewingTodayMonth && (
                <button
                  type="button"
                  onClick={() => setViewMonth({ year: todayParts.year, month: todayParts.month })}
                  className="mr-1 rounded-[6px] px-1.5 py-0.5 text-[var(--text-micro)] text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary"
                >
                  {t.picker.thisMonth}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setViewMonth((prev) => shiftCalendarMonth(prev.year, prev.month, -1))
                }
                aria-label={t.picker.prevMonthAria}
                className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary sm:h-6 sm:w-6"
              >
                <ChevronLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMonth((prev) => shiftCalendarMonth(prev.year, prev.month, 1))}
                aria-label={t.picker.nextMonthAria}
                className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary sm:h-6 sm:w-6"
              >
                <ChevronRight className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
            </div>
          </div>

          <div className="mb-1 grid grid-cols-7 text-center text-[var(--text-micro)] text-ink-muted">
            {weekdays.map((day) => (
              <span key={day} className="py-0.5">
                {day}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-y-0.5">
            {cells.map((cell) => {
              const isSelected = cell.iso === draftDate;
              const isToday = cell.iso === todayIso;
              const isPast = cell.iso < todayIso;

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setDraftDate(cell.iso)}
                  aria-label={cell.iso}
                  aria-pressed={isSelected}
                  className={`relative mx-auto flex h-8 w-8 items-center justify-center rounded-[7px] text-[var(--text-caption)] tabular-nums transition-colors active:scale-95 sm:h-7 sm:w-7 ${
                    isSelected
                      ? 'bg-accent font-semibold text-accent-fg'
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
                      className="absolute bottom-0.5 h-1 w-1 rounded-full bg-ink-primary"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-2.5 space-y-2 border-t border-line pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[var(--text-caption)] text-ink-secondary">
              <Clock className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
              {t.picker.exactTime}
            </span>
            {includeTime ? (
              <div className="flex min-w-0 items-center gap-1.5">
                <input
                  type="time"
                  value={formattedDraftTime}
                  onChange={(event) => handleTimeInputChange(event.target.value)}
                  aria-label={t.picker.timeInputAria}
                  className="h-8 w-[104px] rounded-[7px] border border-line bg-surface-subtle px-2 text-base font-medium tabular-nums text-ink-primary focus:border-line-strong focus:outline-none sm:h-7 sm:w-[108px] sm:text-[var(--text-caption)]"
                />
                <button
                  type="button"
                  onClick={() => setIncludeTime(false)}
                  title={t.picker.noTimeTitle}
                  className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-[7px] border border-line bg-surface-subtle px-2 text-[var(--text-micro)] text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary sm:h-7"
                >
                  {t.picker.noTime}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIncludeTime(true)}
                className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-[7px] border border-dashed border-line-strong bg-surface-subtle px-2.5 text-[var(--text-micro)] font-medium text-ink-secondary transition-colors hover:border-ink-primary/40 hover:text-ink-primary"
              >
                {t.picker.addTime}
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1 sm:grid-cols-6">
            {QUICK_TIME_SLOTS.map((slot) => {
              const active =
                includeTime && draftHours === slot.hours && draftMinutes === slot.minutes;
              const slotPastToday =
                draftDate === todayIso && slot.hours * 60 + slot.minutes <= nowMinutes;
              return (
                <button
                  key={slot.label}
                  type="button"
                  onClick={() => {
                    setIncludeTime(true);
                    setDraftHours(slot.hours);
                    setDraftMinutes(slot.minutes);
                  }}
                  className={`rounded-[6px] border py-1.5 text-[11px] tabular-nums transition-colors sm:py-1 sm:text-[10px] ${
                    active
                      ? 'border-accent bg-accent font-medium text-accent-fg'
                      : slotPastToday
                        ? 'border-line/50 bg-surface-subtle/50 text-ink-muted/60 hover:border-line-strong hover:text-ink-primary'
                        : 'border-line/80 bg-surface-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
                  }`}
                >
                  {slot.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="min-w-0 truncate text-[var(--text-micro)] tabular-nums text-ink-muted">
              {includeTime
                ? `${draftDate} ${formattedDraftTime}`
                : t.picker.previewNoTime(draftDate)}
            </span>
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-control)] bg-accent px-4 text-[var(--text-caption)] font-medium text-accent-fg transition-colors hover:bg-accent-hover active:scale-[0.98] sm:h-7 sm:px-3"
            >
              {t.picker.confirm}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (isMobile) {
    return createPortal(
      <div className="fixed inset-0 z-50 flex items-end">
        <button
          type="button"
          aria-label={t.picker.closeAria}
          onClick={onClose}
          className="animate-scrim-enter fixed inset-0 bg-black/45 backdrop-blur-[2px]"
        />
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={t.picker.dialogAria}
          className="animate-sheet-enter relative z-10 max-h-[88dvh] w-full overflow-y-auto rounded-t-[20px] border-t border-line bg-surface pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-floating)]"
        >
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-4 py-2.5">
            <span className="text-[var(--text-body)] font-semibold text-ink-primary">
              {t.picker.sheetTitle}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.picker.closeAria}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-surface-subtle text-ink-secondary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {body}
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={t.picker.dialogAria}
      style={{
        top: coords.top,
        left: coords.left,
        visibility: coords.ready ? 'visible' : 'hidden',
      }}
      className={`surface-floating fixed z-50 max-h-[calc(100vh-24px)] max-w-[calc(100vw-24px)] overflow-x-hidden overflow-y-auto rounded-[var(--radius-card)] border border-line shadow-[var(--shadow-floating)] ${
        coords.ready ? 'animate-popover-enter' : ''
      }`}
    >
      {body}
    </div>,
    document.body,
  );
}
