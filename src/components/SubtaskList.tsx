import { Plus, X } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useRef, useState } from 'react';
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

  const completedCount = subtasks.filter((item) => item.completed).length;
  const pct = subtasks.length > 0 ? Math.round((completedCount / subtasks.length) * 100) : 0;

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

  const handleToggle = (subtaskId: string) => {
    onChange(
      subtasks.map((item) =>
        item.id === subtaskId ? { ...item, completed: !item.completed } : item,
      ),
    );
  };

  const handleRemove = (subtaskId: string) => {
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
      commitEdit(subtaskId);
    } else if (event.key === 'Escape') {
      setEditingId(null);
    }
  };

  return (
    <div className="space-y-1.5">
      {subtasks.length > 0 && (
        <div className="flex items-center gap-2 text-[var(--text-micro)] text-ink-muted">
          <span className="font-medium text-ink-secondary">{t.details.subtasksLabel}</span>
          <span className="tabular-nums">
            {completedCount}/{subtasks.length}
          </span>
          <div className="h-1 w-16 overflow-hidden rounded-full bg-line">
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
                className="group/sub flex min-h-[28px] items-center gap-2.5 rounded-[var(--radius-control)] py-0.5 pr-1 transition-colors hover:bg-surface-hover/55"
              >
                <label className="relative inline-flex shrink-0 cursor-pointer items-center justify-center">
                  <input
                    type="checkbox"
                    checked={item.completed}
                    onChange={() => handleToggle(item.id)}
                    aria-label={t.details.toggleSubtaskAria(item.title, item.completed)}
                    className="peer sr-only"
                  />
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded-[var(--radius-checkbox)] border transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-progress-fg ${
                      item.completed
                        ? 'border-done-fg bg-done-fg text-white'
                        : 'border-line-strong bg-surface hover:border-ink-primary'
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
                        />
                      </svg>
                    )}
                  </span>
                </label>

                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <input
                      type="text"
                      value={editingDraft}
                      onChange={(event) => setEditingDraft(event.target.value)}
                      onBlur={() => commitEdit(item.id)}
                      onKeyDown={(event) => handleEditKeyDown(event, item.id)}
                      className="h-6 w-full border-0 bg-transparent p-0 text-[var(--text-caption)] leading-6 text-ink-primary shadow-[inset_0_-1.5px_0_var(--color-accent)] focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(item.id);
                        setEditingDraft(item.title);
                      }}
                      className={`block h-6 w-full truncate text-left text-[var(--text-caption)] leading-6 transition-colors ${
                        item.completed ? 'text-ink-muted line-through' : 'text-ink-primary'
                      }`}
                    >
                      {item.title}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleRemove(item.id)}
                  aria-label={t.details.removeSubtaskAria(item.title)}
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-ink-muted opacity-70 transition-opacity hover:bg-overdue-bg hover:text-overdue-fg sm:opacity-0 sm:group-hover/sub:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={handleAdd} className="flex items-center gap-2.5">
        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-ink-muted">
          <Plus className="h-3.5 w-3.5" />
        </span>
        <input
          ref={addInputRef}
          type="text"
          value={newTitle}
          onChange={(event) => setNewTitle(event.target.value)}
          placeholder={t.details.addSubtaskPlaceholder}
          aria-label={t.details.addSubtaskPlaceholder}
          className="h-7 min-w-0 flex-1 bg-transparent text-[var(--text-caption)] text-ink-primary placeholder:text-ink-muted/80 focus:outline-none"
        />
        {newTitle.trim().length > 0 && (
          <button
            type="submit"
            className="inline-flex h-6 shrink-0 items-center rounded-[var(--radius-control)] bg-accent px-2 text-[var(--text-micro)] font-medium text-accent-fg transition-colors hover:bg-accent-hover"
          >
            {t.details.addSubtaskButton}
          </button>
        )}
      </form>
    </div>
  );
}
