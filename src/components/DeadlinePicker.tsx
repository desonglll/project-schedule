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
  overdue: 'border-overdue-line bg-overdue-bg text-overdue-fg hover:border-overdue-fg/40',
  today: 'border-today-line bg-today-bg text-today-fg hover:border-today-fg/40',
  soon: 'border-line bg-surface-subtle text-ink-primary hover:border-line-strong',
  upcoming: 'border-line bg-surface-subtle text-ink-secondary hover:border-line-strong',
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
      ? `inline-flex h-9 w-full shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 text-[var(--text-caption)] tabular-nums transition-colors active:scale-[0.98] sm:w-auto sm:justify-start ${
          open
            ? 'border-ink-primary bg-surface text-ink-primary'
            : 'border-line bg-surface-subtle text-ink-primary hover:border-line-strong hover:bg-surface'
        }`
      : `inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-pill)] border px-2.5 text-[var(--text-micro)] tabular-nums transition-colors active:scale-[0.97] ${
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
        title={t.picker.triggerTitle(deadlineMeta.compactLabel)}
        className={triggerClass}
      >
        <Calendar className={variant === 'composer' ? 'h-3.5 w-3.5 text-ink-muted' : 'h-3 w-3'} />
        <span className="font-medium">{deadlineMeta.compactLabel}</span>
        {!completed &&
          (deadlineMeta.hasTime || deadlineMeta.daysDiff < 0 || deadlineMeta.daysDiff > 1) && (
            <span className="hidden opacity-80 md:inline">· {deadlineMeta.relativeLabel}</span>
          )}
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
