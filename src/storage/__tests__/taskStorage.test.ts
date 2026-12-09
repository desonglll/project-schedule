import { describe, expect, it } from 'vitest';
import { createScheduleTask, createStarterTasks } from '@/domain/task';
import { computeTaskDiff, hasTaskDiff, threeWayMergeTasks } from '@/domain/taskHistory';
import { LAST_SYNCED_TASKS_KEY, loadLastSyncedTasks } from '@/storage/localSyncMeta';
import { reconcileScheduleSync } from '@/storage/syncReconcile';
import {
  type KeyValueStorage,
  loadScheduleState,
  parseImportedTasks,
  STORAGE_BACKUP_KEY,
  STORAGE_KEY,
  saveScheduleState,
  serializeTasksForExport,
} from '@/storage/taskStorage';

class MemoryStorage implements KeyValueStorage {
  private readonly store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }
}

describe('taskStorage', () => {
  it('persists and reloads tasks and filter preference accurately', () => {
    const storage = new MemoryStorage();
    const task = createScheduleTask(
      { title: '联调支付回调', deadline: '2026-12-10', status: 'in_progress', jumpToFront: true },
      '2026-12-07T10:00:00.000Z',
      'task-persist-1',
    );

    expect(saveScheduleState({ tasks: [task], filter: 'in_progress' }, storage)).toBe(true);

    const loaded = loadScheduleState(storage);
    expect(loaded.filter).toBe('in_progress');
    expect(loaded.tasks).toHaveLength(1);
    expect(loaded.tasks[0]?.title).toBe('联调支付回调');
    expect(loaded.tasks[0]?.queueOrder).toBe(0);
  });

  it('backs up corrupted JSON and recovers valid tasks when partially malformed', () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, '{not-valid-json');

    const loaded = loadScheduleState(storage);
    expect(loaded.tasks.length).toBeGreaterThan(0);
    expect(loaded.filter).toBe('all');
    expect(storage.getItem(STORAGE_BACKUP_KEY)).toBe('{not-valid-json');

    const validTask = createScheduleTask(
      { title: '保留的有效任务', deadline: '2026-12-18' },
      '2026-12-07T10:00:00.000Z',
      'valid-1',
    );
    const partialPayload = JSON.stringify({
      version: 1,
      tasks: [validTask, { id: '', title: '' }],
    });
    storage.setItem(STORAGE_KEY, partialPayload);

    const recovered = loadScheduleState(storage);
    expect(recovered.tasks).toHaveLength(1);
    expect(recovered.tasks[0]?.id).toBe('valid-1');
    expect(recovered.dirtySinceApiSync).toBe(true);
    expect(storage.getItem(STORAGE_BACKUP_KEY)).toBe(partialPayload);
  });

  it('round-trips JSON export and import with schema validation', () => {
    const task = createScheduleTask(
      { title: '发布 v1.0', deadline: '2026-12-15' },
      '2026-12-07T10:00:00.000Z',
      'export-1',
    );
    const json = serializeTasksForExport([task]);
    const imported = parseImportedTasks(json);

    expect(imported).toHaveLength(1);
    expect(imported[0]?.id).toBe('export-1');
    expect(() => parseImportedTasks('{"tasks": [{"id": ""}]}')).toThrow();
  });

  it('migrates legacy embedded subtasks identically in loadScheduleState and loadLastSyncedTasks', () => {
    const storage = new MemoryStorage();
    const legacyParent = createScheduleTask(
      {
        title: 'Legacy parent task',
        deadline: '2026-12-22',
        project: 'jwork',
        subtasks: [
          {
            id: 'sub-legacy-1',
            title: 'Legacy child 1',
            completed: false,
            createdAt: '2026-12-08T09:26:16.590Z',
          },
          {
            id: 'sub-legacy-2',
            title: 'Legacy child 2',
            completed: true,
            createdAt: '2026-12-08T09:26:17.590Z',
          },
        ],
      },
      '2026-12-08T09:27:21.465Z',
      'parent-legacy-1',
    );

    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        tasks: [legacyParent],
        filter: 'all',
        dirtySinceApiSync: false,
      }),
    );
    storage.setItem(LAST_SYNCED_TASKS_KEY, JSON.stringify([legacyParent]));

    const localState = loadScheduleState(storage);
    const baseTasks = loadLastSyncedTasks(storage);

    expect(baseTasks).not.toBeNull();
    expect(localState.tasks).toHaveLength(3);
    expect(baseTasks).toHaveLength(3);
    expect(hasTaskDiff(computeTaskDiff(baseTasks ?? [], localState.tasks))).toBe(false);

    const remoteSurvivor = createScheduleTask(
      { title: 'Active remote task', deadline: '2026-12-25' },
      '2026-12-09T03:36:43.827Z',
      'survivor-1',
    );
    const merged = threeWayMergeTasks({
      base: baseTasks,
      local: localState.tasks,
      remote: [remoteSurvivor],
      dirtySinceApiSync: localState.dirtySinceApiSync ?? false,
    });
    expect(merged.action).toBe('adopt_remote');
    expect(merged.needsPush).toBe(false);
    expect(merged.tasks.map((t) => t.id)).toEqual(['survivor-1']);
  });
});

describe('reconcileScheduleSync', () => {
  it('migrates local browser tasks when connecting to a freshly initialized server file', () => {
    const localUserTask = createScheduleTask(
      { title: '对一下 minutex 热词', deadline: '2026-12-10' },
      '2026-12-07T10:00:00.000Z',
      'user-1',
    );
    const remoteStarter = createStarterTasks(new Date('2026-12-07T12:00:00.000Z'));

    const res = reconcileScheduleSync({
      localTasks: [localUserTask],
      remoteTasks: remoteStarter,
      dirtySinceApiSync: false,
    });
    expect(res.action).toBe('push_local');
    expect(res.tasks.map((t) => t.id)).toEqual(['user-1']);
  });

  it('merges offline local tasks when dirtySinceApiSync is true', () => {
    const remoteTask = createScheduleTask(
      { title: 'CLI 任务', deadline: '2026-12-11' },
      '2026-12-07T10:00:00.000Z',
      'cli-1',
    );
    const offlineTask = createScheduleTask(
      { title: '离线浏览器任务', deadline: '2026-12-12' },
      '2026-12-07T11:00:00.000Z',
      'web-offline-1',
    );

    const res = reconcileScheduleSync({
      localTasks: [remoteTask, offlineTask],
      remoteTasks: [remoteTask],
      dirtySinceApiSync: true,
    });
    expect(res.action).toBe('merge_and_push');
    expect(res.mergedCount).toBe(1);
    expect(res.tasks.map((t) => t.id).sort()).toEqual(['cli-1', 'web-offline-1']);
  });

  it('trusts remote source of truth when browser has no unsynced edits', () => {
    const keptTask = createScheduleTask(
      { title: '保留任务', deadline: '2026-12-11' },
      '2026-12-07T10:00:00.000Z',
      'cli-1',
    );
    const deletedInCli = createScheduleTask(
      { title: '已在 CLI 删除', deadline: '2026-12-12' },
      '2026-12-07T11:00:00.000Z',
      'cli-deleted',
    );

    const res = reconcileScheduleSync({
      localTasks: [keptTask, deletedInCli],
      remoteTasks: [keptTask],
      dirtySinceApiSync: false,
    });
    expect(res.action).toBe('adopt_remote');
    expect(res.tasks.map((t) => t.id)).toEqual(['cli-1']);
  });
});
