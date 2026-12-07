import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { isValidDeadline, normalizeDeadlineInput } from '../domain/deadline.ts';
import { normalizeQueueOrders } from '../domain/scheduleSort.ts';
import { createStarterTasks, type ScheduleTask, TASK_STATUSES } from '../domain/task.ts';

export const DATA_FILE_VERSION = 1;

const scheduleTaskSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  deadline: z
    .string()
    .refine(isValidDeadline, 'Invalid deadline datetime')
    .transform((value) => normalizeDeadlineInput(value)),
  status: z.enum(TASK_STATUSES),
  previousActiveStatus: z.enum(['todo', 'in_progress']),
  queueOrder: z.number().int().nonnegative().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  completedAt: z.string().nullable(),
});

const dataFileSchema = z.object({
  version: z.literal(DATA_FILE_VERSION),
  updatedAt: z.string().optional(),
  tasks: z.array(scheduleTaskSchema),
});

export function resolveDataFilePath(overridePath?: string): string {
  if (overridePath?.trim()) {
    return path.resolve(overridePath.trim());
  }
  const fromEnv = process.env.SCHEDULE_DATA_FILE?.trim();
  if (fromEnv) {
    return path.resolve(fromEnv);
  }
  return path.join(os.homedir(), '.project-schedule', 'schedule.json');
}

export class FileTaskStore {
  readonly filePath: string;

  constructor(filePath: string = resolveDataFilePath()) {
    this.filePath = filePath;
  }

  async readTasks(): Promise<ScheduleTask[]> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      const result = dataFileSchema.safeParse(parsed);
      if (result.success) {
        return normalizeQueueOrders(result.data.tasks);
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') {
        throw error;
      }
    }

    const starter = createStarterTasks();
    await this.writeTasks(starter);
    return starter;
  }

  async writeTasks(tasks: readonly ScheduleTask[]): Promise<ScheduleTask[]> {
    const normalized = normalizeQueueOrders(tasks);
    const dir = path.dirname(this.filePath);
    await mkdir(dir, { recursive: true });

    const payload = {
      version: DATA_FILE_VERSION,
      updatedAt: new Date().toISOString(),
      tasks: normalized,
    };

    const tempPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    await rename(tempPath, this.filePath);
    return normalized;
  }
}
