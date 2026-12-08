import { ArrowUpToLine, Plus } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, type RefObject, useMemo, useState } from 'react';
import {
  addDaysToIsoDate,
  addMinutesFromNow,
  combineLocalDateAndTime,
  formatLocalIsoDate,
} from '@/domain/deadline';
import type { CreateTaskInput } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { DeadlinePicker } from './DeadlinePicker';

interface TaskComposerProps {
  now: Date;
  inputRef?: RefObject<HTMLInputElement | null>;
  onAddTask: (input: CreateTaskInput) => void;
}

export function TaskComposer({ now, inputRef, onAddTask }: TaskComposerProps) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const [deadline, setDeadline] = useState(() => formatLocalIsoDate(now));
  const [jumpToFront, setJumpToFront] = useState(false);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const quickPresets = useMemo(() => {
    const todayIso = formatLocalIsoDate(now);
    const tomorrowIso = addDaysToIsoDate(todayIso, 1);
    const eodDate = now.getHours() >= 18 ? tomorrowIso : todayIso;
    return [
      { id: 'today', label: t.composer.quickToday, iso: todayIso },
      { id: 'tomorrow', label: t.composer.quickTomorrow, iso: tomorrowIso },
      { id: 'plus2h', label: t.composer.quickPlus2h, iso: addMinutesFromNow(120, now) },
      { id: 'eod', label: t.composer.quickEod, iso: combineLocalDateAndTime(eodDate, 18, 0) },
    ];
  }, [now, t.composer]);

  const showQuickStrip = focused || title.trim().length > 0;

  const submitTask = (forceJump: boolean) => {
    const trimmed = title.trim();
    if (!trimmed) {
      setError(t.composer.emptyTitleError);
      return;
    }

    try {
      onAddTask({
        title: trimmed,
        deadline,
        jumpToFront: forceJump || jumpToFront,
      });
      setTitle('');
      setJumpToFront(false);
      setError(null);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : t.composer.createFailed);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitTask(false);
  };

  const handleTitleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      submitTask(true);
    } else if (event.key === 'Escape') {
      event.currentTarget.blur();
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-[var(--radius-card)] border bg-surface px-3.5 py-2.5 transition-all duration-200 sm:px-3.5 sm:py-2 ${
        focused
          ? 'border-line-strong shadow-[var(--shadow-composer-focus)]'
          : 'border-line shadow-[var(--shadow-card)] hover:border-line-strong/80'
      }`}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <Plus
            className={`h-4 w-4 shrink-0 transition-colors ${
              focused || title.trim() ? 'text-ink-primary' : 'text-ink-muted'
            }`}
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            value={title}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={handleTitleKeyDown}
            onChange={(event) => {
              setTitle(event.target.value);
              if (error) {
                setError(null);
              }
            }}
            placeholder={t.composer.placeholder}
            aria-label={t.composer.titleAria}
            className="h-9 w-full flex-1 bg-transparent text-base text-ink-primary placeholder:text-ink-muted/85 focus:outline-none sm:text-[var(--text-body)]"
          />
        </div>

        <div className="flex items-center justify-between gap-1 border-t border-line/60 pt-2 sm:justify-end sm:border-t-0 sm:pt-0">
          <div className="flex min-w-0 items-center gap-1">
            <DeadlinePicker
              value={deadline}
              now={now}
              onChange={setDeadline}
              variant="composer"
              align="right"
            />

            <button
              type="button"
              onClick={() => setJumpToFront((prev) => !prev)}
              aria-pressed={jumpToFront}
              title={jumpToFront ? t.composer.jumpTitleOn : t.composer.jumpTitleOff}
              className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-[var(--radius-control)] px-2.5 text-[var(--text-caption)] font-medium transition-colors active:scale-[0.97] ${
                jumpToFront
                  ? 'bg-queue-bg text-queue-fg'
                  : 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
              }`}
            >
              <ArrowUpToLine className="h-3.5 w-3.5" />
              <span>{jumpToFront ? t.composer.jumped : t.composer.jump}</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={!title.trim()}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[var(--radius-control)] bg-accent px-3 text-[var(--text-caption)] font-medium text-accent-fg transition-all hover:bg-accent-hover active:scale-[0.98] disabled:opacity-30"
          >
            {t.composer.add}
          </button>
        </div>
      </div>

      <div
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[var(--ease-spring)] ${
          showQuickStrip ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden">
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-line/60 pt-2">
            <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
              {quickPresets.map((preset) => {
                const active = deadline === preset.iso;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    tabIndex={showQuickStrip ? 0 : -1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setDeadline(preset.iso)}
                    className={`shrink-0 rounded-[var(--radius-control)] px-2 py-0.5 text-[var(--text-micro)] transition-colors ${
                      active
                        ? 'bg-surface-hover font-medium text-ink-primary'
                        : 'text-ink-muted hover:bg-surface-hover/70 hover:text-ink-primary'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <span className="hidden shrink-0 font-mono text-[var(--text-micro)] text-ink-muted/75 sm:inline">
              {t.composer.shortcutHint}
            </span>
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 pl-6 text-[var(--text-caption)] text-overdue-fg">
          {error}
        </p>
      )}
    </form>
  );
}
