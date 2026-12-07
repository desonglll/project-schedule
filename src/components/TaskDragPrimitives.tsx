import { useDroppable } from '@dnd-kit/core';
import { ArrowUpToLine, Calendar, GripVertical, RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import { describeDeadline } from '@/domain/deadline';
import { QUEUE_DROP_ZONE_ID, SCHEDULE_DROP_ZONE_ID } from '@/domain/scheduleSort';
import { isTaskQueued, type ScheduleTask } from '@/domain/task';

export interface DragIntent {
  label: string;
  tone: 'queue' | 'release';
}

export function computeDragIntent(
  draggingTask: ScheduleTask | null,
  overId: string | null,
  queued: ScheduleTask[],
  scheduled: ScheduleTask[],
): DragIntent | null {
  if (!draggingTask || !overId || draggingTask.id === overId) {
    return null;
  }

  const draggingIsQueued = isTaskQueued(draggingTask);

  if (overId === QUEUE_DROP_ZONE_ID) {
    return {
      label: draggingIsQueued ? '调整至 #1' : '插队至 #1',
      tone: 'queue',
    };
  }

  if (overId === SCHEDULE_DROP_ZONE_ID) {
    return draggingIsQueued ? { label: '恢复截止日期排期', tone: 'release' } : null;
  }

  const overQueuedIndex = queued.findIndex((t) => t.id === overId);
  if (overQueuedIndex !== -1) {
    return {
      label: draggingIsQueued ? `调整至 #${overQueuedIndex + 1}` : `插队至 #${overQueuedIndex + 1}`,
      tone: 'queue',
    };
  }

  if (draggingIsQueued) {
    return { label: '恢复截止日期排期', tone: 'release' };
  }

  const activeAutoIndex = scheduled.findIndex((t) => t.id === draggingTask.id);
  const overAutoIndex = scheduled.findIndex((t) => t.id === overId);
  if (activeAutoIndex > overAutoIndex && overAutoIndex !== -1) {
    return { label: `插队至 #${queued.length + 1}`, tone: 'queue' };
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
      ? 'bg-queue-bg/35 ring-1 ring-inset ring-queue-fg/35'
      : 'bg-surface-subtle ring-1 ring-inset ring-ink-primary/15'
    : '';
  return (
    <div ref={setNodeRef} className={`transition-colors ${className} ${overClass}`}>
      {children}
    </div>
  );
}

export function EmptyQueueDropRail() {
  const { setNodeRef, isOver } = useDroppable({ id: QUEUE_DROP_ZONE_ID });
  return (
    <div
      ref={setNodeRef}
      className={`animate-row-enter flex items-center justify-center gap-2 border-b border-dashed px-4 py-2.5 text-[var(--text-caption)] font-medium transition-colors ${
        isOver
          ? 'border-queue-fg bg-queue-bg text-queue-fg'
          : 'border-queue-line bg-queue-bg/50 text-queue-fg/85'
      }`}
    >
      <ArrowUpToLine className="h-3.5 w-3.5" />
      <span>{isOver ? '松开即可置顶插队至 #1' : '拖至此处置顶插队'}</span>
    </div>
  );
}

export function TaskDragPreview({
  task,
  todayIso,
  intent,
}: {
  task: ScheduleTask;
  todayIso: string;
  intent: DragIntent | null;
}) {
  const meta = describeDeadline(task.deadline, todayIso);
  return (
    <div className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-line-strong bg-surface px-3.5 py-3 shadow-[var(--shadow-drag)] ring-1 ring-ink-primary/5">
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
          {meta.shortDateLabel}
        </span>
      </div>
    </div>
  );
}
