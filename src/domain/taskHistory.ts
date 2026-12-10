import { normalizeQueueOrders } from './scheduleSort.ts';
import {
  isStarterTaskId,
  isUntouchedStarterTasks,
  migrateLegacySubtasks,
  type ScheduleTask,
} from './task.ts';

export type RevisionSource = 'web' | 'cli' | 'api' | 'rollback';

export interface TaskFieldDelta {
  field:
    | 'title'
    | 'deadline'
    | 'status'
    | 'queueOrder'
    | 'parentId'
    | 'project'
    | 'workItem'
    | 'details'
    | 'plan'
    | 'subtasks'
    | 'attachments'
    | 'skills';
  before: string;
  after: string;
}

export interface TaskDiffEntry {
  kind: 'added' | 'modified' | 'removed';
  taskId: string;
  title: string;
  fields?: TaskFieldDelta[];
}

export interface TaskDiffSummary {
  added: number;
  modified: number;
  removed: number;
  entries: TaskDiffEntry[];
}

export interface TaskRevision {
  seq: number;
  createdAt: string;
  source: RevisionSource;
  message: string;
  summary: {
    added: number;
    modified: number;
    removed: number;
  };
  changes: TaskDiffEntry[];
  taskCount: number;
  tasks?: ScheduleTask[];
}

function normalizeQueueLabel(queueOrder: number | null): string {
  return queueOrder === null ? 'auto' : `#${queueOrder + 1}`;
}

function summarizeSubtasks(task: ScheduleTask): string {
  const list = task.subtasks ?? [];
  if (list.length === 0) {
    return '0';
  }
  const done = list.filter((s) => s.completed).length;
  return `${done}/${list.length}`;
}

function serializeSubtasksForCompare(task: ScheduleTask): string {
  const list = task.subtasks ?? [];
  return JSON.stringify(list.map((s) => [s.id, s.title, s.completed]));
}

function serializeAttachmentsForCompare(task: ScheduleTask): string {
  const list = task.attachments ?? [];
  return JSON.stringify(list.map((a) => [a.id, a.name, a.size]));
}

function serializeSkillsForCompare(task: ScheduleTask): string {
  return JSON.stringify({
    mode: task.skillMode ?? 'inherit',
    skills: (task.skills ?? []).map((s) => [s.name, s.path ?? '', s.note ?? '']),
    rules: task.skillRules ?? '',
  });
}

function summarizeSkills(task: ScheduleTask): string {
  const names = (task.skills ?? []).map((s) => s.name);
  const parts: string[] = [];
  if (task.skillMode === 'override') parts.push('override');
  if (names.length > 0) parts.push(names.join(', '));
  if (task.skillRules) parts.push(`${task.skillRules.length}c rules`);
  return parts.length > 0 ? parts.join(' · ') : 'none';
}

function diffTaskFields(before: ScheduleTask, after: ScheduleTask): TaskFieldDelta[] {
  const fields: TaskFieldDelta[] = [];
  if (before.title !== after.title) {
    fields.push({ field: 'title', before: before.title, after: after.title });
  }
  if (before.deadline !== after.deadline) {
    fields.push({ field: 'deadline', before: before.deadline, after: after.deadline });
  }
  if (before.status !== after.status) {
    fields.push({ field: 'status', before: before.status, after: after.status });
  }
  if (before.queueOrder !== after.queueOrder) {
    fields.push({
      field: 'queueOrder',
      before: normalizeQueueLabel(before.queueOrder),
      after: normalizeQueueLabel(after.queueOrder),
    });
  }
  if ((before.parentId ?? '') !== (after.parentId ?? '')) {
    fields.push({
      field: 'parentId',
      before: before.parentId ?? 'none',
      after: after.parentId ?? 'none',
    });
  }
  if ((before.project ?? '') !== (after.project ?? '')) {
    fields.push({
      field: 'project',
      before: before.project ?? 'none',
      after: after.project ?? 'none',
    });
  }
  if ((before.workItem ?? '') !== (after.workItem ?? '')) {
    fields.push({
      field: 'workItem',
      before: before.workItem ?? 'none',
      after: after.workItem ?? 'none',
    });
  }
  if ((before.details ?? '') !== (after.details ?? '')) {
    fields.push({
      field: 'details',
      before: before.details ? `${before.details.length} chars` : 'empty',
      after: after.details ? `${after.details.length} chars` : 'empty',
    });
  }
  if ((before.plan ?? '') !== (after.plan ?? '')) {
    fields.push({
      field: 'plan',
      before: before.plan ? `${before.plan.length} chars` : 'empty',
      after: after.plan ? `${after.plan.length} chars` : 'empty',
    });
  }
  if (serializeSubtasksForCompare(before) !== serializeSubtasksForCompare(after)) {
    fields.push({
      field: 'subtasks',
      before: summarizeSubtasks(before),
      after: summarizeSubtasks(after),
    });
  }
  if (serializeAttachmentsForCompare(before) !== serializeAttachmentsForCompare(after)) {
    fields.push({
      field: 'attachments',
      before: String(before.attachments?.length ?? 0),
      after: String(after.attachments?.length ?? 0),
    });
  }
  if (serializeSkillsForCompare(before) !== serializeSkillsForCompare(after)) {
    fields.push({
      field: 'skills',
      before: summarizeSkills(before),
      after: summarizeSkills(after),
    });
  }
  return fields;
}

