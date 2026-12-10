import { describe, expect, it } from 'vitest';
import { createScheduleTask, createStarterTasks, migrateLegacySubtasks } from '../task.ts';
import { computeTaskDiff, formatDiffCommitMessage, threeWayMergeTasks } from '../taskHistory.ts';

describe('taskHistory diff and 3-way merge', () => {
  it('computes structured added, modified, and removed task diffs', () => {
    const t1 = createScheduleTask(
      { title: 'Draft API spec', deadline: '2026-12-10' },
      '2026-12-08T01:00:00.000Z',
      't-1',
    );
    const t2 = createScheduleTask(
      { title: 'Old task', deadline: '2026-12-11' },
      '2026-12-08T01:00:00.000Z',
      't-2',
    );
    const t1Updated = {
      ...t1,
      title: 'Finalize API spec',
      status: 'in_progress' as const,
      updatedAt: '2026-12-08T02:00:00.000Z',
    };
    const t3 = createScheduleTask(
      { title: 'Ship release', deadline: '2026-12-12' },
      '2026-12-08T02:00:00.000Z',
      't-3',
    );

    const diff = computeTaskDiff([t1, t2], [t1Updated, t3]);
    expect(diff.added).toBe(1);
    expect(diff.modified).toBe(1);
    expect(diff.removed).toBe(1);
    expect(formatDiffCommitMessage(diff)).toBe('+1 added, ~1 updated, -1 removed');
    const modEntry = diff.entries.find((e) => e.kind === 'modified');
    expect(modEntry?.fields?.map((f) => f.field)).toEqual(['title', 'status']);
  });

  it('performs 3-way merge keeping additions from both sides, honoring deletions, and picking newer updatedAt', () => {
    const baseTaskA = createScheduleTask(
      { title: 'Task A', deadline: '2026-12-10' },
      '2026-12-08T01:00:00.000Z',
      'a',
    );
    const baseTaskB = createScheduleTask(
      { title: 'Task B (to delete locally)', deadline: '2026-12-11' },
      '2026-12-08T01:00:00.000Z',
      'b',
    );

    // Local edits A (newer), deletes B, adds C
    const localA = {
      ...baseTaskA,
      title: 'Task A (local newer)',
      updatedAt: '2026-12-08T05:00:00.000Z',
    };
    const localC = createScheduleTask(
      { title: 'Task C (local added)', deadline: '2026-12-12' },
      '2026-12-08T04:00:00.000Z',
      'c',
    );

    // Remote edits A (older than local), keeps B unchanged, adds D
    const remoteA = {
      ...baseTaskA,
      title: 'Task A (remote older)',
      updatedAt: '2026-12-08T03:00:00.000Z',
    };
    const remoteD = createScheduleTask(
      { title: 'Task D (remote added)', deadline: '2026-12-13' },
      '2026-12-08T04:00:00.000Z',
      'd',
    );

    const merged = threeWayMergeTasks({
      base: [baseTaskA, baseTaskB],
      local: [localA, localC],
      remote: [remoteA, baseTaskB, remoteD],
      dirtySinceApiSync: true,
    });

    expect(merged.needsPush).toBe(true);
    expect(merged.tasks.map((t) => t.id).sort()).toEqual(['a', 'c', 'd']);
    expect(merged.tasks.find((t) => t.id === 'a')?.title).toBe('Task A (local newer)');
  });

  it('protects local user tasks when connecting to a brand-new empty remote account', () => {
    const localTask = createScheduleTask(
      { title: 'My local task', deadline: '2026-12-10' },
      '2026-12-08T01:00:00.000Z',
      'local-1',
    );

    const res = threeWayMergeTasks({
      base: null,
      local: [localTask],
      remote: [],
      dirtySinceApiSync: false,
    });

    expect(res.action).toBe('push_local');
    expect(res.needsPush).toBe(true);
    expect(res.tasks).toHaveLength(1);
    expect(res.tasks[0]?.title).toBe('My local task');
  });

  it('does not resurrect deleted legacy embedded subtasks when local was migrated but base was legacy', () => {
    const legacyParent = createScheduleTask(
      {
        title: '单实例 jworkd 守护进程',
        deadline: '2026-12-22',
        project: 'jwork',
        workItem: 'M2 · 状态服务与存储',
        subtasks: [
          {
            id: 'sub-13d5a96b-94f',
            title: '实现每用户单实例锁与按需拉起机制',
            completed: false,
            createdAt: '2026-12-08T09:26:16.590Z',
          },
          {
            id: '',
            title: '无 ID 的历史遗留子任务',
            completed: true,
            createdAt: '2026-12-08T09:26:17.000Z',
          },
        ],
      },
      '2026-12-08T09:27:21.465Z',
      '98415fbe-5a3c-4e33-ba1b-11f9f4753277',
    );
    const activeParent = createScheduleTask(
      {
        title: '真机验收清单 A1–A9 全项实测',
        deadline: '2026-12-28',
        project: 'jwork',
        status: 'in_review',
        subtasks: [
          {
            id: 'sub-62db93e1-a08',
            title: '旧标题：真机实测 A4–A5',
            completed: false,
            createdAt: '2026-12-08T09:26:30.143Z',
          },
        ],
      },
      '2026-12-08T09:26:30.711Z',
      'ea754a42-e23e-4895-8fdc-87a200e5dce2',
    );

    // Local storage migrated legacy subtasks on load, plus user added one offline task
    const migratedLocal = migrateLegacySubtasks([legacyParent, activeParent]).tasks;
    const offlineNewTask = createScheduleTask(
      { title: 'Offline task created on stale tab', deadline: '2026-12-15' },
      '2026-12-09T07:19:00.000Z',
      'offline-1',
    );

    // Remote cleared legacyParent & its children, updated activeParent's child, and added remoteNew
    const remoteActiveChild = {
      ...createScheduleTask(
        {
          title: '真机实测 A4–A5 重启冷恢复',
          deadline: '2026-12-28',
          project: 'jwork',
          status: 'in_review',
          parentId: activeParent.id,
        },
        '2026-12-08T09:26:30.143Z',
        'sub-62db93e1-a08',
      ),
      updatedAt: '2026-12-08T13:46:42.607Z',
    };
    const migratedActiveParent = migrateLegacySubtasks([activeParent]).tasks[0];
    if (!migratedActiveParent) {
      throw new Error('Expected migrated active parent');
    }
    const remoteActiveParent = {
      ...migratedActiveParent,
      updatedAt: '2026-12-08T11:27:16.235Z',
    };
    const remoteNew = createScheduleTask(
      { title: 'Remote task', deadline: '2026-12-16' },
      '2026-12-09T07:08:48.143Z',
      'remote-1',
    );

    // Even when dirtySinceApiSync is true, normalizing base prevents resurrecting deleted legacy subtasks
    const mergedDirty = threeWayMergeTasks({
      base: [legacyParent, activeParent],
      local: [...migratedLocal, offlineNewTask],
      remote: [remoteActiveParent, remoteActiveChild, remoteNew],
      dirtySinceApiSync: true,
    });

    expect(mergedDirty.needsPush).toBe(true);
    expect(mergedDirty.tasks.map((t) => t.id).sort()).toEqual([
      activeParent.id,
      'offline-1',
      'remote-1',
      'sub-62db93e1-a08',
    ]);
    expect(mergedDirty.tasks.find((t) => t.id === 'sub-13d5a96b-94f')).toBeUndefined();
    expect(mergedDirty.tasks.find((t) => t.id === 'sub-62db93e1-a08')?.title).toBe(
      '真机实测 A4–A5 重启冷恢复',
    );
  });

  it('adopts remote directly without pushing when dirtySinceApiSync is false even with a base snapshot', () => {
    const baseTask = createScheduleTask(
      { title: 'Kept task', deadline: '2026-12-10' },
      '2026-12-08T01:00:00.000Z',
      'kept-1',
    );
    const staleExtraLocal = createScheduleTask(
      { title: 'Stale artifact task', deadline: '2026-12-10' },
      '2026-12-08T01:00:00.000Z',
      'stale-orphan-1',
    );
    const remoteOnly = createScheduleTask(
      { title: 'Fresh remote task', deadline: '2026-12-12' },
      '2026-12-09T05:00:00.000Z',
      'remote-only-1',
    );

    const res = threeWayMergeTasks({
      base: [baseTask],
      local: [baseTask, staleExtraLocal],
      remote: [remoteOnly],
      dirtySinceApiSync: false,
    });

    expect(res.action).toBe('adopt_remote');
    expect(res.needsPush).toBe(false);
    expect(res.changedLocally).toBe(true);
    expect(res.tasks.map((t) => t.id)).toEqual(['remote-only-1']);
  });

  it('honors an intentional remote reset-to-starter when a sync baseline already exists', () => {
    const realTask = createScheduleTask(
      { title: 'Existing synced task', deadline: '2026-12-10' },
      '2026-12-08T01:00:00.000Z',
      'real-1',
    );
    const starter = createStarterTasks(new Date('2026-12-09T10:00:00.000Z'), 'en');

    const res = threeWayMergeTasks({
      base: [realTask],
      local: [realTask],
      remote: starter,
      dirtySinceApiSync: false,
    });

    expect(res.action).toBe('adopt_remote');
    expect(res.needsPush).toBe(false);
    expect(res.tasks.map((t) => t.id)).toEqual(starter.map((t) => t.id));
  });
});
