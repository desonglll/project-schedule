import { ArrowUpToLine, Calendar, Plus } from 'lucide-react';
import {
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
  useMemo,
  useRef,
  useState,
} from 'react';
import { addDaysToIsoDate, formatLocalIsoDate } from '@/domain/deadline';
import type { CreateTaskInput } from '@/domain/task';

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
  const dateInputRef = useRef<HTMLInputElement>(null);

  const quickDates = useMemo(
    () => [
      { label: '今天', value: todayIso },
      { label: '明天', value: addDaysToIsoDate(todayIso, 1) },
      { label: '3 天后', value: addDaysToIsoDate(todayIso, 3) },
      { label: '下周', value: addDaysToIsoDate(todayIso, 7) },
    ],
    [todayIso],
  );

  const submitTask = (forceJump: boolean) => {
    const trimmed = title.trim();
    if (!trimmed) {
      setError('请输入任务标题');
      return;
    }
    if (!deadline) {
      setError('请选择截止日期');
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

  const openDatePicker = () => {
    const input = dateInputRef.current;
    if (!input) {
      return;
    }
    input.focus();
    try {
      input.showPicker?.();
    } catch {
      // Fallback for browsers that disallow programmatic showPicker
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-[var(--radius-card)] border bg-surface p-3.5 transition-all duration-200 ${
        focused
          ? 'border-line-strong shadow-[0_2px_10px_rgba(24,24,27,0.06)]'
          : 'border-line shadow-[var(--shadow-card)]'
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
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
          placeholder="新增排期任务（按 N 快速聚焦）…"
          aria-label="新任务标题"
          className="h-9 flex-1 bg-transparent px-1 text-[var(--text-body)] text-ink-primary placeholder:text-ink-muted focus:outline-none"
        />

        <div className="flex items-center gap-2">
          <div className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 text-[var(--text-caption)] text-ink-secondary transition-colors hover:border-line-strong focus-within:border-line-strong">
            <button
              type="button"
              onClick={openDatePicker}
              aria-label="打开日期选择器"
              className="inline-flex items-center text-ink-muted hover:text-ink-primary"
            >
              <Calendar className="h-3.5 w-3.5 shrink-0" />
            </button>
            <input
              ref={dateInputRef}
              type="date"
              value={deadline}
              onChange={(event) => setDeadline(event.target.value)}
              aria-label="截止日期"
              className="bg-transparent text-[var(--text-caption)] tabular-nums text-ink-primary focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={!title.trim()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] bg-accent px-3.5 text-[var(--text-caption)] font-medium text-white transition-all hover:bg-accent-hover active:scale-[0.98] disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            添加任务
          </button>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[var(--text-micro)] text-ink-muted">截止日</span>
          {quickDates.map((preset) => {
            const selected = deadline === preset.value;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => setDeadline(preset.value)}
                className={`rounded-[var(--radius-pill)] border px-2 py-0.5 text-[var(--text-micro)] transition-all active:scale-[0.96] ${
                  selected
                    ? 'border-ink-primary bg-ink-primary text-white'
                    : 'border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {title.trim() && (
            <span className="hidden text-[var(--text-micro)] text-ink-muted sm:inline">
              ⌘↵ 直接插队
            </span>
          )}
          <button
            type="button"
            onClick={() => setJumpToFront((prev) => !prev)}
            aria-pressed={jumpToFront}
            className={`inline-flex items-center gap-1 rounded-[var(--radius-pill)] border px-2.5 py-0.5 text-[var(--text-micro)] font-medium transition-all active:scale-[0.97] ${
              jumpToFront
                ? 'border-queue-line bg-queue-bg text-queue-fg'
                : 'border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
            }`}
          >
            <ArrowUpToLine className="h-3 w-3" />
            {jumpToFront ? '创建后置顶插队' : '直接插队'}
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
