import type { ScheduleTask } from '@/domain/task';

const REQUEST_TIMEOUT_MS = 1800;

async function fetchWithTimeout(input: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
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
