import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { normalizeQueueOrders } from '../domain/scheduleSort.ts';
import type { ShareSnapshotPayload } from '../domain/shareFormat.ts';
import { type MilestoneSkillConfig, normalizeMilestoneSkillConfig } from '../domain/skill.ts';
import {
  createStarterTasks,
  createTaskId,
  migrateLegacySubtasks,
  type ScheduleTask,
  sanitizeAttachmentFileName,
  type TaskAttachment,
} from '../domain/task.ts';
import { parseScheduleDataFile } from '../domain/validators.ts';
import {
  STANDARD_CONFIG_FILE_NAME,
  STANDARD_DATA_DIR_NAME,
  STANDARD_DATA_FILE_NAME,
} from '../domain/version.ts';

export const DATA_FILE_VERSION = 1;
export type DataFileSource = 'flag' | 'env' | 'config' | 'default';

export interface DataFileResolution {
  dataFile: string;
  defaultDataFile: string;
  configFile: string;
  source: DataFileSource;
}

export interface DataFileInfo extends DataFileResolution {
  exists: boolean;
  taskCount: number;
}

export function expandUserPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed === '~') {
    return os.homedir();
  }
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.resolve(os.homedir(), trimmed.slice(2));
  }
  return path.resolve(trimmed);
}

export function getDefaultDataDir(): string {
  return path.join(os.homedir(), STANDARD_DATA_DIR_NAME);
}

export function getDefaultDataFilePath(): string {
  return path.join(getDefaultDataDir(), STANDARD_DATA_FILE_NAME);
}

export function getConfigFilePath(): string {
  const fromEnv = process.env.SCHEDULE_CONFIG_FILE?.trim();
  if (fromEnv) {
    return expandUserPath(fromEnv);
  }
  return path.join(getDefaultDataDir(), STANDARD_CONFIG_FILE_NAME);
}

function readConfiguredDataFileSync(configFile: string): string | null {
  try {
    if (!existsSync(configFile)) {
      return null;
    }
    const raw = readFileSync(configFile, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as { dataFile?: unknown }).dataFile === 'string'
    ) {
      const candidate = (parsed as { dataFile: string }).dataFile.trim();
      if (candidate) {
        return expandUserPath(candidate);
      }
    }
  } catch {
    // Ignore malformed config and fall back to default path
  }
  return null;
}

