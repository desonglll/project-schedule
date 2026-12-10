import type { ScheduleTask } from '@/domain/task';
import { parseImportedTasks, STORAGE_SCHEMA_VERSION } from './taskStorage';

export interface LocalFileWritable {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}

export interface LocalFileHandle {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<LocalFileWritable>;
}

interface PickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<LocalFileHandle>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<LocalFileHandle[]>;
}

const JSON_FILE_TYPES = [
  {
    description: 'Project Schedule JSON',
    accept: { 'application/json': ['.json'] },
  },
];

export function supportsLocalFilePicker(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const win = window as PickerWindow;
  return (
    typeof win.showSaveFilePicker === 'function' && typeof win.showOpenFilePicker === 'function'
  );
}

const pendingWrites = new WeakMap<LocalFileHandle, readonly ScheduleTask[]>();
const activeWriters = new WeakSet<LocalFileHandle>();

export async function writeTasksToFileHandle(
  handle: LocalFileHandle,
  tasks: readonly ScheduleTask[],
): Promise<boolean> {
  pendingWrites.set(handle, tasks);
  if (activeWriters.has(handle)) {
    return true;
  }
  activeWriters.add(handle);
  let lastOk = true;
  try {
    while (pendingWrites.has(handle)) {
      const nextTasks = pendingWrites.get(handle);
      pendingWrites.delete(handle);
      if (!nextTasks) break;
      try {
        const writable = await handle.createWritable();
        const payload = `${JSON.stringify(
          {
            version: STORAGE_SCHEMA_VERSION,
            updatedAt: new Date().toISOString(),
            tasks: nextTasks,
          },
          null,
          2,
        )}\n`;
        await writable.write(payload);
        await writable.close();
        lastOk = true;
      } catch {
        lastOk = false;
      }
    }
    return lastOk;
  } finally {
    activeWriters.delete(handle);
  }
}

export async function pickSaveScheduleFile(
  tasks: readonly ScheduleTask[],
): Promise<{ handle: LocalFileHandle; name: string } | null> {
  const win = window as PickerWindow;
  if (typeof win.showSaveFilePicker !== 'function') {
    return null;
  }
  const handle = await win.showSaveFilePicker({
    suggestedName: 'schedule.json',
    types: JSON_FILE_TYPES,
  });
  await writeTasksToFileHandle(handle, tasks);
  return { handle, name: handle.name };
}

export async function pickOpenScheduleFile(): Promise<{
  handle: LocalFileHandle;
  name: string;
  tasks: ScheduleTask[];
} | null> {
  const win = window as PickerWindow;
  if (typeof win.showOpenFilePicker !== 'function') {
    return null;
  }
  const [handle] = await win.showOpenFilePicker({
    multiple: false,
    types: JSON_FILE_TYPES,
  });
  if (!handle) {
    return null;
  }
  const file = await handle.getFile();
  const raw = await file.text();
  const tasks = parseImportedTasks(raw);
  return { handle, name: handle.name, tasks };
}
