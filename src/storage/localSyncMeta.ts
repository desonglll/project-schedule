import type { ScheduleTask } from '@/domain/task';
import {
  computeTaskDiff,
  formatDiffCommitMessage,
  hasTaskDiff,
  type RevisionSource,
  type TaskRevision,
} from '@/domain/taskHistory';

const AUTO_SYNC_KEY = 'project-schedule:auto-sync:v1';
const LAST_SYNCED_TASKS_KEY = 'project-schedule:last-synced-tasks:v1';
const LOCAL_REVISIONS_KEY = 'project-schedule:local-revisions:v1';
const MAX_LOCAL_REVISIONS = 40;

export function loadAutoSyncPreference(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }
  try {
    const raw = window.localStorage.getItem(AUTO_SYNC_KEY);
    if (raw === '0' || raw === 'false') {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

export function saveAutoSyncPreference(enabled: boolean): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(AUTO_SYNC_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function loadLastSyncedTasks(): ScheduleTask[] | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(LAST_SYNCED_TASKS_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ScheduleTask[]) : null;
  } catch {
    return null;
  }
}

export function saveLastSyncedTasks(tasks: readonly ScheduleTask[] | null): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (!tasks) {
      window.localStorage.removeItem(LAST_SYNCED_TASKS_KEY);
      return;
    }
    window.localStorage.setItem(LAST_SYNCED_TASKS_KEY, JSON.stringify(tasks));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalRevisions(): TaskRevision[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_REVISIONS_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as TaskRevision[]) : [];
  } catch {
    return [];
  }
}

export function appendLocalRevision(
  before: readonly ScheduleTask[],
  after: readonly ScheduleTask[],
  options: { source?: RevisionSource; message?: string } = {},
): TaskRevision[] {
  const existing = loadLocalRevisions();
  const diff = computeTaskDiff(before, after);
  if (!hasTaskDiff(diff)) {
    return existing;
  }
  const maxSeq = existing.reduce((acc, item) => Math.max(acc, item.seq), 0);
  const next: TaskRevision = {
    seq: maxSeq + 1,
    createdAt: new Date().toISOString(),
    source: options.source ?? 'web',
    message: options.message?.trim() || formatDiffCommitMessage(diff),
    summary: {
      added: diff.added,
      modified: diff.modified,
      removed: diff.removed,
    },
    changes: diff.entries,
    taskCount: after.length,
    tasks: [...after],
  };
  const updated = [next, ...existing].slice(0, MAX_LOCAL_REVISIONS);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_REVISIONS_KEY, JSON.stringify(updated));
    } catch {
      // If quota exceeded, keep fewer snapshots
      try {
        window.localStorage.setItem(LOCAL_REVISIONS_KEY, JSON.stringify(updated.slice(0, 10)));
      } catch {
        // Ignore storage quota errors
      }
    }
  }
  return updated;
}
