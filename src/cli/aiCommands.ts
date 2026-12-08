import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ActiveTaskStatus, ScheduleTask, TaskStatus } from '../domain/task.ts';
import type { TaskRevision } from '../domain/taskHistory.ts';
import { isActiveTaskStatus } from '../domain/validators.ts';
import {
  type CreateSubtaskDraftInput,
  type CreateTaskServiceInput,
  type ScheduleService,
  ServiceError,
  type SubtaskMutationResult,
} from '../server/service.ts';
import { formatTaskLine } from './formatters.ts';

export interface AiCliContext {
  command: string;
  positionals: string[];
  values: Record<string, string | boolean | undefined>;
  apiUrl?: string;
  service: ScheduleService;
  callRemoteApi: <T>(endpoint: string, init?: RequestInit) => Promise<T>;
  emit: (data: unknown, text: string) => void;
}

function requireArg(value: string | undefined, label: string): string {
  if (!value?.trim()) {
    throw new ServiceError('MISSING_ARGUMENT', `Missing required argument: ${label}`, 400);
  }
  return value.trim();
}

function getWorkItemFlag(values: Record<string, string | boolean | undefined>): string | undefined {
  if (typeof values.milestone === 'string') return values.milestone;
  if (typeof values.group === 'string') return values.group;
  if (typeof values['work-item'] === 'string') return values['work-item'];
  return undefined;
}

function getIfUnmodifiedFlag(
  values: Record<string, string | boolean | undefined>,
): string | undefined {
  return typeof values['if-unmodified-since'] === 'string'
    ? values['if-unmodified-since'].trim() || undefined
    : undefined;
}

function getNoteFlag(values: Record<string, string | boolean | undefined>): string | undefined {
  return typeof values.note === 'string' ? values.note.trim() || undefined : undefined;
}

async function readStdinText(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parsePlanInputs(
  rawJson: string,
  defaults: { project?: string; workItem?: string },
): { localInputs: CreateTaskServiceInput[]; remotePayload: Record<string, unknown>[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new ServiceError('INVALID_JSON', 'Plan input must be valid JSON', 400);
  }
  const items = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { tasks?: unknown }).tasks)
      ? (parsed as { tasks: unknown[] }).tasks
      : null;
  if (!items) {
    throw new ServiceError(
      'VALIDATION_ERROR',
      'Plan JSON must be an array of tasks or { "tasks": [...] }',
      400,
    );
  }

  const localInputs: CreateTaskServiceInput[] = [];
  const remotePayload: Record<string, unknown>[] = [];

  items.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new ServiceError('VALIDATION_ERROR', `Plan item #${index + 1} must be an object`, 400);
    }
    const obj = entry as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    if (!title) {
      throw new ServiceError('VALIDATION_ERROR', `Plan item #${index + 1} requires title`, 400);
    }
    const rawStatus = obj.status;
    if (rawStatus !== undefined && !isActiveTaskStatus(rawStatus)) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        `Plan item #${index + 1} has invalid status: ${String(rawStatus)}`,
        400,
      );
    }

    let childTasks: CreateSubtaskDraftInput[] | undefined;
    if (Array.isArray(obj.subtasks)) {
      childTasks = [];
      for (const rawSub of obj.subtasks) {
        if (typeof rawSub === 'string') {
          const t = rawSub.trim();
          if (t) childTasks.push({ title: t });
        } else if (rawSub && typeof rawSub === 'object' && !Array.isArray(rawSub)) {
          const sObj = rawSub as Record<string, unknown>;
          const sTitle = typeof sObj.title === 'string' ? sObj.title.trim() : '';
          if (!sTitle) {
            throw new ServiceError(
              'VALIDATION_ERROR',
              `Plan item #${index + 1} subtask requires a non-empty title`,
              400,
            );
          }
          if (sObj.status !== undefined && !isActiveTaskStatus(sObj.status)) {
            throw new ServiceError(
              'VALIDATION_ERROR',
              `Plan item #${index + 1} subtask has invalid status: ${String(sObj.status)}`,
              400,
            );
          }
          childTasks.push({
            title: sTitle,
            deadline: typeof sObj.deadline === 'string' ? sObj.deadline : undefined,
            status: sObj.status as ActiveTaskStatus | undefined,
            details: typeof sObj.details === 'string' ? sObj.details : undefined,
          });
        } else {
          throw new ServiceError(
            'VALIDATION_ERROR',
            `Plan item #${index + 1} subtasks must be strings or objects`,
            400,
          );
        }
      }
    }

    const parentId =
      typeof obj.parentId === 'string' && obj.parentId.trim() ? obj.parentId.trim() : undefined;
    const project =
      typeof obj.project === 'string' && obj.project.trim() ? obj.project.trim() : defaults.project;
    const rawWi = obj.milestone ?? obj.workItem;
    const workItem = typeof rawWi === 'string' && rawWi.trim() ? rawWi.trim() : defaults.workItem;
    const deadline = typeof obj.deadline === 'string' ? obj.deadline : undefined;
    const jumpToFront = typeof obj.jumpToFront === 'boolean' ? obj.jumpToFront : undefined;
    const details = typeof obj.details === 'string' ? obj.details : undefined;

    localInputs.push({
      title,
      deadline,
      status: rawStatus as ActiveTaskStatus | undefined,
      jumpToFront,
      parentId,
      project,
      workItem,
      details,
      childTasks,
    });

    remotePayload.push({
      title,
      ...(deadline !== undefined ? { deadline } : {}),
      ...(rawStatus !== undefined ? { status: rawStatus } : {}),
      ...(jumpToFront !== undefined ? { jumpToFront } : {}),
      ...(parentId !== undefined ? { parentId } : {}),
      ...(project !== undefined ? { project } : {}),
      ...(workItem !== undefined ? { workItem } : {}),
      ...(details !== undefined ? { details } : {}),
      ...(childTasks && childTasks.length > 0 ? { subtasks: childTasks } : {}),
    });
  });

  return { localInputs, remotePayload };
}

