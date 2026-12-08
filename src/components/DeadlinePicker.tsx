import { Calendar } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { type DeadlineUrgency, describeDeadline } from '@/domain/deadline';
import { useI18n } from '@/i18n/useI18n';
import { DeadlinePickerPopover } from './DeadlinePickerPopover';

interface DeadlinePickerProps {
  value: string;
  now: Date;
  onChange: (nextIso: string) => void;
  variant?: 'composer' | 'badge';
  completed?: boolean;
  align?: 'left' | 'right';
}

const BADGE_URGENCY_STYLES: Record<DeadlineUrgency, string> = {
  overdue: 'bg-overdue-bg/85 text-overdue-fg hover:bg-overdue-bg',
  today: 'bg-today-bg/80 text-today-fg hover:bg-today-bg',
  soon: 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary',
  upcoming: 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary',
};

export function DeadlinePicker({
  value,
  now,
  onChange,
  variant = 'badge',
  completed = false,
  align = 'right',
}: DeadlinePickerProps) {
  const { locale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const deadlineMeta = useMemo(() => describeDeadline(value, now, locale), [value, now, locale]);

  const triggerClass =
    variant === 'composer'
      ? `inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] px-2.5 text-[var(--text-caption)] tabular-nums transition-colors active:scale-[0.98] ${
          open
            ? 'bg-surface-hover text-ink-primary'
            : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
        }`
      : `inline-flex h-6 shrink-0 items-center gap-1 rounded-[var(--radius-control)] px-2 text-[var(--text-micro)] tabular-nums transition-colors active:scale-[0.97] ${
          completed
            ? 'text-ink-muted/75 hover:bg-surface-hover hover:text-ink-secondary'
            : open
              ? 'bg-surface-hover text-ink-primary'
              : BADGE_URGENCY_STYLES[deadlineMeta.urgency]
        }`;

  const showClockIcon =
    variant === 'composer' || (!completed && deadlineMeta.urgency === 'overdue');

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${t.picker.triggerTitle(deadlineMeta.compactLabel)} (${deadlineMeta.relativeLabel})`}
        className={triggerClass}
      >
        {showClockIcon && (
          <Calendar
            className={
              variant === 'composer'
                ? 'h-3.5 w-3.5 shrink-0 text-ink-muted'
                : 'h-3 w-3 shrink-0 opacity-85'
            }
          />
        )}
        <span
          className={
            deadlineMeta.urgency === 'overdue' || deadlineMeta.urgency === 'today'
              ? 'font-medium'
              : ''
          }
        >
          {deadlineMeta.compactLabel}
        </span>
      </button>

      {open && (
        <DeadlinePickerPopover
          value={value}
          now={now}
          align={align}
          triggerRef={triggerRef}
          onApply={(iso) => {
            onChange(iso);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
