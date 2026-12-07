import type { ScheduleTask, TaskAttachment } from '@/domain/task';

const REQUEST_TIMEOUT_MS = 1800;
const UPLOAD_TIMEOUT_MS = 12000;

async function fetchWithTimeout(
  input: string,
  init?: RequestInit,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export interface RemoteScheduleSnapshot {
  tasks: ScheduleTask[];
  dataFile: string | null;
}

export async function fetchRemoteSchedule(): Promise<RemoteScheduleSnapshot | null> {
  try {
    const response = await fetchWithTimeout('/api/v1/tasks');
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as {
      tasks?: ScheduleTask[];
      dataFile?: string;
    };
    if (!Array.isArray(payload.tasks)) {
      return null;
    }
    return {
      tasks: payload.tasks,
      dataFile: typeof payload.dataFile === 'string' ? payload.dataFile : null,
    };
  } catch {
    return null;
  }
}

export async function fetchRemoteTasks(): Promise<ScheduleTask[] | null> {
  const snapshot = await fetchRemoteSchedule();
  return snapshot ? snapshot.tasks : null;
}

export interface RemoteStorageUpdateResult {
  dataFile: string;
  defaultDataFile: string;
  configFile: string;
  source: 'flag' | 'env' | 'config' | 'default';
  migrated: boolean;
  tasks: ScheduleTask[];
}

export async function fetchRemoteStorageInfo(): Promise<{
  dataFile: string;
  defaultDataFile: string;
  source: 'flag' | 'env' | 'config' | 'default';
} | null> {
  try {
    const response = await fetchWithTimeout('/api/v1/storage');
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as {
      dataFile?: string;
      defaultDataFile?: string;
      source?: 'flag' | 'env' | 'config' | 'default';
    };
    if (!payload.dataFile) {
      return null;
    }
    return {
      dataFile: payload.dataFile,
      defaultDataFile: payload.defaultDataFile ?? payload.dataFile,
      source: payload.source ?? 'default',
    };
  } catch {
    return null;
  }
}

export async function updateRemoteStorageLocation(
  dataFile: string | null,
  migrate: boolean = true,
): Promise<RemoteStorageUpdateResult> {
  const response = await fetchWithTimeout('/api/v1/storage', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataFile, migrate }),
  });
  const payload = (await response.json()) as RemoteStorageUpdateResult & {
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(payload.error?.message ?? `HTTP ${response.status}`);
  }
  return payload;
}

export async function uploadAttachmentToApi(input: {
  name: string;
  mimeType: string;
  dataBase64: string;
}): Promise<TaskAttachment | null> {
  try {
    const response = await fetchWithTimeout(
      '/api/v1/attachments',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
      UPLOAD_TIMEOUT_MS,
    );
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as { attachment?: TaskAttachment };
    return payload.attachment ?? null;
  } catch {
    return null;
  }
}

export async function syncRemoteTasks(tasks: readonly ScheduleTask[]): Promise<boolean> {
  try {
    const response = await fetchWithTimeout('/api/v1/tasks/sync', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tasks }),
    });
    return response.ok;
  } catch {
    return false;
  }
}
