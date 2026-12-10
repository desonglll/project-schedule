import { describe, expect, it } from 'vitest';
import {
  addTaskWithQueueHandling,
  jumpTaskInQueue,
  moveQueuedTaskByOffset,
  normalizeQueueOrders,
  partitionScheduleTasks,
  QUEUE_DROP_ZONE_ID,
  releaseTaskFromQueue,
  reorderActiveTaskByDrop,
  SCHEDULE_DROP_ZONE_ID,
  sortTasksForSchedule,
} from '@/domain/scheduleSort';
import { createScheduleTask, type ScheduleTask, toggleTaskCompletion } from '@/domain/task';

function makeTask(
  id: string,
  deadline: string,
  options: {
    status?: 'todo' | 'in_progress' | 'done';
    queueOrder?: number | null;
    createdAt?: string;
  } = {},
): ScheduleTask {
  const createdAt = options.createdAt ?? `2026-12-01T00:00:00.000Z`;
  return {
    id,
    title: `任务 ${id}`,
    deadline,
    status: options.status ?? 'todo',
    previousActiveStatus: options.status === 'in_progress' ? 'in_progress' : 'todo',
    queueOrder: options.queueOrder ?? null,
    createdAt,
    updatedAt: createdAt,
    completedAt: options.status === 'done' ? createdAt : null,
  };
}

describe('scheduleSort', () => {
  it('sorts active non-queued tasks strictly by deadline ascending', () => {
    const tasks = [
      makeTask('late', '2026-12-20'),
      makeTask('early', '2026-12-08'),
      makeTask('mid', '2026-12-12'),
    ];

    const sorted = sortTasksForSchedule(tasks);
    expect(sorted.map((t) => t.id)).toEqual(['early', 'mid', 'late']);
  });

  it('places queued tasks ahead of deadline-sorted tasks and completed tasks last', () => {
    const tasks = [
      makeTask('done-early', '2026-12-01', { status: 'done' }),
      makeTask('auto-early', '2026-12-08'),
      makeTask('queued-2', '2026-12-25', { queueOrder: 1 }),
      makeTask('queued-1', '2026-12-30', { queueOrder: 0 }),
    ];

    const sorted = sortTasksForSchedule(tasks);
    expect(sorted.map((t) => t.id)).toEqual(['queued-1', 'queued-2', 'auto-early', 'done-early']);
  });

  it('supports jumping a task to the front and releasing it back to deadline sort', () => {
    const tasks = [
      makeTask('a', '2026-12-08'),
      makeTask('b', '2026-12-10'),
      makeTask('c', '2026-12-20'),
    ];

    const jumped = jumpTaskInQueue(tasks, 'c', 0, '2026-12-07T12:00:00.000Z');
    expect(sortTasksForSchedule(jumped).map((t) => t.id)).toEqual(['c', 'a', 'b']);

    const jumpedB = jumpTaskInQueue(jumped, 'b', 0, '2026-12-07T12:01:00.000Z');
    expect(sortTasksForSchedule(jumpedB).map((t) => t.id)).toEqual(['b', 'c', 'a']);

    const releasedB = releaseTaskFromQueue(jumpedB, 'b', '2026-12-07T12:02:00.000Z');
    expect(sortTasksForSchedule(releasedB).map((t) => t.id)).toEqual(['c', 'a', 'b']);
  });

  it('shifts existing queued tasks when adding a new task with jumpToFront', () => {
    const existing = [makeTask('q1', '2026-12-15', { queueOrder: 0 })];
    const urgent = createScheduleTask(
      { title: '紧急线上修复', deadline: '2026-12-22', jumpToFront: true },
      '2026-12-07T12:00:00.000Z',
      'urgent',
    );

    const next = addTaskWithQueueHandling(existing, urgent);
    const { queued } = partitionScheduleTasks(next);
    expect(queued.map((t) => [t.id, t.queueOrder])).toEqual([
      ['urgent', 0],
      ['q1', 1],
    ]);
  });

  it('reorders queued tasks by offset and drag-drop across buckets', () => {
    const tasks = [
      makeTask('q1', '2026-12-20', { queueOrder: 0 }),
      makeTask('q2', '2026-12-18', { queueOrder: 1 }),
      makeTask('auto1', '2026-12-09'),
      makeTask('auto2', '2026-12-14'),
    ];

    const movedDown = moveQueuedTaskByOffset(tasks, 'q1', 1);
    expect(partitionScheduleTasks(movedDown).queued.map((t) => t.id)).toEqual(['q2', 'q1']);

    // Drag auto2 upward past auto1 -> jumps into queue
    const draggedUp = reorderActiveTaskByDrop(tasks, 'auto2', 'auto1');
    expect(partitionScheduleTasks(draggedUp).queued.map((t) => t.id)).toEqual([
      'q1',
      'q2',
      'auto2',
    ]);

    // Drag q1 into auto-scheduled bucket -> releases q1 back to deadline order
    const draggedOut = reorderActiveTaskByDrop(tasks, 'q1', 'auto1');
    expect(partitionScheduleTasks(draggedOut).queued.map((t) => t.id)).toEqual(['q2']);
    expect(partitionScheduleTasks(draggedOut).scheduled.map((t) => t.id)).toEqual([
      'auto1',
      'auto2',
      'q1',
    ]);
  });

  it('removes a completed task from the jump queue cleanly', () => {
    const task = makeTask('q1', '2026-12-12', { status: 'in_progress', queueOrder: 0 });
    const done = toggleTaskCompletion(task, '2026-12-07T12:00:00.000Z');
    expect(done.status).toBe('done');
    expect(done.queueOrder).toBeNull();
    expect(done.previousActiveStatus).toBe('in_progress');

    const reopened = toggleTaskCompletion(done, '2026-12-07T12:05:00.000Z');
    expect(reopened.status).toBe('in_progress');
    expect(reopened.completedAt).toBeNull();
  });

  it('supports dropping onto explicit queued and scheduled section drop zones', () => {
    const tasks = [makeTask('a', '2026-12-08'), makeTask('b', '2026-12-15')];
    const intoQueue = reorderActiveTaskByDrop(tasks, 'b', QUEUE_DROP_ZONE_ID);
    expect(partitionScheduleTasks(intoQueue).queued.map((t) => t.id)).toEqual(['b']);

    const backToSchedule = reorderActiveTaskByDrop(intoQueue, 'b', SCHEDULE_DROP_ZONE_ID);
    expect(partitionScheduleTasks(backToSchedule).queued).toHaveLength(0);
    expect(partitionScheduleTasks(backToSchedule).scheduled.map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('never assigns priority queueOrder slots to child subtasks', () => {
    const parent = makeTask('parent', '2026-12-10', { queueOrder: 1 });
    const child: ScheduleTask = {
      ...makeTask('child', '2026-12-10', { queueOrder: 0 }),
      parentId: 'parent',
    };

    const normalized = normalizeQueueOrders([parent, child]);
    expect(normalized.find((t) => t.id === 'child')?.queueOrder).toBeNull();
    expect(normalized.find((t) => t.id === 'parent')?.queueOrder).toBe(0);

    const jumpedChild = jumpTaskInQueue(normalized, 'child', 0);
    expect(jumpedChild.find((t) => t.id === 'child')?.queueOrder).toBeNull();
  });
});
