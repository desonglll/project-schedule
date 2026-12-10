import { ArrowUpToLine, Plus } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, type RefObject, useEffect, useState } from 'react';
import { formatLocalIsoDate } from '@/domain/deadline';
import type { CreateTaskInput } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { DeadlinePicker } from './DeadlinePicker';
import { ProjectPicker } from './ProjectPicker';
import { WorkItemPicker } from './WorkItemPicker';

interface TaskComposerProps {
  now: Date;
  defaultProject?: string;
  showWorkItemPicker?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  onAddTask: (input: CreateTaskInput) => void;
}

export function TaskComposer({
  now,
  defaultProject,
  showWorkItemPicker = false,
  inputRef,
  onAddTask,
}: TaskComposerProps) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const todayIso = formatLocalIsoDate(now);
  const [deadline, setDeadline] = useState(() => todayIso);
  const [deadlineTouched, setDeadlineTouched] = useState(false);
  const [project, setProject] = useState<string | undefined>(defaultProject);
  const [workItem, setWorkItem] = useState<string | undefined>(undefined);
  const [jumpToFront, setJumpToFront] = useState(false);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!deadlineTouched) {
      setDeadline(todayIso);
    }
  }, [deadlineTouched, todayIso]);

  useEffect(() => {
    setProject(defaultProject);
    setWorkItem(undefined);
  }, [defaultProject]);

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
        project,
        workItem,
        jumpToFront: forceJump || jumpToFront,
      });
      setTitle('');
      setJumpToFront(false);
      setDeadlineTouched(false);
      setDeadline(todayIso);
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
      data-no-marquee="true"
      className={`rounded-[var(--radius-card)] border bg-surface px-4 py-2.5 transition-[border-color,box-shadow] duration-150 sm:py-2 ${
        focused
          ? 'border-line-strong shadow-[var(--shadow-composer-focus)]'
          : 'border-line shadow-[var(--shadow-card)] hover:border-line-strong/80'
      }`}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Plus
            className={`h-[18px] w-[18px] shrink-0 transition-colors ${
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

        <div className="flex items-center justify-between gap-2 border-t border-line/60 pt-2 sm:justify-end sm:border-t-0 sm:pt-0">
          <div className="no-scrollbar flex min-w-0 flex-1 touch-pan-x items-center gap-1 overflow-x-auto sm:flex-initial sm:overflow-visible">
            <ProjectPicker
              value={project}
              onChange={(nextProject) => {
                setProject(nextProject);
                if (nextProject?.toLowerCase() !== project?.toLowerCase()) {
                  setWorkItem(undefined);
                }
              }}
              align="right"
              size="composer"
            />
            {(project || showWorkItemPicker || workItem) && (
              <WorkItemPicker
                project={project}
                value={workItem}
                onChange={setWorkItem}
                align="right"
                size="composer"
              />
            )}
            <DeadlinePicker
              value={deadline}
              now={now}
              onChange={(next) => {
                setDeadline(next);
                setDeadlineTouched(true);
              }}
              variant="composer"
              align="right"
            />

            <button
              type="button"
              onClick={() => setJumpToFront((prev) => !prev)}
              aria-pressed={jumpToFront}
              title={jumpToFront ? t.composer.jumpTitleOn : t.composer.jumpTitleOff}
              className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] px-2 text-[var(--text-caption)] font-medium transition-colors active:scale-[0.97] sm:px-2.5 ${
                jumpToFront
                  ? 'bg-queue-bg text-queue-fg'
                  : 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
              }`}
            >
              <ArrowUpToLine className="h-3.5 w-3.5 shrink-0" />
              <span>{jumpToFront ? t.composer.jumped : t.composer.jump}</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={!title.trim()}
            title={t.composer.shortcutHint}
            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] bg-accent px-3.5 text-[var(--text-caption)] font-medium text-accent-fg transition-all hover:bg-accent-hover active:scale-[0.98] disabled:opacity-30"
          >
            {t.composer.add}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 pl-[30px] text-[var(--text-caption)] text-overdue-fg">
          {error}
        </p>
      )}
    </form>
  );
}