export async function handleAiCliCommand(ctx: AiCliContext): Promise<boolean> {
  const { command, positionals, values, apiUrl, service, callRemoteApi, emit } = ctx;

  if (command === 'next') {
    const project = typeof values.project === 'string' ? values.project : undefined;
    const workItem = getWorkItemFlag(values);
    const parentId = typeof values.parent === 'string' ? values.parent : undefined;
    const includeInProgress = !values['todo-only'];

    if (apiUrl) {
      const params = new URLSearchParams();
      if (project) params.set('project', project);
      if (workItem) params.set('milestone', workItem);
      if (parentId) params.set('parentId', parentId);
      if (!includeInProgress) params.set('includeInProgress', 'false');
      const query = params.toString();
      const res = await callRemoteApi<{
        task: ScheduleTask | null;
        counts: { todo: number; inProgress: number; blocked: number; inReview: number };
        cursor: { updatedAt: string | null; revisionSeq: number | null; checkedAt: string };
      }>(`/api/v1/tasks/next${query ? `?${query}` : ''}`);
      const text = res.task
        ? `Next: ${formatTaskLine(res.task)}\nCursor: seq=${res.cursor.revisionSeq ?? 'local'} updatedAt=${res.cursor.updatedAt ?? ''}`
        : `No actionable tasks (blocked: ${res.counts.blocked}, in_review: ${res.counts.inReview}).`;
      emit(res, text);
      return true;
    }

    const res = await service.getNextTask({ project, workItem, parentId, includeInProgress });
    const payload = {
      task: res.task,
      counts: res.counts,
      cursor: {
        updatedAt: res.task?.updatedAt ?? null,
        revisionSeq: null,
        checkedAt: new Date().toISOString(),
      },
    };
    const text = res.task
      ? `Next: ${formatTaskLine(res.task)}\nUpdated: ${res.task.updatedAt}`
      : `No actionable tasks (blocked: ${res.counts.blocked}, in_review: ${res.counts.inReview}).`;
    emit(payload, text);
    return true;
  }

  if (command === 'start' || command === 'block' || command === 'review') {
    const id = requireArg(positionals[1], 'id');
    const targetStatus: TaskStatus =
      command === 'start' ? 'in_progress' : command === 'block' ? 'blocked' : 'in_review';
    const note = getNoteFlag(values) ?? (positionals.slice(2).join(' ').trim() || undefined);
    const ifUnmodifiedSince = getIfUnmodifiedFlag(values);

    const task = apiUrl
      ? (
          await callRemoteApi<{ task: ScheduleTask }>(
            `/api/v1/tasks/${encodeURIComponent(id)}/status`,
            {
              method: 'POST',
              body: JSON.stringify({ status: targetStatus, note, ifUnmodifiedSince }),
            },
          )
        ).task
      : await service.setTaskStatus(id, targetStatus, { note, ifUnmodifiedSince });

    emit({ task }, `Status updated: ${formatTaskLine(task)}`);
    return true;
  }

  if (command === 'note') {
    const id = requireArg(positionals[1], 'id');
    const noteText = requireArg(positionals.slice(2).join(' ') || getNoteFlag(values), 'note text');
    const ifUnmodifiedSince = getIfUnmodifiedFlag(values);

    const task = apiUrl
      ? (
          await callRemoteApi<{ task: ScheduleTask }>(
            `/api/v1/tasks/${encodeURIComponent(id)}/note`,
            {
              method: 'POST',
              body: JSON.stringify({ note: noteText, ifUnmodifiedSince }),
            },
          )
        ).task
      : await service.appendNote(id, noteText, { ifUnmodifiedSince });

    emit({ task }, `Note appended: ${formatTaskLine(task)}`);
    return true;
  }

  if (command === 'subtask') {
    const rawOp = requireArg(positionals[1], 'op (add|done|undone|toggle|rm)').toLowerCase();
    if (
      rawOp !== 'add' &&
      rawOp !== 'done' &&
      rawOp !== 'undone' &&
      rawOp !== 'toggle' &&
      rawOp !== 'rm'
    ) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'Subtask op must be add, done, undone, toggle, or rm',
        400,
      );
    }
    const op: 'add' | 'done' | 'undone' | 'toggle' | 'rm' = rawOp;
    const id = requireArg(positionals[2], 'task-id');
    const arg = requireArg(
      positionals.slice(3).join(' '),
      op === 'add' ? 'subtask title' : 'subtask index (1-based) or id',
    );
    const ifUnmodifiedSince = getIfUnmodifiedFlag(values);
    const rawDetails =
      typeof values.details === 'string'
        ? values.details
        : typeof values.desc === 'string'
          ? values.desc
          : undefined;
    const deadline = typeof values.deadline === 'string' ? values.deadline : undefined;
    const rawStatus =
      typeof values.status === 'string' && isActiveTaskStatus(values.status)
        ? (values.status as ActiveTaskStatus)
        : undefined;
    const payload =
      op === 'add'
        ? {
            op,
            title: arg,
            ...(rawDetails !== undefined ? { details: rawDetails } : {}),
            ...(deadline !== undefined ? { deadline } : {}),
            ...(rawStatus !== undefined ? { status: rawStatus } : {}),
            ifUnmodifiedSince,
          }
        : { op, target: arg, ifUnmodifiedSince };

    const res: SubtaskMutationResult = apiUrl
      ? await callRemoteApi<SubtaskMutationResult>(
          `/api/v1/tasks/${encodeURIComponent(id)}/subtasks`,
          { method: 'POST', body: JSON.stringify(payload) },
        )
      : await service.mutateSubtask(id, payload);

    const subs = res.subtasks ?? [];
    const doneCount = subs.filter((s) => s.status === 'done').length;
    const subLine = res.subtask ? `\n  ↳ ${formatTaskLine(res.subtask)}` : '';
    emit(res, `Subtasks (${doneCount}/${subs.length}): ${formatTaskLine(res.task)}${subLine}`);
    return true;
  }

  if (command === 'changes') {
    const since =
      typeof values.since === 'string' ? values.since.trim() : (positionals[1]?.trim() ?? '');
    if (apiUrl) {
      const qs = since ? `?since=${encodeURIComponent(since)}` : '';
      const res = await callRemoteApi<{
        latestSeq: number | null;
        checkedAt: string;
        hasChanges: boolean;
        revisions: TaskRevision[];
        changedTasks: ScheduleTask[];
      }>(`/api/v1/changes${qs}`);
      const lines: string[] = [
        `Latest seq: ${res.latestSeq ?? 'local'} | Changed: ${res.hasChanges ? 'yes' : 'no'} | Checked: ${res.checkedAt}`,
      ];
      for (const rev of res.revisions) {
        lines.push(
          `  #${rev.seq} [${rev.source}] ${rev.message} (+${rev.summary.added} ~${rev.summary.modified} -${rev.summary.removed})`,
        );
      }
      for (const t of res.changedTasks) {
        lines.push(`  * ${formatTaskLine(t)}`);
      }
      emit(res, lines.join('\n'));
      return true;
    }

    const allTasks = await service.listTasks();
    const changedTasks = since ? allTasks.filter((t) => t.updatedAt > since) : [];
    const res = {
      latestSeq: null,
      checkedAt: new Date().toISOString(),
      hasChanges: changedTasks.length > 0,
      revisions: [] as TaskRevision[],
      changedTasks,
    };
    const lines = [
      `Changed: ${res.hasChanges ? 'yes' : 'no'} (${changedTasks.length} tasks) | Checked: ${res.checkedAt}`,
      ...changedTasks.map((t) => `  * ${formatTaskLine(t)}`),
    ];
    emit(res, lines.join('\n'));
    return true;
  }

  if (command === 'plan') {
    const fileArg = positionals[1];
    const rawJson =
      fileArg && fileArg !== '-'
        ? await readFile(path.resolve(fileArg), 'utf8')
        : await readStdinText();
    if (!rawJson.trim()) {
      throw new ServiceError(
        'MISSING_ARGUMENT',
        'Provide a JSON file path (`sch plan plan.json`) or pipe JSON via stdin',
        400,
      );
    }
    const defaults = {
      project: typeof values.project === 'string' ? values.project.trim() || undefined : undefined,
      workItem: getWorkItemFlag(values)?.trim() || undefined,
    };
    const { localInputs, remotePayload } = parsePlanInputs(rawJson, defaults);

    const created = apiUrl
      ? (
          await callRemoteApi<{ created: ScheduleTask[]; count: number }>('/api/v1/tasks/batch', {
            method: 'POST',
            body: JSON.stringify({ tasks: remotePayload }),
          })
        ).created
      : await service.createBatchTasks(localInputs);

    emit(
      { created, count: created.length },
      `Planned ${created.length} ${created.length === 1 ? 'task' : 'tasks'}:\n${created
        .map((t) => `  ${formatTaskLine(t)}`)
        .join('\n')}`,
    );
    return true;
  }

  return false;
}
