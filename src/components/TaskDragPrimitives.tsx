import { useDroppable } from '@dnd-kit/core';
import { ArrowUpToLine, Calendar, GripVertical } from 'lucide-react';
import type { ReactNode } from 'react';
import { describeDeadline } from '@/domain/deadline';
import { QUEUE_DROP_ZONE_ID } from '@/domain/scheduleSort';
import type { ScheduleTask } from '@/domain/task';

interface DroppableSectionProps {
  id: string;
  activeTone: 'queue' | 'schedule';
  className: string;
  children: ReactNode;
}

export function DroppableSection({ id, activeTone, className, children }: DroppableSectionProps) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const highlightClass = isOver
    ? activeTone === 'queue'
      ? 'ring-2 ring-queue-fg/30'
      : 'ring-2 ring-ink-primary/15'
    : '';
  return (
    <section ref={setNodeRef} className={`${className} ${highlightClass}`}>
      {children}
    </section>
  );
}

export function EmptyQueueDropHint() {
  const { setNodeRef, isOver } = useDroppable({ id: QUEUE_DROP_ZONE_ID });
  return (
    <div
      ref={setNodeRef}
      className={`animate-row-enter flex items-center justify-center gap-2 rounded-[var(--radius-card)] border border-dashed px-4 py-3 text-[var(--text-caption)] font-medium transition-all ${
        isOver
          ? 'border-queue-fg bg-queue-bg text-queue-fg'
          : 'border-queue-line bg-queue-bg/55 text-queue-fg/80'
      }`}
    >
      <ArrowUpToLine className="h-3.5 w-3.5" />
      <span>{isOver ? '松开即可置顶插队' : '拖到这里置顶插队到优先队列'}</span>
    </div>
  );
}

export function TaskDragPreview({ task, todayIso }: { task: ScheduleTask; todayIso: string }) {
  const meta = describeDeadline(task.deadline, todayIso);
  return (
    <div className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-line-strong bg-surface px-3.5 py-3 shadow-[var(--shadow-drag)] ring-1 ring-ink-primary/5">
      <div className="flex min-w-0 items-center gap-2.5">
        <GripVertical className="h-4 w-4 shrink-0 text-ink-secondary" />
        <span className="truncate text-[var(--text-body)] font-medium text-ink-primary">
          {task.title}
        </span>
      </div>
      <span className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-pill)] border border-line bg-surface-subtle px-2.5 py-0.5 text-[var(--text-micro)] tabular-nums text-ink-secondary">
        <Calendar className="h-3 w-3" />
        {meta.shortDateLabel}
      </span>
    </div>
  );
}
