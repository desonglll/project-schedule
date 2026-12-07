import { describe, expect, it } from 'vitest';
import {
  describeDeadline,
  extractLocalDateTimeParts,
  isValidIsoDate,
  normalizeDeadlineInput,
} from '@/domain/deadline';
import { applyTaskPatch, createScheduleTask, transitionTaskStatus } from '@/domain/task';

describe('deadline & task domain rules', () => {
  it('validates ISO calendar dates and normalizes flexible deadline inputs', () => {
    expect(isValidIsoDate('2026-12-07')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);

    const now = new Date(2026, 11, 7, 13, 0, 0);
    const inTwoHours = normalizeDeadlineInput('+2h', now);
    expect(extractLocalDateTimeParts(inTwoHours)).toMatchObject({
      dateIso: '2026-12-07',
      timeLabel: '15:00',
    });

    const dateOnly = normalizeDeadlineInput('2026-12-09', now);
    expect(dateOnly).toBe('2026-12-09');
    expect(extractLocalDateTimeParts(dateOnly)).toMatchObject({
      dateIso: '2026-12-09',
      hasTime: false,
      timeLabel: null,
    });

    const relativeDays = normalizeDeadlineInput('+3d', now);
    expect(relativeDays).toBe('2026-12-10');

    const localDateTime = normalizeDeadlineInput('2026-12-09 14:30', now);
    expect(extractLocalDateTimeParts(localDateTime)).toMatchObject({
      dateIso: '2026-12-09',
      timeLabel: '14:30',
    });
  });

  it('classifies deadline urgency with hour/minute precision', () => {
    const now = new Date(2026, 11, 7, 13, 0, 0);

    expect(describeDeadline('2026-12-07T12:30', now)).toMatchObject({
      urgency: 'overdue',
      relativeLabel: '已逾期 30 分钟',
    });
    expect(describeDeadline('2026-12-07T15:00', now)).toMatchObject({
      urgency: 'today',
      relativeLabel: '2 小时后',
      compactLabel: '今天 15:00',
    });
    expect(describeDeadline('2026-12-08T09:30', now)).toMatchObject({
      urgency: 'soon',
      compactLabel: '明天 09:30',
    });
    expect(describeDeadline('2026-12-07', now)).toMatchObject({
      urgency: 'today',
      hasTime: false,
      compactLabel: '今天',
      relativeLabel: '今天截止',
      timeLabel: null,
    });
    expect(describeDeadline('2026-12-20T18:00', now)).toMatchObject({
      urgency: 'upcoming',
      hasTime: true,
    });
  });

  it('transitions status between todo, in_progress, and done cleanly', () => {
    const now = new Date(2026, 11, 7, 13, 0, 0);
    const task = createScheduleTask(
      { title: '设计数据库索引', deadline: '2026-12-10T18:00' },
      now,
      't-1',
    );
    expect(task.status).toBe('todo');

    const inProgress = transitionTaskStatus(task, 'in_progress', '2026-12-07T09:00:00.000Z');
    expect(inProgress.status).toBe('in_progress');
    expect(inProgress.previousActiveStatus).toBe('in_progress');

    const patched = applyTaskPatch(
      inProgress,
      { title: '优化数据库复合索引', deadline: '+3h' },
      now,
    );
    expect(patched.title).toBe('优化数据库复合索引');
    expect(extractLocalDateTimeParts(patched.deadline).timeLabel).toBe('16:00');
  });
});