export function computeTaskDiff(
  before: readonly ScheduleTask[],
  after: readonly ScheduleTask[],
): TaskDiffSummary {
  const beforeMap = new Map(before.map((t) => [t.id, t]));
  const afterMap = new Map(after.map((t) => [t.id, t]));
  const entries: TaskDiffEntry[] = [];
  let added = 0;
  let modified = 0;
  let removed = 0;

  for (const nextTask of after) {
    const prevTask = beforeMap.get(nextTask.id);
    if (!prevTask) {
      added += 1;
      entries.push({ kind: 'added', taskId: nextTask.id, title: nextTask.title });
      continue;
    }
    const fields = diffTaskFields(prevTask, nextTask);
    if (fields.length > 0) {
      modified += 1;
      entries.push({ kind: 'modified', taskId: nextTask.id, title: nextTask.title, fields });
    }
  }

  for (const prevTask of before) {
    if (!afterMap.has(prevTask.id)) {
      removed += 1;
      entries.push({ kind: 'removed', taskId: prevTask.id, title: prevTask.title });
    }
  }

  return { added, modified, removed, entries };
}

export function hasTaskDiff(diff: TaskDiffSummary): boolean {
  return diff.added > 0 || diff.modified > 0 || diff.removed > 0;
}

export function formatDiffCommitMessage(diff: TaskDiffSummary): string {
  if (!hasTaskDiff(diff)) {
    return 'No changes';
  }
  if (diff.entries.length === 1 && diff.entries[0]) {
    const entry = diff.entries[0];
    if (entry.kind === 'added') {
      return `Add "${entry.title}"`;
    }
    if (entry.kind === 'removed') {
      return `Delete "${entry.title}"`;
    }
    const fieldNames = (entry.fields ?? []).map((f) => f.field).join(', ');
    return fieldNames ? `Update "${entry.title}" (${fieldNames})` : `Update "${entry.title}"`;
  }
  const parts: string[] = [];
  if (diff.added > 0) parts.push(`+${diff.added} added`);
  if (diff.modified > 0) parts.push(`~${diff.modified} updated`);
  if (diff.removed > 0) parts.push(`-${diff.removed} removed`);
  return parts.join(', ');
}

export interface ThreeWayMergeResult {
  action: 'adopt_remote' | 'push_local' | 'merge_and_push';
  tasks: ScheduleTask[];
  changedLocally: boolean;
  needsPush: boolean;
  mergedCount: number;
}

function isTaskNewer(a: ScheduleTask, b: ScheduleTask): boolean {
  const msA = Date.parse(a.updatedAt);
  const msB = Date.parse(b.updatedAt);
  if (!Number.isNaN(msA) && !Number.isNaN(msB) && msA !== msB) {
    return msA > msB;
  }
  return a.updatedAt > b.updatedAt;
}

function tasksContentEqual(a: ScheduleTask, b: ScheduleTask): boolean {
  return diffTaskFields(a, b).length === 0;
}

/**
 * Git-style 3-way per-task merge using `base` (last synced snapshot), `local`, and `remote`.
 * - Preserves newly added tasks on both sides.
 * - Honors deletions relative to `base` unless the other side modified the task more recently.
 * - For concurrent edits on the same task, picks the version with the newer `updatedAt`.
 * - Protects non-starter local tasks from being wiped by a brand-new empty remote account.
 */
