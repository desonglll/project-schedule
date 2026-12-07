import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { isValidDeadline, normalizeDeadlineInput } from '../domain/deadline.ts';
import { normalizeQueueOrders } from '../domain/scheduleSort.ts';
import { createStarterTasks, type ScheduleTask, TASK_STATUSES } from '../domain/task.ts';
import { STANDARD_DATA_DIR_NAME, STANDARD_DATA_FILE_NAME } from '../domain/version.ts';

export const DATA_FILE_VERSION = 1;
export type DataFileSource = 'flag' | 'env' | 'default';

export interface DataFileResolution {
  dataFile: string;
  defaultDataFile: string;
  source: DataFileSource;
}

export interface DataFileInfo extends DataFileResolution {
  exists: boolean;
  taskCount: number;
}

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

export function getDefaultDataFilePath(): string {
  return path.join(os.homedir(), STANDARD_DATA_DIR_NAME, STANDARD_DATA_FILE_NAME);
}

export function resolveDataFileLocation(overridePath?: string): DataFileResolution {
  const defaultDataFile = getDefaultDataFilePath();
  if (overridePath?.trim()) {
    return {
      dataFile: path.resolve(overridePath.trim()),
      defaultDataFile,
      source: 'flag',
    };
  }
  const fromEnv = process.env.SCHEDULE_DATA_FILE?.trim();
  if (fromEnv) {
    return {
      dataFile: path.resolve(fromEnv),
      defaultDataFile,
      source: 'env',
    };
  }
  return {
    dataFile: defaultDataFile,
    defaultDataFile,
    source: 'default',
  };
}

export function resolveDataFilePath(overridePath?: string): string {
  return resolveDataFileLocation(overridePath).dataFile;
}

export async function inspectDataFileLocation(overridePath?: string): Promise<DataFileInfo> {
  const resolution = resolveDataFileLocation(overridePath);
  try {
    const raw = await readFile(resolution.dataFile, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    const result = dataFileSchema.safeParse(parsed);
    return {
      ...resolution,
      exists: true,
      taskCount: result.success ? result.data.tasks.length : 0,
    };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return { ...resolution, exists: false, taskCount: 0 };
    }
    return { ...resolution, exists: true, taskCount: 0 };
  }
}

async function tryReadLegacyDataFile(targetPath: string): Promise<ScheduleTask[] | null> {
  const legacyPath = path.resolve(process.cwd(), 'data', STANDARD_DATA_FILE_NAME);
  if (legacyPath === targetPath) {
    return null;
  }
  try {
    const raw = await readFile(legacyPath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    const result = dataFileSchema.safeParse(parsed);
    if (result.success) {
      return normalizeQueueOrders(result.data.tasks);
    }
  } catch {
    // Ignore missing or unreadable legacy file
  }
  return null;
}

export class FileTaskStore {
  readonly filePath: string;
  readonly source: DataFileSource;
  readonly defaultFilePath: string;

  constructor(overridePath?: string) {
    const resolved = resolveDataFileLocation(overridePath);
    this.filePath = resolved.dataFile;
    this.source = resolved.source;
    this.defaultFilePath = resolved.defaultDataFile;
  }

  async readTasks(): Promise<ScheduleTask[]> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error(`Data file is not valid JSON (refusing to overwrite): ${this.filePath}`);
      }
      const result = dataFileSchema.safeParse(parsed);
      if (result.success) {
        return normalizeQueueOrders(result.data.tasks);
      }
      throw new Error(
        `Data file does not match Project Schedule v${DATA_FILE_VERSION} schema (refusing to overwrite): ${this.filePath}`,
      );
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') {
        throw error;
      }
    }

    if (this.source === 'default') {
      const migrated = await tryReadLegacyDataFile(this.filePath);
      if (migrated) {
        await this.writeTasks(migrated);
        return migrated;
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
