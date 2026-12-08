import { Plus, X } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { createSubtask, type TaskSubtask } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';

interface SubtaskListProps {
  subtasks: TaskSubtask[];
  onChange: (nextSubtasks: TaskSubtask[]) => void;
}

export function SubtaskList({ subtasks, onChange }: SubtaskListProps) {
  const { t } = useI18n();
  const [newTitle, setNewTitle] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const addInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);

  const completedCount = subtasks.filter((item) => item.completed).length;
  const allCompleted = subtasks.length > 0 && completedCount === subtasks.length;
  const pct = subtasks.length > 0 ? Math.round((completedCount / subtasks.length) * 100) : 0;

  useEffect(() => {
    if (editingId && editInputRef.current) {
      const input = editInputRef.current;
      input.focus();
      const len = input.value.length;
      input.setSelectionRange(len, len);
    }
  }, [editingId]);

  const handleAdd = (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed) {
      return;
    }
    onChange([...subtasks, createSubtask(trimmed)]);
    setNewTitle('');
    addInputRef.current?.focus();
  };

  const handleAddKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (newTitle) {
        setNewTitle('');
      } else {
        event.currentTarget.blur();
      }
    }
  };

  const handleToggle = (subtaskId: string) => {
    onChange(
      subtasks.map((item) =>
        item.id === subtaskId ? { ...item, completed: !item.completed } : item,
      ),
    );
  };

  const handleRemove = (subtaskId: string) => {
    if (editingId === subtaskId) {
      setEditingId(null);
    }
    onChange(subtasks.filter((item) => item.id !== subtaskId));
  };

  const commitEdit = (subtaskId: string) => {
    const trimmed = editingDraft.trim();
    if (trimmed) {
      onChange(
        subtasks.map((item) => (item.id === subtaskId ? { ...item, title: trimmed } : item)),
      );
    }
    setEditingId(null);
  };

  const handleEditKeyDown = (event: KeyboardEvent<HTMLInputElement>, subtaskId: string) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitEdit(subtaskId);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      setEditingId(null);
    }
  };

  return (
    <div className="space-y-1.5">
      {subtasks.length > 0 && (
        <div className="mb-2 flex items-center justify-between gap-2 text-[var(--text-micro)]">
          <div className="flex items-center gap-2">
            <span className="font-medium text-ink-secondary">{t.details.subtasksLabel}</span>
            <span
              className={`tabular-nums ${allCompleted ? 'font-medium text-done-fg' : 'text-ink-muted'}`}
            >
              {completedCount} / {subtasks.length}
            </span>
          </div>
          <div className="h-1 w-20 overflow-hidden rounded-full bg-line/90">
            <div
              className="h-full rounded-full bg-done-fg transition-[width] duration-300 ease-[var(--ease-spring)]"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {subtasks.length > 0 && (
        <ul className="space-y-0.5">
          {subtasks.map((item) => {
            const isEditing = editingId === item.id;
            return (
              <li
                key={item.id}
                className={`group/sub -mx-2 flex items-start gap-2.5 rounded-[var(--radius-control)] px-2 py-1 transition-colors ${
                  isEditing
                    ? 'bg-surface ring-1 ring-line-strong/80 shadow-[var(--shadow-card)]'
                    : 'hover:bg-surface-hover/70'
                }`}
              >
                <label className="relative -m-1 mt-0.5 inline-flex shrink-0 cursor-pointer items-center justify-center p-1">
                  <input
                    type="checkbox"
                    checked={item.completed}
                    onChange={() => handleToggle(item.id)}
                    aria-label={t.details.toggleSubtaskAria(item.title, item.completed)}
                    className="peer sr-only"
                  />
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded-[var(--radius-checkbox)] border transition-all duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-progress-fg active:scale-90 ${
                      item.completed
                        ? 'animate-check-pop border-done-fg bg-done-fg text-white'
                        : 'border-line-strong bg-surface hover:border-ink-secondary'
                    }`}
                  >
                    {item.completed && (
                      <svg
                        viewBox="0 0 12 12"
                        fill="none"
                        aria-hidden="true"
                        className="h-2.5 w-2.5"
                      >
                        <path
                          d="M2.5 6.2L5 8.7L9.5 3.6"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="animate-check-draw"
                        />
                      </svg>
                    )}
                  </span>
                </label>

                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <input
                      ref={editInputRef}
                      type="text"
                      value={editingDraft}
                      onChange={(event) => setEditingDraft(event.target.value)}
                      onBlur={() => commitEdit(item.id)}
                      onKeyDown={(event) => handleEditKeyDown(event, item.id)}
                      className="block h-5 w-full border-0 bg-transparent p-0 text-[var(--text-caption)] leading-5 text-ink-primary focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(item.id);
                        setEditingDraft(item.title);
                      }}
                      className={`block min-h-5 w-full break-words text-left text-[var(--text-caption)] leading-5 transition-colors ${
                        item.completed ? 'text-ink-muted line-through' : 'text-ink-primary'
                      }`}
                    >
                      {item.title}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => handleRemove(item.id)}
                  aria-label={t.details.removeSubtaskAria(item.title)}
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-all hover:bg-overdue-bg hover:text-overdue-fg ${
                    isEditing
                      ? 'opacity-70'
                      : 'opacity-65 sm:opacity-0 sm:group-hover/sub:opacity-100'
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <form
        onSubmit={handleAdd}
        className="-mx-2 flex items-center gap-2.5 rounded-[var(--radius-control)] px-2 py-1 transition-colors focus-within:bg-surface-hover/55 hover:bg-surface-hover/40"
      >
        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-ink-muted">
          <Plus className="h-3.5 w-3.5" />
        </span>
        <input
          ref={addInputRef}
          type="text"
          value={newTitle}
          onChange={(event) => setNewTitle(event.target.value)}
          onKeyDown={handleAddKeyDown}
          placeholder={t.details.addSubtaskPlaceholder}
          aria-label={t.details.addSubtaskPlaceholder}
          className="h-5 min-w-0 flex-1 bg-transparent text-[var(--text-caption)] leading-5 text-ink-primary placeholder:text-ink-muted/80 focus:outline-none"
        />
        {newTitle.trim().length > 0 && (
          <button
            type="submit"
            onMouseDown={(event) => event.preventDefault()}
            className="inline-flex h-5 shrink-0 items-center rounded-[var(--radius-control)] bg-surface-hover px-2 text-[var(--text-micro)] font-medium text-ink-primary ring-1 ring-line transition-colors hover:bg-accent hover:text-accent-fg hover:ring-transparent"
          >
            {t.details.addSubtaskButton}
          </button>
        )}
      </form>
    </div>
  );
}
