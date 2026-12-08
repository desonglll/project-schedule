import { useDroppable } from '@dnd-kit/core';
import { ArrowUpToLine, Calendar, CalendarClock, GripVertical, RotateCcw } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { describeDeadline } from '@/domain/deadline';
import { QUEUE_DROP_ZONE_ID, SCHEDULE_DROP_ZONE_ID } from '@/domain/scheduleSort';
import { isTaskQueued, type ScheduleTask } from '@/domain/task';
import type { Locale, MessageCatalog } from '@/i18n';
import { useI18n } from '@/i18n/useI18n';

export interface DragIntent {
  label: string;
  tone: 'queue' | 'release';
}

export function computeDragIntent(
  draggingTask: ScheduleTask | null,
  overId: string | null,
  queued: ScheduleTask[],
  scheduled: ScheduleTask[],
  listMessages: MessageCatalog['list'],
): DragIntent | null {
  if (!draggingTask || !overId || draggingTask.id === overId) {
    return null;
  }

  const draggingIsQueued = isTaskQueued(draggingTask);

  if (overId === QUEUE_DROP_ZONE_ID) {
    return {
      label: draggingIsQueued ? listMessages.dragIntentAdjust(1) : listMessages.dragIntentJump(1),
      tone: 'queue',
    };
  }

  if (overId === SCHEDULE_DROP_ZONE_ID) {
    return draggingIsQueued ? { label: listMessages.dragIntentRelease, tone: 'release' } : null;
  }

  const overQueuedIndex = queued.findIndex((t) => t.id === overId);
  if (overQueuedIndex !== -1) {
    return {
      label: draggingIsQueued
        ? listMessages.dragIntentAdjust(overQueuedIndex + 1)
        : listMessages.dragIntentJump(overQueuedIndex + 1),
      tone: 'queue',
    };
  }

  if (draggingIsQueued) {
    return { label: listMessages.dragIntentRelease, tone: 'release' };
  }

  const activeAutoIndex = scheduled.findIndex((t) => t.id === draggingTask.id);
  const overAutoIndex = scheduled.findIndex((t) => t.id === overId);
  if (activeAutoIndex > overAutoIndex && overAutoIndex !== -1) {
    return { label: listMessages.dragIntentJump(queued.length + 1), tone: 'queue' };
  }

  return null;
}

interface DroppableZoneProps {
  id: string;
  activeTone: 'queue' | 'schedule';
  className?: string;
  children: ReactNode;
}

export function DroppableZone({ id, activeTone, className = '', children }: DroppableZoneProps) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const overClass = isOver
    ? activeTone === 'queue'
      ? 'ring-2 ring-queue-fg/40 bg-queue-bg/25'
      : 'ring-2 ring-ink-primary/20 bg-surface-subtle/50'
    : '';
  return (
    <div ref={setNodeRef} className={`transition-all duration-150 ${className} ${overClass}`}>
      {children}
    </div>
  );
}

interface ScheduleHeaderDropBarProps {
  count: number;
  dragEnabled: boolean;
  isDraggingScheduled: boolean;
  isDraggingQueued: boolean;
  allowDropToQueue: boolean;
}

/**
 * Fixed-height (h-7) section heading above the scheduled card that transforms in-place
 * into a queue drop target when dragging a scheduled task with an empty queue — 0px layout shift.
 */
export function ScheduleHeaderDropBar({
  count,
  dragEnabled,
  isDraggingScheduled,
  isDraggingQueued,
  allowDropToQueue,
}: ScheduleHeaderDropBarProps) {
  const { t } = useI18n();
  const { setNodeRef, isOver } = useDroppable({
    id: QUEUE_DROP_ZONE_ID,
    disabled: !allowDropToQueue,
  });

  if (allowDropToQueue && isDraggingScheduled) {
    return (
      <div
        ref={setNodeRef}
        className={`mb-2 flex h-7 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-dashed px-3 text-[var(--text-caption)] font-medium transition-colors ${
          isOver
            ? 'border-queue-fg bg-queue-bg text-queue-fg'
            : 'border-queue-line bg-queue-bg/70 text-queue-fg'
        }`}
      >
        <ArrowUpToLine className="h-3.5 w-3.5" />
        <span>{isOver ? t.list.dropToJumpRelease : t.list.dropToJumpPrompt}</span>
      </div>
    );
  }

  return (
    <div
      ref={allowDropToQueue ? setNodeRef : undefined}
      className="mb-2 flex h-7 items-center justify-between gap-3 px-1"
    >
      <div className="flex shrink-0 items-center gap-1.5 text-[var(--text-micro)] font-semibold uppercase tracking-[0.05em] text-ink-muted">
        <CalendarClock className="h-3.5 w-3.5 shrink-0" />
        <span className="whitespace-nowrap">{t.list.scheduledByDeadline}</span>
        <span className="font-normal tabular-nums opacity-80">{count}</span>
      </div>
      {(isDraggingQueued || isDraggingScheduled) && (
        <span className="hidden min-w-0 truncate text-[var(--text-micro)] text-ink-muted sm:inline">
          {isDraggingQueued
            ? t.list.scheduledHintRelease
            : dragEnabled
              ? t.list.scheduledHintDrag
              : t.list.scheduledHintStatic}
        </span>
      )}
    </div>
  );
}

export const TaskDragPreview = memo(function TaskDragPreview({
  task,
  now,
  locale,
  intent,
}: {
  task: ScheduleTask;
  now: Date;
  locale: Locale;
  intent: DragIntent | null;
}) {
  const meta = describeDeadline(task.deadline, now, locale);
  return (
    <div className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-line-strong bg-surface px-3.5 py-3 shadow-[var(--shadow-drag)] will-change-transform">
      <div className="flex min-w-0 items-center gap-2.5">
        <GripVertical className="h-4 w-4 shrink-0 text-ink-secondary" />
        <span className="truncate text-[var(--text-body)] font-medium text-ink-primary">
          {task.title}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {intent && (
          <span
            className={`inline-flex items-center gap-1 rounded-[var(--radius-pill)] border px-2 py-0.5 text-[var(--text-micro)] font-medium ${
              intent.tone === 'queue'
                ? 'border-queue-line bg-queue-bg text-queue-fg'
                : 'border-line bg-surface-subtle text-ink-secondary'
            }`}
          >
            {intent.tone === 'queue' ? (
              <ArrowUpToLine className="h-3 w-3" />
            ) : (
              <RotateCcw className="h-3 w-3" />
            )}
            {intent.label}
          </span>
        )}
        <span className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] border border-line bg-surface-subtle px-2.5 py-0.5 text-[var(--text-micro)] tabular-nums text-ink-secondary">
          <Calendar className="h-3 w-3" />
          {meta.compactLabel}
        </span>
      </div>
    </div>
  );
});
