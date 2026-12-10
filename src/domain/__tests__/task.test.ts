import { describe, expect, it } from 'vitest';
import {
  compareDeadlines,
  describeDeadline,
  extractLocalDateTimeParts,
  isValidDeadline,
  isValidIsoDate,
  normalizeDeadlineInput,
  parseDeadlineMs,
} from '@/domain/deadline';
import { summarizeWorkItems } from '@/domain/project';
import { pickNextActionableTask } from '@/domain/scheduleSort';
import {
  applyTaskPatch,
  createScheduleTask,
  createSubtask,
  getSubtaskProgress,
  matchesTaskSearch,
  migrateLegacySubtasks,
  transitionTaskStatus,
} from '@/domain/task';
import { computeTaskDiff } from '@/domain/taskHistory';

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

  it('classifies deadline urgency with hour/minute precision across locales', () => {
    const now = new Date(2026, 11, 7, 13, 0, 0);

    // Default English
    expect(describeDeadline('2026-12-07T12:30', now)).toMatchObject({
      urgency: 'overdue',
      relativeLabel: '30m overdue',
    });
    expect(describeDeadline('2026-12-07T15:00', now)).toMatchObject({
      urgency: 'today',
      relativeLabel: 'in 2h',
      compactLabel: 'Today 15:00',
    });
    expect(describeDeadline('2026-12-07', now)).toMatchObject({
      urgency: 'today',
      hasTime: false,
      compactLabel: 'Today',
      relativeLabel: 'Due today',
      timeLabel: null,
    });

    // Chinese & Japanese locales
    expect(describeDeadline('2026-12-08T09:30', now, 'zh-CN')).toMatchObject({
      urgency: 'soon',
      compactLabel: '明天 09:30',
    });
    expect(describeDeadline('2026-12-07', now, 'ja')).toMatchObject({
      urgency: 'today',
      compactLabel: '今日',
      relativeLabel: '今日締切',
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

  it('supports optional parent workItem under project groups and tracks diff', () => {
    const now = new Date(2026, 11, 7, 13, 0, 0);
    const t1 = createScheduleTask(
      { title: '实现登录接口', project: 'MinuteX', workItem: '登录体系' },
      now,
      'w-1',
    );
    const t2 = createScheduleTask(
      { title: '补全登录单测', project: 'MinuteX', workItem: '登录体系' },
      now,
      'w-2',
    );
    const t3 = createScheduleTask({ title: '直接挂在项目下', project: 'MinuteX' }, now, 'w-3');

    expect(t1.project).toBe('MinuteX');
    expect(t1.workItem).toBe('登录体系');
    expect(t3.workItem).toBeUndefined();

    const t2Done = transitionTaskStatus(t2, 'done', now.toISOString());
    const summaries = summarizeWorkItems([t1, t2Done, t3], 'MinuteX');
    expect(summaries).toEqual([{ name: '登录体系', total: 2, active: 1, done: 1 }]);

    const cleared = applyTaskPatch(t1, { workItem: null }, now);
    expect(cleared.workItem).toBeUndefined();
    const diff = computeTaskDiff([t1], [cleared]);
    expect(diff.modified).toBe(1);
    expect(diff.entries[0]?.fields).toEqual([
      { field: 'workItem', before: '登录体系', after: 'none' },
    ]);
  });

  it('migrates legacy checklist subtasks into first-class child tasks and descends in pickNextActionableTask', () => {
    const now = new Date('2026-12-08T10:00:00+08:00');
    const parent = createScheduleTask(
      {
        title: 'Launch webhooks',
        project: 'Payments',
        workItem: 'M1 Webhooks',
        jumpToFront: true,
        subtasks: [
          { ...createSubtask('Verify signature', '2026-12-08T02:00:01.000Z'), completed: true },
          createSubtask('Add retry test', '2026-12-08T02:00:02.000Z'),
        ],
      },
      now,
      'parent-1',
    );

    const { tasks: migrated, migrated: didMigrate } = migrateLegacySubtasks([parent]);
    expect(didMigrate).toBe(true);
    expect(migrated).toHaveLength(3);
    const parentAfter = migrated.find((t) => t.id === 'parent-1');
    expect(parentAfter?.subtasks).toBeUndefined();

    const children = migrated.filter((t) => t.parentId === 'parent-1');
    expect(children).toHaveLength(2);
    expect(children[0]?.status).toBe('done');
    expect(children[1]?.status).toBe('todo');
    expect(children[1]?.project).toBe('Payments');
    expect(children[1]?.workItem).toBe('M1 Webhooks');

    if (!parentAfter) {
      throw new Error('Expected migrated parent task to exist');
    }
    const progress = getSubtaskProgress(parentAfter, migrated);
    expect(progress.completed).toBe(1);
    expect(progress.total).toBe(2);

    // pickNextActionableTask descends into the remaining todo child task!
    const next = pickNextActionableTask(migrated);
    expect(next?.title).toBe('Add retry test');
    expect(next?.parentId).toBe('parent-1');

    // Once all children are done, pickNextActionableTask returns the parent itself
    const allChildrenDone = migrated.map((t) =>
      t.parentId === 'parent-1' ? transitionTaskStatus(t, 'done', now.toISOString()) : t,
    );
    expect(pickNextActionableTask(allChildrenDone)?.id).toBe('parent-1');
  });

  it('breaks cyclic parentId links, flattens multi-level chains, and rejects self-parent patches', () => {
    const now = new Date('2026-12-08T10:00:00Z');
    const a = createScheduleTask({ title: 'Root A' }, now, 'a');
    const b = { ...createScheduleTask({ title: 'Node B' }, now, 'b'), parentId: 'a' };
    const c = { ...createScheduleTask({ title: 'Node C' }, now, 'c'), parentId: 'b' };
    const d = { ...createScheduleTask({ title: 'Node D' }, now, 'd'), parentId: 'c' };

    const flat = migrateLegacySubtasks([a, b, c, d]);
    expect(flat.migrated).toBe(true);
    expect(flat.tasks.find((t) => t.id === 'c')?.parentId).toBe('a');
    expect(flat.tasks.find((t) => t.id === 'd')?.parentId).toBe('a');

    // 2-node cycle A <-> B should break cleanly instead of hiding both tasks
    const cycA = { ...createScheduleTask({ title: 'Cyc A' }, now, 'ca'), parentId: 'cb' };
    const cycB = { ...createScheduleTask({ title: 'Cyc B' }, now, 'cb'), parentId: 'ca' };
    const broken = migrateLegacySubtasks([cycA, cycB]);
    expect(broken.migrated).toBe(true);
    expect(broken.tasks.find((t) => t.id === 'ca')?.parentId).toBeUndefined();
    expect(broken.tasks.find((t) => t.id === 'cb')?.parentId).toBeUndefined();

    // Self-parent patch is rejected
    const selfPatched = applyTaskPatch(a, { parentId: 'a' }, now);
    expect(selfPatched.parentId).toBeUndefined();
  });

  it('matches tasks consistently across title, details, plan, project, milestone, and subtasks', () => {
    const now = new Date('2026-12-08T10:00:00Z');
    const parent = createScheduleTask(
      {
        title: 'API Gateway',
        project: 'Infra',
        workItem: 'M2 Auth',
        details: 'Verify OAuth2 PKCE tokens',
        plan: '1. Add JWKS cache',
      },
      now,
      'p1',
    );
    const child = createScheduleTask(
      { title: 'Unit test refresh flow', details: 'Check 401 retry', parentId: 'p1' },
      now,
      'c1',
    );

    expect(matchesTaskSearch(parent, [child], 'gateway')).toBe(true);
    expect(matchesTaskSearch(parent, [child], 'pkce')).toBe(true);
    expect(matchesTaskSearch(parent, [child], 'jwks')).toBe(true);
    expect(matchesTaskSearch(parent, [child], 'infra')).toBe(true);
    expect(matchesTaskSearch(parent, [child], 'm2 auth')).toBe(true);
    expect(matchesTaskSearch(parent, [child], 'refresh flow')).toBe(true);
    expect(matchesTaskSearch(parent, [child], '401 retry')).toBe(true);
    expect(matchesTaskSearch(parent, [child], 'unrelated')).toBe(false);
  });

  it('handles padded/invalid deadlines and cross-midnight imminent deadlines safely', () => {
    expect(isValidDeadline('1')).toBe(false);
    expect(isValidDeadline('2026-12-09')).toBe(true);
    expect(parseDeadlineMs(' 2026-12-09 ')).toBe(parseDeadlineMs('2026-12-09'));
    expect(Number.isNaN(compareDeadlines('invalid', '2026-12-09'))).toBe(false);

    // 59m 30s should display as 1h rather than "in 60m"
    const nowLate = new Date(2026, 11, 7, 23, 0, 30);
    expect(describeDeadline('2026-12-08T00:00:00', nowLate).relativeLabel).toBe('in 1h');
    // At 23:00, due at 01:00 tomorrow (2h away) should stay urgent ("today", "in 2h")
    expect(describeDeadline('2026-12-08T01:00', new Date(2026, 11, 7, 23, 0, 0))).toMatchObject({
      urgency: 'today',
      relativeLabel: 'in 2h',
    });
  });
});