export async function saveConfiguredDataFile(nextPath: string | null): Promise<{
  configFile: string;
  dataFile: string;
  source: 'config' | 'default';
}> {
  const configFile = getConfigFilePath();
  const defaultDataFile = getDefaultDataFilePath();
  await mkdir(path.dirname(configFile), { recursive: true });

  const trimmed = nextPath?.trim() ?? '';
  const resolved = trimmed ? expandUserPath(trimmed) : defaultDataFile;
  const isDefault = resolved === defaultDataFile;

  const payload = isDefault
    ? { updatedAt: new Date().toISOString() }
    : { dataFile: resolved, updatedAt: new Date().toISOString() };

  const tempPath = `${configFile}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tempPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  await rename(tempPath, configFile);

  return {
    configFile,
    dataFile: resolved,
    source: isDefault ? 'default' : 'config',
  };
}

export function resolveDataFileLocation(overridePath?: string): DataFileResolution {
  const defaultDataFile = getDefaultDataFilePath();
  const configFile = getConfigFilePath();

  if (overridePath?.trim()) {
    return {
      dataFile: expandUserPath(overridePath),
      defaultDataFile,
      configFile,
      source: 'flag',
    };
  }
  const fromEnv = process.env.SCHEDULE_DATA_FILE?.trim();
  if (fromEnv) {
    return {
      dataFile: expandUserPath(fromEnv),
      defaultDataFile,
      configFile,
      source: 'env',
    };
  }
  const fromConfig = readConfiguredDataFileSync(configFile);
  if (fromConfig) {
    return {
      dataFile: fromConfig,
      defaultDataFile,
      configFile,
      source: fromConfig === defaultDataFile ? 'default' : 'config',
    };
  }
  return {
    dataFile: defaultDataFile,
    defaultDataFile,
    configFile,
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
    const result = parseScheduleDataFile(parsed, DATA_FILE_VERSION);
    return {
      ...resolution,
      exists: true,
      taskCount: result.ok ? result.data.tasks.length : 0,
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
    const result = parseScheduleDataFile(parsed, DATA_FILE_VERSION);
    if (result.ok) {
      return normalizeQueueOrders(result.data.tasks);
    }
  } catch {
    // Ignore missing or unreadable legacy file
  }
  return null;
}

export class FileTaskStore {
  filePath: string;
  source: DataFileSource;
  readonly defaultFilePath: string;
  readonly configFilePath: string;

  constructor(overridePath?: string) {
    const resolved = resolveDataFileLocation(overridePath);
    this.filePath = resolved.dataFile;
    this.source = resolved.source;
    this.defaultFilePath = resolved.defaultDataFile;
    this.configFilePath = resolved.configFile;
  }

  async switchStorageLocation(
    nextPath: string | null,
    options: { migrate?: boolean; persistConfig?: boolean } = {},
  ): Promise<{
    dataFile: string;
    defaultDataFile: string;
    configFile: string;
    source: DataFileSource;
    migrated: boolean;
    tasks: ScheduleTask[];
  }> {
    const migrate = options.migrate ?? true;
    const persistConfig = options.persistConfig ?? true;
    const previousPath = this.filePath;
    const targetPath = nextPath?.trim() ? expandUserPath(nextPath) : this.defaultFilePath;
    const targetExists = existsSync(targetPath);

    let migrated = false;
    if (migrate && !targetExists && previousPath !== targetPath && existsSync(previousPath)) {
      const existingTasks = await this.readTasks();
      const existingMilestoneSkills = await this.readMilestoneSkills();
      const targetStore = new FileTaskStore(targetPath);
      await targetStore.writeData(existingTasks, existingMilestoneSkills);
      migrated = true;
    }

    let nextSource: DataFileSource = targetPath === this.defaultFilePath ? 'default' : 'config';
    if (persistConfig) {
      const saved = await saveConfiguredDataFile(nextPath);
      nextSource = saved.source;
    }

    this.filePath = targetPath;
    this.source = nextSource;
    const tasks = await this.readTasks();

    return {
      dataFile: this.filePath,
      defaultDataFile: this.defaultFilePath,
      configFile: this.configFilePath,
      source: this.source,
      migrated,
      tasks,
    };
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
      const result = parseScheduleDataFile(parsed, DATA_FILE_VERSION);
      if (result.ok) {
        const migrated = migrateLegacySubtasks(result.data.tasks);
        return normalizeQueueOrders(migrated.tasks);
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

  getAttachmentsDir(): string {
    return path.join(path.dirname(this.filePath), 'attachments');
  }

  getSharesDir(): string {
    return path.join(path.dirname(this.filePath), 'shares');
  }

  async createShare(snapshot: Omit<ShareSnapshotPayload, 'id'>): Promise<ShareSnapshotPayload> {
    const id = `shr_${randomBytes(9).toString('base64url')}`;
    const createdAt = snapshot.createdAt || new Date().toISOString();
    const record: ShareSnapshotPayload = {
      ...snapshot,
      id,
      createdAt,
    };
    const sharesDir = this.getSharesDir();
    await mkdir(sharesDir, { recursive: true });
    const destPath = path.join(sharesDir, `${id}.json`);
    const tempPath = `${destPath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    await rename(tempPath, destPath);
    return record;
  }

  async getShare(shareId: string): Promise<ShareSnapshotPayload | null> {
    const clean = path.basename(shareId.trim());
    if (!clean || !/^[a-zA-Z0-9_-]{6,64}$/.test(clean)) {
      return null;
    }
    try {
      const raw = await readFile(path.join(this.getSharesDir(), `${clean}.json`), 'utf8');
      return JSON.parse(raw) as ShareSnapshotPayload;
    } catch {
      return null;
    }
  }

  async saveAttachment(input: {
    name: string;
    mimeType: string;
    bytes: Uint8Array;
  }): Promise<TaskAttachment> {
    const id = `att-${createTaskId().slice(0, 12)}`;
    const safeName = sanitizeAttachmentFileName(input.name);
    const storageFileName = `${id}-${safeName}`;
    const attachmentsDir = this.getAttachmentsDir();
    await mkdir(attachmentsDir, { recursive: true });

    const destPath = path.join(attachmentsDir, storageFileName);
    const tempPath = `${destPath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tempPath, input.bytes);
    await rename(tempPath, destPath);

    return {
      id,
      name: safeName,
      mimeType: input.mimeType || 'application/octet-stream',
      size: input.bytes.byteLength,
      url: `/api/v1/attachments/${encodeURIComponent(storageFileName)}`,
      storageFileName,
      createdAt: new Date().toISOString(),
    };
  }

  async readAttachmentBytes(storageFileName: string): Promise<Buffer | null> {
    const cleanName = path.basename(storageFileName);
    if (!cleanName || cleanName !== storageFileName || cleanName.includes('..')) {
      return null;
    }
    const targetPath = path.join(this.getAttachmentsDir(), cleanName);
    try {
      return await readFile(targetPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  async readMilestoneSkills(): Promise<MilestoneSkillConfig[]> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      const result = parseScheduleDataFile(parsed, DATA_FILE_VERSION);
      if (result.ok && result.data.milestoneSkills) {
        return result.data.milestoneSkills;
      }
      return [];
    } catch {
      return [];
    }
  }

  private async writeData(
    tasks: readonly ScheduleTask[],
    milestoneSkills: readonly MilestoneSkillConfig[],
  ): Promise<{ tasks: ScheduleTask[]; milestoneSkills: MilestoneSkillConfig[] }> {
    const normalized = normalizeQueueOrders(tasks);
    const normalizedSkills = milestoneSkills
      .map((item) => normalizeMilestoneSkillConfig(item))
      .filter((item): item is MilestoneSkillConfig => item !== null);
    const dir = path.dirname(this.filePath);
    await mkdir(dir, { recursive: true });

    const payload = {
      version: DATA_FILE_VERSION,
      updatedAt: new Date().toISOString(),
      tasks: normalized,
      ...(normalizedSkills.length > 0 ? { milestoneSkills: normalizedSkills } : {}),
    };

    const tempPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    await rename(tempPath, this.filePath);
    return { tasks: normalized, milestoneSkills: normalizedSkills };
  }

  async writeTasks(tasks: readonly ScheduleTask[]): Promise<ScheduleTask[]> {
    const existingSkills = await this.readMilestoneSkills();
    const res = await this.writeData(tasks, existingSkills);
    return res.tasks;
  }

  async writeMilestoneSkills(
    configs: readonly MilestoneSkillConfig[],
  ): Promise<MilestoneSkillConfig[]> {
    const existingTasks = await this.readTasks();
    const res = await this.writeData(existingTasks, configs);
    return res.milestoneSkills;
  }
}