export function threeWayMergeTasks(input: {
  base: readonly ScheduleTask[] | null;
  local: readonly ScheduleTask[];
  remote: readonly ScheduleTask[];
  dirtySinceApiSync: boolean;
}): ThreeWayMergeResult {
  const { dirtySinceApiSync } = input;
  const base = input.base ? normalizeQueueOrders(migrateLegacySubtasks(input.base).tasks) : null;
  const local = normalizeQueueOrders(migrateLegacySubtasks(input.local).tasks);
  const remote = normalizeQueueOrders(migrateLegacySubtasks(input.remote).tasks);
  const localIsStarter = isUntouchedStarterTasks(local);
  const remoteIsStarter = isUntouchedStarterTasks(remote);

  // Brand-new empty cloud account or untouched starter file on first-ever sync (no baseline yet):
  // push user's real local tasks so first-time connection doesn't wipe local work.
  // Once a sync baseline (`base`) exists, never resurrect tasks over an intentional remote reset/clear.
  if (!base && (remoteIsStarter || remote.length === 0) && !localIsStarter && local.length > 0) {
    return {
      action: 'push_local',
      tasks: local,
      changedLocally: false,
      needsPush: true,
      mergedCount: 0,
    };
  }

  // If the client has no unsynced local mutations, always trust the remote source of truth.
  // This prevents stale or schema-migrated browser caches from pushing deleted tasks back.
  if (!dirtySinceApiSync) {
    return {
      action: 'adopt_remote',
      tasks: remote,
      changedLocally: hasTaskDiff(computeTaskDiff(local, remote)),
      needsPush: false,
      mergedCount: 0,
    };
  }

  // If no base snapshot yet (first sync after login on a populated account)
  if (!base) {
    if (!localIsStarter) {
      const remoteMap = new Map(remote.map((t) => [t.id, t]));
      const merged: ScheduleTask[] = [...remote];
      let mergedCount = 0;

      for (const localTask of local) {
        if (isStarterTaskId(localTask.id)) {
          continue;
        }
        const remoteTask = remoteMap.get(localTask.id);
        if (!remoteTask) {
          merged.push(localTask);
          mergedCount += 1;
        } else if (
          !tasksContentEqual(localTask, remoteTask) &&
          isTaskNewer(localTask, remoteTask)
        ) {
          const idx = merged.findIndex((t) => t.id === localTask.id);
          if (idx >= 0) {
            merged[idx] = localTask;
            mergedCount += 1;
          }
        }
      }

      if (mergedCount > 0) {
        const normalized = normalizeQueueOrders(migrateLegacySubtasks(merged).tasks);
        const needsPush = hasTaskDiff(computeTaskDiff(remote, normalized));
        return {
          action: needsPush ? 'merge_and_push' : 'adopt_remote',
          tasks: normalized,
          changedLocally: hasTaskDiff(computeTaskDiff(local, normalized)),
          needsPush,
          mergedCount: needsPush ? mergedCount : 0,
        };
      }
    }

    return {
      action: 'adopt_remote',
      tasks: remote,
      changedLocally: hasTaskDiff(computeTaskDiff(local, remote)),
      needsPush: false,
      mergedCount: 0,
    };
  }

  // Full 3-way merge with known `base`
  const baseMap = new Map(base.map((t) => [t.id, t]));
  const localMap = new Map(local.map((t) => [t.id, t]));
  const remoteMap = new Map(remote.map((t) => [t.id, t]));
  const allIds = new Set([...baseMap.keys(), ...localMap.keys(), ...remoteMap.keys()]);

  const merged: ScheduleTask[] = [];
  let localWins = 0;

  for (const id of allIds) {
    const b = baseMap.get(id);
    const l = localMap.get(id);
    const r = remoteMap.get(id);

    if (l && r) {
      if (tasksContentEqual(l, r)) {
        merged.push(r);
      } else if (b && tasksContentEqual(b, r)) {
        // Only local changed
        merged.push(l);
        localWins += 1;
      } else if (b && tasksContentEqual(b, l)) {
        // Only remote changed
        merged.push(r);
      } else if (isTaskNewer(l, r)) {
        // Both changed; local is newer
        merged.push(l);
        localWins += 1;
      } else {
        // Both changed; remote is newer or equal
        merged.push(r);
      }
    } else if (l && !r) {
      if (!b) {
        // Added locally
        merged.push(l);
        localWins += 1;
      } else if (!tasksContentEqual(b, l) && isTaskNewer(l, b)) {
        // Edited locally while deleted remotely -> keep local edit
        merged.push(l);
        localWins += 1;
      }
      // Otherwise: unchanged locally and deleted remotely -> honor remote deletion
    } else if (!l && r) {
      if (!b) {
        // Added remotely
        merged.push(r);
      } else if (!tasksContentEqual(b, r) && isTaskNewer(r, b)) {
        // Edited remotely while deleted locally -> keep remote edit
        merged.push(r);
      } else {
        // Deleted locally and unchanged remotely -> honor local deletion
        localWins += 1;
      }
    }
  }

  const normalized = normalizeQueueOrders(migrateLegacySubtasks(merged).tasks);
  const needsPush = hasTaskDiff(computeTaskDiff(remote, normalized));
  const changedLocally = hasTaskDiff(computeTaskDiff(local, normalized));

  return {
    action: needsPush ? (changedLocally ? 'merge_and_push' : 'push_local') : 'adopt_remote',
    tasks: normalized,
    changedLocally,
    needsPush,
    mergedCount: localWins,
  };
}
