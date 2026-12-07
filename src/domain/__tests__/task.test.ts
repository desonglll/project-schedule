import { describe, expect, it } from 'vitest';
import { describeDeadline, isValidIsoDate } from '@/domain/deadline';
import { applyTaskPatch, createScheduleTask, transitionTaskStatus } from '@/domain/task';

describe('deadline & task domain rules', () => {
  it('validates ISO calendar dates strictly', () => {
    expect(isValidIsoDate('2026-12-07')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('12/07/2026')).toBe(false);
  });

  it('classifies deadline urgency accurately', () => {
    expect(describeDeadline('2026-12-05', '2026-12-07')).toMatchObject({
      urgency: 'overdue',
      daysDiff: -2,
    });
    expect(describeDeadline('2026-12-07', '2026-12-07')).toMatchObject({
      urgency: 'today',
      daysDiff: 0,
    });
    expect(describeDeadline('2026-12-08', '2026-12-07')).toMatchObject({
      urgency: 'soon',
      daysDiff: 1,
    });
    expect(describeDeadline('2026-12-20', '2026-12-07')).toMatchObject({
      urgency: 'upcoming',
      daysDiff: 13,
    });
  });

  it('transitions status between todo, in_progress, and done cleanly', () => {
    const task = createScheduleTask(
      { title: '设计数据库索引', deadline: '2026-12-10' },
      '2026-12-07T08:00:00.000Z',
      't-1',
    );
    expect(task.status).toBe('todo');

    const inProgress = transitionTaskStatus(task, 'in_progress', '2026-12-07T09:00:00.000Z');
    expect(inProgress.status).toBe('in_progress');
    expect(inProgress.previousActiveStatus).toBe('in_progress');

    const patched = applyTaskPatch(
      inProgress,
      { title: '优化数据库复合索引', deadline: '2026-12-09' },
      '2026-12-07T10:00:00.000Z',
    );
    expect(patched.title).toBe('优化数据库复合索引');
    expect(patched.deadline).toBe('2026-12-09');
  });
});
