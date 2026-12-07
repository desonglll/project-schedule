import { describe, expect, it } from 'vitest';
import { createScheduleTask } from '@/domain/task';
import {
  type KeyValueStorage,
  loadScheduleState,
  parseImportedTasks,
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

  it('falls back safely when stored data is corrupted', () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, '{not-valid-json');

    const loaded = loadScheduleState(storage);
    expect(loaded.tasks.length).toBeGreaterThan(0);
    expect(loaded.filter).toBe('all');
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
});
