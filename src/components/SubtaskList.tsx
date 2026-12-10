import { ChevronRight, FileText, Paperclip, Pencil, Plus, X } from 'lucide-react';
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { getChildTasks, isTaskCompleted, type ScheduleTask } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { useTaskStore } from '@/store/useTaskStore';
import { openTaskContextMenu } from '@/utils/openEntityContextMenu';
import { DeadlinePicker } from './DeadlinePicker';
import { TaskStatusBadge } from './TaskStatusBadge';

interface SubtaskListProps {
  parentTask: ScheduleTask;
  now?: Date;
  renderChildDetail?: (childTask: ScheduleTask) => ReactNode;
}

export function SubtaskList({ parentTask, now: propNow, renderChildDetail }: SubtaskListProps) {
  const { t } = useI18n();
  const tasks = useTaskStore((state) => state.tasks);
  const addTask = useTaskStore((state) => state.addTask);
  const updateTask = useTaskStore((state) => state.updateTask);
  const toggleComplete = useTaskStore((state) => state.toggleComplete);
  const setTaskStatus = useTaskStore((state) => state.setTaskStatus);
  const deleteTask = useTaskStore((state) => state.deleteTask);

  const [newTitle, setNewTitle] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [expandedChildId, setExpandedChildId] = useState<string | null>(null);
  const now = propNow ?? new Date();
  const addInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);

  const childTasks = useMemo(() => getChildTasks(tasks, parentTask.id), [tasks, parentTask.id]);

  const completedCount = childTasks.filter(isTaskCompleted).length;
  const inProgressCount = childTasks.filter((c) => c.status === 'in_progress').length;
  const blockedCount = childTasks.filter((c) => c.status === 'blocked').length;
  const inReviewCount = childTasks.filter((c) => c.status === 'in_review').length;
  const allCompleted = childTasks.length > 0 && completedCount === childTasks.length;
  const pct = childTasks.length > 0 ? Math.round((completedCount / childTasks.length) * 100) : 0;

  useEffect(() => {
    if (editingId && editInputRef.current) {
      const input = editInputRef.current;
      input.focus();
      const len = input.value.length;
      input.setSelectionRange(len, len);
    }
  }, [editingId]);

  useEffect(() => {
    if (expandedChildId && !childTasks.some((c) => c.id === expandedChildId)) {
      setExpandedChildId(null);
    }
  }, [childTasks, expandedChildId]);

  const handleAdd = (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed) {
      return;
    }
    addTask({
      title: trimmed,
      parentId: parentTask.id,
      project: parentTask.project,
      workItem: parentTask.workItem,
      deadline: parentTask.deadline,
    });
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

  const handleRemove = (childId: string) => {
    if (editingId === childId) setEditingId(null);
    if (expandedChildId === childId) setExpandedChildId(null);
    deleteTask(childId);
  };

  const commitEdit = (child: ScheduleTask) => {
    const trimmed = editingDraft.trim();
    if (trimmed && trimmed !== child.title) {
      updateTask(child.id, { title: trimmed });
    }
    setEditingId(null);
  };

  const handleEditKeyDown = (event: KeyboardEvent<HTMLInputElement>, child: ScheduleTask) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitEdit(child);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      setEditingId(null);
    }
  };

  return (
    <div className="space-y-1.5">
      {childTasks.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[var(--text-micro)]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-ink-secondary">{t.details.subtasksLabel}</span>
            <span
              className={`tabular-nums ${allCompleted ? 'font-medium text-done-fg' : 'text-ink-muted'}`}
            >
              {completedCount} / {childTasks.length}
            </span>
            {inProgressCount > 0 && (
              <span className="rounded-[var(--radius-pill)] bg-progress-bg px-1.5 py-0.5 text-[10px] font-medium text-progress-fg tabular-nums">
                {t.status.in_progress} {inProgressCount}
              </span>
            )}
            {blockedCount > 0 && (
              <span className="rounded-[var(--radius-pill)] bg-blocked-bg px-1.5 py-0.5 text-[10px] font-medium text-blocked-fg tabular-nums">
                {t.status.blocked} {blockedCount}
              </span>
            )}
            {inReviewCount > 0 && (
              <span className="rounded-[var(--radius-pill)] bg-review-bg px-1.5 py-0.5 text-[10px] font-medium text-review-fg tabular-nums">
                {t.status.in_review} {inReviewCount}
              </span>
            )}
          </div>
          <div className="h-1 w-20 overflow-hidden rounded-full bg-line/90">
            <div
              className="h-full rounded-full bg-done-fg transition-[width] duration-300 ease-[var(--ease-spring)]"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {childTasks.length > 0 && (
        <ul className="space-y-1">
          {childTasks.map((child) => {
            const isEditing = editingId === child.id;
            const isExpanded = expandedChildId === child.id;
            const completed = isTaskCompleted(child);
            const hasDetails = Boolean(child.details?.trim());
            const attachmentCount = child.attachments?.length ?? 0;

            return (
              <li
                key={child.id}
                onContextMenu={(event) => {
                  openTaskContextMenu(event, {
                    task: child,
                    isExpanded,
                    onToggleExpand: () =>
                      setExpandedChildId((prev) => (prev === child.id ? null : child.id)),
                    onDelete: () => {
                      if (expandedChildId === child.id) setExpandedChildId(null);
                      deleteTask(child.id);
                    },
                  });
                }}
                className={`-mx-2 rounded-[var(--radius-control)] transition-colors ${
                  isExpanded
                    ? 'border border-line/90 bg-surface shadow-[var(--shadow-card)]'
                    : isEditing
                      ? 'bg-surface ring-1 ring-line-strong/80 shadow-[var(--shadow-card)]'
                      : 'hover:bg-surface-hover/70'
                }`}
              >
                <div className="group/sub flex flex-wrap items-center gap-x-2 gap-y-1.5 px-2 py-1.5">
                  <div className="flex min-w-[160px] flex-1 items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedChildId((prev) => (prev === child.id ? null : child.id))
                      }
                      aria-expanded={isExpanded}
                      aria-label={child.title}
                      className="inline-flex h-5 w-4 shrink-0 items-center justify-center rounded-[4px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
                    >
                      <ChevronRight
                        className={`h-3.5 w-3.5 transition-transform duration-150 ${
                          isExpanded ? 'rotate-90 text-ink-primary' : ''
                        }`}
                      />
                    </button>

                    <label className="relative -m-1 inline-flex shrink-0 cursor-pointer items-center justify-center p-1">
                      <input
                        type="checkbox"
                        checked={completed}
                        onChange={() => toggleComplete(child.id)}
                        aria-label={t.details.toggleSubtaskAria(child.title, completed)}
                        className="peer sr-only"
                      />
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded-[var(--radius-checkbox)] border transition-all duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-progress-fg active:scale-90 ${
                          completed
                            ? 'animate-check-pop border-done-fg bg-done-fg text-on-semantic'
                            : 'border-line-strong bg-surface hover:border-ink-secondary'
                        }`}
                      >
                        {completed && (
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
                          onBlur={() => commitEdit(child)}
                          onKeyDown={(event) => handleEditKeyDown(event, child)}
                          className="block h-5 w-full border-0 bg-transparent p-0 text-[var(--text-caption)] leading-5 text-ink-primary focus:outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedChildId((prev) => (prev === child.id ? null : child.id))
                          }
                          onDoubleClick={(event) => {
                            event.stopPropagation();
                            setEditingId(child.id);
                            setEditingDraft(child.title);
                          }}
                          className="flex min-h-5 w-full items-center gap-1.5 text-left"
                        >
                          <span
                            className={`min-w-0 break-words text-[var(--text-caption)] leading-5 transition-colors ${
                              completed ? 'text-ink-muted line-through' : 'text-ink-primary'
                            }`}
                          >
                            {child.title}
                          </span>
                          {hasDetails && (
                            <FileText
                              className="h-3 w-3 shrink-0 text-ink-muted/75"
                              aria-hidden="true"
                            />
                          )}
                          {attachmentCount > 0 && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] text-ink-muted/80 tabular-nums">
                              <Paperclip className="h-2.5 w-2.5" aria-hidden="true" />
                              {attachmentCount}
                            </span>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="ml-auto flex shrink-0 items-center gap-1 pl-6 sm:pl-0">
                    <TaskStatusBadge
                      status={child.status}
                      onChange={(nextStatus) => setTaskStatus(child.id, nextStatus)}
                    />

                    <div className="hidden sm:block">
                      <DeadlinePicker
                        value={child.deadline}
                        now={now}
                        completed={completed}
                        onChange={(nextDeadline) =>
                          updateTask(child.id, { deadline: nextDeadline })
                        }
                        variant="badge"
                        align="right"
                      />
                    </div>

                    {!isEditing && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setEditingId(child.id);
                          setEditingDraft(child.title);
                        }}
                        aria-label={t.shortcuts.renameTask}
                        title={t.shortcuts.renameTask}
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted opacity-65 transition-all hover:bg-surface-hover hover:text-ink-primary sm:opacity-0 sm:group-hover/sub:opacity-100"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    )}

                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => handleRemove(child.id)}
                      aria-label={t.details.removeSubtaskAria(child.title)}
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-all hover:bg-overdue-bg hover:text-overdue-fg ${
                        isEditing || isExpanded
                          ? 'opacity-70'
                          : 'opacity-65 sm:opacity-0 sm:group-hover/sub:opacity-100'
                      }`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {isExpanded && renderChildDetail && (
                  <div className="border-t border-line/65 px-3 pb-2.5 pt-2">
                    <div className="mb-1.5 flex items-center justify-end sm:hidden">
                      <DeadlinePicker
                        value={child.deadline}
                        now={now}
                        completed={completed}
                        onChange={(nextDeadline) =>
                          updateTask(child.id, { deadline: nextDeadline })
                        }
                        variant="badge"
                        align="right"
                      />
                    </div>
                    {renderChildDetail(child)}
                  </div>
                )}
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
