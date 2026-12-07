import { normalizeQueueOrders } from '@/domain/scheduleSort';
import { isStarterTaskId, isUntouchedStarterTasks, type ScheduleTask } from '@/domain/task';

export type SyncReconcileAction = 'adopt_remote' | 'push_local' | 'merge_and_push';

export interface SyncReconcileResult {
  action: SyncReconcileAction;
  tasks: ScheduleTask[];
  mergedCount: number;
}

/**
 * Non-destructive reconciliation when the browser connects to the local REST API.
 * - Never wipes user-created browser tasks with untouched starter tasks from a fresh file.
 * - Preserves offline browser tasks if the user edited while disconnected from the API.
 * - Trusts the shared file as source of truth when the browser has no unsynced local edits.
 */
export function reconcileScheduleSync(input: {
  localTasks: readonly ScheduleTask[];
  remoteTasks: readonly ScheduleTask[];
  dirtySinceApiSync: boolean;
}): SyncReconcileResult {
  const { localTasks, remoteTasks, dirtySinceApiSync } = input;
  const localIsStarter = isUntouchedStarterTasks(localTasks);
  const remoteIsStarter = isUntouchedStarterTasks(remoteTasks);

  if (remoteIsStarter && !localIsStarter) {
    return {
      action: 'push_local',
      tasks: normalizeQueueOrders(localTasks),
      mergedCount: 0,
    };
  }

  if (dirtySinceApiSync && !localIsStarter) {
    const remoteIds = new Set(remoteTasks.map((task) => task.id));
    const localOnlyUserTasks = localTasks.filter(
      (task) => !remoteIds.has(task.id) && !isStarterTaskId(task.id),
    );
    if (localOnlyUserTasks.length > 0) {
      return {
        action: 'merge_and_push',
        tasks: normalizeQueueOrders([...remoteTasks, ...localOnlyUserTasks]),
        mergedCount: localOnlyUserTasks.length,
      };
    }
  }

  return {
    action: 'adopt_remote',
    tasks: normalizeQueueOrders(remoteTasks),
    mergedCount: 0,
  };
}
