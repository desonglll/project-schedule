import { ArrowUpToLine, Plus } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, type RefObject, useState } from 'react';
import { formatLocalIsoDate } from '@/domain/deadline';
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
      className={`rounded-[var(--radius-card)] border bg-surface p-3 transition-all duration-200 sm:p-2.5 sm:pl-3.5 ${
        focused
          ? 'border-line-strong shadow-[0_2px_12px_rgba(24,24,27,0.08)]'
          : 'border-line shadow-[var(--shadow-card)]'
      }`}
    >
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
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
          className="h-10 w-full flex-1 bg-transparent text-base text-ink-primary placeholder:text-ink-muted focus:outline-none sm:h-9 sm:text-[var(--text-body)]"
        />

        <div className="flex items-center justify-between gap-1.5 border-t border-line/70 pt-2.5 sm:justify-end sm:border-t-0 sm:pt-0">
          <div className="min-w-0 flex-1 sm:flex-initial">
            <DeadlinePicker
              value={deadline}
              now={now}
              onChange={setDeadline}
              variant="composer"
              align="right"
            />
          </div>

          <button
            type="button"
            onClick={() => setJumpToFront((prev) => !prev)}
            aria-pressed={jumpToFront}
            title={jumpToFront ? t.composer.jumpTitleOn : t.composer.jumpTitleOff}
            className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-[var(--radius-control)] border px-2.5 text-[var(--text-caption)] font-medium transition-all active:scale-[0.97] ${
              jumpToFront
                ? 'border-queue-line bg-queue-bg text-queue-fg'
                : 'border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:bg-surface hover:text-ink-primary'
            }`}
          >
            <ArrowUpToLine className="h-3.5 w-3.5" />
            <span>{jumpToFront ? t.composer.jumped : t.composer.jump}</span>
          </button>

          <button
            type="submit"
            disabled={!title.trim()}
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-[var(--radius-control)] bg-accent px-3.5 text-[var(--text-caption)] font-medium text-accent-fg transition-all hover:bg-accent-hover active:scale-[0.98] disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            {t.composer.add}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-[var(--text-caption)] text-overdue-fg">
          {error}
        </p>
      )}
    </form>
  );
}
