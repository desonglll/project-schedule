import { ArrowUpToLine, Calendar, Plus } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { addDaysToIsoDate, formatLocalIsoDate } from '@/domain/deadline';
import type { CreateTaskInput } from '@/domain/task';

interface TaskComposerProps {
  onAddTask: (input: CreateTaskInput) => void;
}

export function TaskComposer({ onAddTask }: TaskComposerProps) {
  const todayIso = useMemo(() => formatLocalIsoDate(), []);
  const [title, setTitle] = useState('');
  const [deadline, setDeadline] = useState(() => addDaysToIsoDate(todayIso, 1));
  const [jumpToFront, setJumpToFront] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const quickDates = useMemo(
    () => [
      { label: '今天', value: todayIso },
      { label: '明天', value: addDaysToIsoDate(todayIso, 1) },
      { label: '3 天后', value: addDaysToIsoDate(todayIso, 3) },
      { label: '下周', value: addDaysToIsoDate(todayIso, 7) },
    ],
    [todayIso],
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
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
        jumpToFront,
      });
      setTitle('');
      setJumpToFront(false);
      setError(null);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : '创建任务失败');
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-[var(--radius-card)] border border-line bg-surface p-3.5 shadow-[var(--shadow-card)] transition-colors focus-within:border-line-strong"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          type="text"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            if (error) {
              setError(null);
            }
          }}
          placeholder="新增排期任务，例如：完成支付回调压测与上线验收…"
          aria-label="新任务标题"
          className="h-9 flex-1 bg-transparent px-1 text-[var(--text-body)] text-ink-primary placeholder:text-ink-muted focus:outline-none"
        />

        <div className="flex items-center gap-2">
          <label className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 text-[var(--text-caption)] text-ink-secondary transition-colors focus-within:border-line-strong">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <input
              type="date"
              value={deadline}
              onChange={(event) => setDeadline(event.target.value)}
              aria-label="截止日期"
              className="bg-transparent text-[var(--text-caption)] text-ink-primary focus:outline-none"
            />
          </label>

          <button
            type="submit"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] bg-accent px-3.5 text-[var(--text-caption)] font-medium text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
            disabled={!title.trim()}
          >
            <Plus className="h-3.5 w-3.5" />
            添加任务
          </button>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[var(--text-micro)] text-ink-muted">快捷日期</span>
          {quickDates.map((preset) => {
            const selected = deadline === preset.value;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => setDeadline(preset.value)}
                className={`rounded-[var(--radius-pill)] border px-2 py-0.5 text-[var(--text-micro)] transition-colors ${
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

        <button
          type="button"
          onClick={() => setJumpToFront((prev) => !prev)}
          aria-pressed={jumpToFront}
          className={`inline-flex items-center gap-1 rounded-[var(--radius-pill)] border px-2.5 py-0.5 text-[var(--text-micro)] font-medium transition-colors ${
            jumpToFront
              ? 'border-queue-line bg-queue-bg text-queue-fg'
              : 'border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
          }`}
        >
          <ArrowUpToLine className="h-3 w-3" />
          {jumpToFront ? '创建后直接插队到最前' : '直接插队'}
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-[var(--text-caption)] text-overdue-fg">
          {error}
        </p>
      )}
    </form>
  );
}
