import { describe, expect, it } from 'vitest';
import { createScheduleTask } from '../task.ts';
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
});
