import { ArrowUpToLine, Plus } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, type RefObject, useMemo, useState } from 'react';
import { addDaysToIsoDate, formatLocalIsoDate } from '@/domain/deadline';
import type { CreateTaskInput } from '@/domain/task';
import { DeadlinePicker } from './DeadlinePicker';

interface TaskComposerProps {
  inputRef?: RefObject<HTMLInputElement | null>;
  onAddTask: (input: CreateTaskInput) => void;
}

export function TaskComposer({ inputRef, onAddTask }: TaskComposerProps) {
  const todayIso = useMemo(() => formatLocalIsoDate(), []);
  const [title, setTitle] = useState('');
  const [deadline, setDeadline] = useState(() => addDaysToIsoDate(todayIso, 1));
  const [jumpToFront, setJumpToFront] = useState(false);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitTask = (forceJump: boolean) => {
    const trimmed = title.trim();
    if (!trimmed) {
      setError('请输入任务标题');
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
      setError(submitError instanceof Error ? submitError.message : '创建任务失败');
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
      className={`rounded-[var(--radius-card)] border bg-surface p-2.5 pl-3.5 transition-all duration-200 ${
        focused
          ? 'border-line-strong shadow-[0_2px_12px_rgba(24,24,27,0.06)]'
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
          placeholder="新增排期任务（按 N 聚焦，⌘↵ 直接插队）…"
          aria-label="新任务标题"
          className="h-9 flex-1 bg-transparent text-[var(--text-body)] text-ink-primary placeholder:text-ink-muted focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <DeadlinePicker
            value={deadline}
            todayIso={todayIso}
            onChange={setDeadline}
            variant="composer"
            align="right"
          />

          <button
            type="button"
            onClick={() => setJumpToFront((prev) => !prev)}
            aria-pressed={jumpToFront}
            title={jumpToFront ? '已开启：创建后置顶插队' : '点击开启：创建后直接插队到最前'}
            className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-[var(--radius-control)] border px-2.5 text-[var(--text-caption)] font-medium transition-all active:scale-[0.97] ${
              jumpToFront
                ? 'border-queue-line bg-queue-bg text-queue-fg'
                : 'border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:bg-surface hover:text-ink-primary'
            }`}
          >
            <ArrowUpToLine className="h-3.5 w-3.5" />
            <span>{jumpToFront ? '已插队' : '插队'}</span>
          </button>

          <button
            type="submit"
            disabled={!title.trim()}
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-[var(--radius-control)] bg-accent px-3.5 text-[var(--text-caption)] font-medium text-white transition-all hover:bg-accent-hover active:scale-[0.98] disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            添加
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
