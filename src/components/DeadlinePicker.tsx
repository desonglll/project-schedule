import { Calendar } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { buildQuickDateTimePresets } from '@/domain/calendar';
import {
  type DeadlineUrgency,
  describeDeadline,
  extractLocalDateTimeParts,
  normalizeDeadlineInput,
} from '@/domain/deadline';
import { useI18n } from '@/i18n/useI18n';
import { isIosNativeApp, showNativeActionSheet, triggerHaptic } from '@/native/capacitor';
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
  const [iosDateSheetOpen, setIosDateSheetOpen] = useState(false);
  const [iosDateDraft, setIosDateDraft] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const deadlineMeta = useMemo(() => describeDeadline(value, now, locale), [value, now, locale]);

  const handleTriggerClick = () => {
    if (!isIosNativeApp()) {
      setOpen((prev) => !prev);
      return;
    }
    triggerHaptic('selection');
    const quickPresets = buildQuickDateTimePresets(now, locale).slice(0, 5);
    const entries: Array<{ title: string; iso?: string; custom?: boolean }> = [
      ...quickPresets.map((p) => ({ title: `${p.label} (${p.sublabel})`, iso: p.iso })),
      { title: `${t.picker.sheetTitle}…`, custom: true },
    ];
    void showNativeActionSheet({
      title: deadlineMeta.compactLabel,
      options: [
        ...entries.map((p) => ({ title: p.title })),
        { title: t.confirm.cancel, style: 'cancel' as const },
      ],
    }).then((idx) => {
      const chosen = idx !== null ? entries[idx] : undefined;
      if (!chosen) return;
      if (chosen.custom) {
        const parts = extractLocalDateTimeParts(value);
        setIosDateDraft(`${parts.dateIso}T${parts.timeLabel ?? '18:00'}`);
        setIosDateSheetOpen(true);
      } else if (chosen.iso) {
        triggerHaptic('light');
        onChange(chosen.iso);
      }
    });
  };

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
        onClick={handleTriggerClick}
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

      {iosDateSheetOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-end justify-center">
            <button
              type="button"
              aria-label={t.confirm.cancel}
              onClick={() => setIosDateSheetOpen(false)}
              className="animate-scrim-enter fixed inset-0 bg-black/35 backdrop-blur-[2px]"
            />
            <div className="ios-liquid-glass animate-sheet-enter relative z-10 w-full rounded-t-[24px] p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line-strong" />
              <div className="mb-3 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setIosDateSheetOpen(false)}
                  className="rounded-full px-3 py-1 text-[15px] text-ink-secondary active:opacity-60"
                >
                  {t.confirm.cancel}
                </button>
                <span className="text-[15px] font-semibold text-ink-primary">
                  {t.picker.sheetTitle}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (iosDateDraft) {
                      try {
                        triggerHaptic('success');
                        onChange(normalizeDeadlineInput(iosDateDraft, now));
                      } catch {
                        // Ignore malformed draft
                      }
                    }
                    setIosDateSheetOpen(false);
                  }}
                  className="rounded-full bg-accent px-3.5 py-1 text-[15px] font-semibold text-accent-fg active:opacity-80"
                >
                  {t.picker.confirm}
                </button>
              </div>
              <input
                type="datetime-local"
                value={iosDateDraft}
                onChange={(event) => setIosDateDraft(event.target.value)}
                className="h-12 w-full rounded-[14px] border border-line bg-surface px-3.5 text-[16px] text-ink-primary focus:outline-none"
              />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
