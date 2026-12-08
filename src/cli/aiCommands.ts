import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  type MilestoneSkillConfig,
  normalizeSkillMode,
  normalizeSkillRef,
  normalizeSkillRefList,
  normalizeSkillRules,
  type ResolvedSkillContext,
  type SkillRef,
  type UpsertMilestoneSkillInput,
} from '../domain/skill.ts';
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
import {
  formatEffectiveSkillsText,
  formatMilestoneSkillConfig,
  formatTaskLine,
} from './formatters.ts';

export type CliFlagValue = string | boolean | (string | boolean)[] | undefined;

export interface AiCliContext {
  command: string;
  positionals: string[];
  values: Record<string, CliFlagValue>;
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

function getWorkItemFlag(values: Record<string, CliFlagValue>): string | undefined {
  if (typeof values.milestone === 'string') return values.milestone;
  if (typeof values.group === 'string') return values.group;
  if (typeof values['work-item'] === 'string') return values['work-item'];
  return undefined;
}

function getIfUnmodifiedFlag(values: Record<string, CliFlagValue>): string | undefined {
  return typeof values['if-unmodified-since'] === 'string'
    ? values['if-unmodified-since'].trim() || undefined
    : undefined;
}

function getNoteFlag(values: Record<string, CliFlagValue>): string | undefined {
  return typeof values.note === 'string' ? values.note.trim() || undefined : undefined;
}

export function extractSkillFlags(values: Record<string, CliFlagValue>): {
  hasSkillsFlag: boolean;
  skills: SkillRef[];
} {
  const rawList: string[] = [];
  let hasSkillsFlag = false;
  const repeated = values.skill;
  if (typeof repeated === 'string') {
    hasSkillsFlag = true;
    rawList.push(repeated);
  } else if (Array.isArray(repeated)) {
    hasSkillsFlag = true;
    for (const item of repeated) {
      if (typeof item === 'string') rawList.push(item);
    }
  }
  const csv = values.skills;
  if (typeof csv === 'string') {
    hasSkillsFlag = true;
    for (const part of csv.split(',')) {
      if (part.trim()) rawList.push(part.trim());
    }
  }
  return {
    hasSkillsFlag,
    skills: normalizeSkillRefList(rawList),
  };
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
): {
  localInputs: CreateTaskServiceInput[];
  remotePayload: Record<string, unknown>[];
  milestoneSkills?: UpsertMilestoneSkillInput[];
} {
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
            plan: typeof sObj.plan === 'string' ? sObj.plan : undefined,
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
    const plan = typeof obj.plan === 'string' ? obj.plan : undefined;
    const skills = Array.isArray(obj.skills) ? normalizeSkillRefList(obj.skills) : undefined;
    const skillRules =
      typeof obj.skillRules === 'string' ? normalizeSkillRules(obj.skillRules) : undefined;
    const skillMode = normalizeSkillMode(obj.skillMode);

    localInputs.push({
      title,
      deadline,
      status: rawStatus as ActiveTaskStatus | undefined,
      jumpToFront,
      parentId,
      project,
      workItem,
      details,
      plan,
      childTasks,
      skills,
      skillRules,
      skillMode,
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
      ...(plan !== undefined ? { plan } : {}),
      ...(childTasks && childTasks.length > 0 ? { subtasks: childTasks } : {}),
      ...(skills && skills.length > 0 ? { skills } : {}),
      ...(skillRules !== undefined ? { skillRules } : {}),
      ...(skillMode !== undefined ? { skillMode } : {}),
    });
  });

  let milestoneSkills: UpsertMilestoneSkillInput[] | undefined;
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const rawMs = (parsed as { milestoneSkills?: unknown }).milestoneSkills;
    const msEntries = Array.isArray(rawMs)
      ? rawMs
      : rawMs && typeof rawMs === 'object'
        ? [rawMs]
        : [];
    if (msEntries.length > 0) {
      milestoneSkills = [];
      for (const rawEntry of msEntries) {
        if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) continue;
        const mObj = rawEntry as Record<string, unknown>;
        const mWorkItem =
          typeof mObj.workItem === 'string'
            ? mObj.workItem.trim()
            : typeof mObj.milestone === 'string'
              ? mObj.milestone.trim()
              : (defaults.workItem ?? '');
        if (!mWorkItem) continue;
        const mProject =
          typeof mObj.project === 'string' && mObj.project.trim()
            ? mObj.project.trim()
            : defaults.project;
        milestoneSkills.push({
          project: mProject ?? null,
          workItem: mWorkItem,
          skills: Array.isArray(mObj.skills) ? normalizeSkillRefList(mObj.skills) : [],
          rules: typeof mObj.rules === 'string' ? mObj.rules : null,
        });
      }
    }
  }

  return { localInputs, remotePayload, milestoneSkills };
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
        effectiveSkills?: ResolvedSkillContext | null;
        counts: { todo: number; inProgress: number; blocked: number; inReview: number };
        cursor: { updatedAt: string | null; revisionSeq: number | null; checkedAt: string };
      }>(`/api/v1/tasks/next${query ? `?${query}` : ''}`);
      const skillsBlock = formatEffectiveSkillsText(res.effectiveSkills);
      const text = res.task
        ? [
            `Next: ${formatTaskLine(res.task)}`,
            ...(skillsBlock ? [skillsBlock] : []),
            ...(res.task.plan ? [`Plan:\n${res.task.plan}`] : []),
            `Cursor: seq=${res.cursor.revisionSeq ?? 'local'} updatedAt=${res.cursor.updatedAt ?? ''}`,
          ].join('\n')
        : `No actionable tasks (blocked: ${res.counts.blocked}, in_review: ${res.counts.inReview}).`;
      emit(res, text);
      return true;
    }

    const res = await service.getNextTask({ project, workItem, parentId, includeInProgress });
    const payload = {
      task: res.task,
      effectiveSkills: res.effectiveSkills,
      counts: res.counts,
      cursor: {
        updatedAt: res.task?.updatedAt ?? null,
        revisionSeq: null,
        checkedAt: new Date().toISOString(),
      },
    };
    const skillsBlock = formatEffectiveSkillsText(res.effectiveSkills);
    const text = res.task
      ? [
          `Next: ${formatTaskLine(res.task)}`,
          ...(skillsBlock ? [skillsBlock] : []),
          ...(res.task.plan ? [`Plan:\n${res.task.plan}`] : []),
          `Updated: ${res.task.updatedAt}`,
        ].join('\n')
      : `No actionable tasks (blocked: ${res.counts.blocked}, in_review: ${res.counts.inReview}).`;
    emit(payload, text);
    return true;
  }

  if (command === 'skill' || command === 'skills') {
    const sub = (positionals[1] ?? 'list').toLowerCase();
    const project =
      typeof values.project === 'string' ? values.project.trim() || undefined : undefined;
    const workItem = getWorkItemFlag(values)?.trim() || undefined;

    if (sub === 'list' || sub === 'ls') {
      const items = apiUrl
        ? (
            await callRemoteApi<{ items: MilestoneSkillConfig[] }>(
              `/api/v1/milestones/skills${
                project || workItem
                  ? `?${new URLSearchParams({
                      ...(project ? { project } : {}),
                      ...(workItem ? { milestone: workItem } : {}),
                    }).toString()}`
                  : ''
              }`,
            )
          ).items
        : await service.listMilestoneSkills({ project, workItem });
      const text =
        items.length > 0
          ? items.map((cfg) => formatMilestoneSkillConfig(cfg)).join('\n\n')
          : 'No milestone skills configured.';
      emit({ items, count: items.length }, text);
      return true;
    }

    const requiredMilestone = requireArg(workItem ?? positionals[2], 'milestone (-M <name>)');

    if (sub === 'show' || sub === 'get') {
      const item = apiUrl
        ? ((
            await callRemoteApi<{ items: MilestoneSkillConfig[] }>(
              `/api/v1/milestones/skills?${new URLSearchParams({
                ...(project ? { project } : {}),
                milestone: requiredMilestone,
              }).toString()}`,
            )
          ).items[0] ?? null)
        : await service.getMilestoneSkill(project, requiredMilestone);
      emit(
        { item },
        item
          ? formatMilestoneSkillConfig(item)
          : `No skills configured for "${requiredMilestone}".`,
      );
      return true;
    }

    if (sub === 'clear' || sub === 'rm-all' || sub === 'delete') {
      const deleted = apiUrl
        ? (
            await callRemoteApi<{ deleted: boolean }>(
              `/api/v1/milestones/skills?${new URLSearchParams({
                ...(project ? { project } : {}),
                milestone: requiredMilestone,
              }).toString()}`,
              { method: 'DELETE' },
            )
          ).deleted
        : await service.deleteMilestoneSkill(project, requiredMilestone);
      emit(
        { deleted },
        deleted
          ? `Cleared skills for milestone "${requiredMilestone}".`
          : `No skills were configured for "${requiredMilestone}".`,
      );
      return true;
    }

    if (sub === 'set') {
      const { hasSkillsFlag, skills } = extractSkillFlags(values);
      let rulesText =
        typeof values.rules === 'string'
          ? values.rules
          : typeof values['skill-rules'] === 'string'
            ? values['skill-rules']
            : undefined;
      if (typeof values['rules-file'] === 'string' && values['rules-file'].trim()) {
        rulesText = await readFile(path.resolve(values['rules-file'].trim()), 'utf8');
      }
      if (!hasSkillsFlag && rulesText === undefined) {
        throw new ServiceError(
          'MISSING_ARGUMENT',
          'Provide at least one of --skill, --skills, --rules, or --rules-file',
          400,
        );
      }
      const existing = apiUrl
        ? ((
            await callRemoteApi<{ items: MilestoneSkillConfig[] }>(
              `/api/v1/milestones/skills?${new URLSearchParams({
                ...(project ? { project } : {}),
                milestone: requiredMilestone,
              }).toString()}`,
            )
          ).items[0] ?? null)
        : await service.getMilestoneSkill(project, requiredMilestone);

      const payload: UpsertMilestoneSkillInput = {
        project: project ?? null,
        workItem: requiredMilestone,
        skills: hasSkillsFlag ? skills : (existing?.skills ?? []),
        rules: rulesText !== undefined ? rulesText : (existing?.rules ?? null),
      };
      const res = apiUrl
        ? await callRemoteApi<{ item: MilestoneSkillConfig | null; deleted: boolean }>(
            '/api/v1/milestones/skills',
            { method: 'PUT', body: JSON.stringify(payload) },
          )
        : await service.upsertMilestoneSkill(payload);
      emit(
        res,
        res.item
          ? `Updated milestone skills:\n${formatMilestoneSkillConfig(res.item)}`
          : `Cleared skills for milestone "${requiredMilestone}".`,
      );
      return true;
    }

    if (sub === 'add' || sub === 'remove' || sub === 'rm') {
      const skillNameArg = requireArg(workItem ? positionals[2] : positionals[3], 'skill name');
      const existing = apiUrl
        ? ((
            await callRemoteApi<{ items: MilestoneSkillConfig[] }>(
              `/api/v1/milestones/skills?${new URLSearchParams({
                ...(project ? { project } : {}),
                milestone: requiredMilestone,
              }).toString()}`,
            )
          ).items[0] ?? null)
        : await service.getMilestoneSkill(project, requiredMilestone);

      const currentSkills = existing?.skills ?? [];
      let nextSkills: SkillRef[];
      if (sub === 'add') {
        const ref =
          typeof values.path === 'string' || typeof values.note === 'string'
            ? normalizeSkillRef({
                name: skillNameArg,
                path: typeof values.path === 'string' ? values.path : undefined,
                note: typeof values.note === 'string' ? values.note : undefined,
              })
            : normalizeSkillRef(skillNameArg);
        if (!ref) {
          throw new ServiceError('VALIDATION_ERROR', 'Invalid skill name', 400);
        }
        nextSkills = [
          ...currentSkills.filter((s) => s.name.toLowerCase() !== ref.name.toLowerCase()),
          ref,
        ];
      } else {
        const targetLower = skillNameArg.toLowerCase();
        nextSkills = currentSkills.filter((s) => s.name.toLowerCase() !== targetLower);
      }

      const payload: UpsertMilestoneSkillInput = {
        project: project ?? null,
        workItem: requiredMilestone,
        skills: nextSkills,
        rules: existing?.rules ?? null,
      };
      const res = apiUrl
        ? await callRemoteApi<{ item: MilestoneSkillConfig | null; deleted: boolean }>(
            '/api/v1/milestones/skills',
            { method: 'PUT', body: JSON.stringify(payload) },
          )
        : await service.upsertMilestoneSkill(payload);
      emit(
        res,
        res.item
          ? `Updated milestone skills:\n${formatMilestoneSkillConfig(res.item)}`
          : `Cleared skills for milestone "${requiredMilestone}".`,
      );
      return true;
    }

    throw new ServiceError(
      'UNKNOWN_COMMAND',
      `Unknown skill subcommand "${sub}". Use: list, show, set, add, remove, clear`,
      400,
    );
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
    let rawPlan = typeof values.plan === 'string' ? values.plan : undefined;
    if (typeof values['plan-file'] === 'string' && values['plan-file'].trim()) {
      rawPlan = await readFile(path.resolve(values['plan-file'].trim()), 'utf8');
    }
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
            ...(rawPlan !== undefined ? { plan: rawPlan } : {}),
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
    const {
      localInputs,
      remotePayload,
      milestoneSkills: parsedMs,
    } = parsePlanInputs(rawJson, defaults);

    const { hasSkillsFlag, skills: flagSkills } = extractSkillFlags(values);
    const flagRules =
      typeof values.rules === 'string'
        ? values.rules
        : typeof values['skill-rules'] === 'string'
          ? values['skill-rules']
          : undefined;
    const allMilestoneSkills: UpsertMilestoneSkillInput[] = [...(parsedMs ?? [])];
    if (defaults.workItem && (hasSkillsFlag || flagRules !== undefined)) {
      allMilestoneSkills.push({
        project: defaults.project ?? null,
        workItem: defaults.workItem,
        skills: flagSkills,
        rules: flagRules ?? null,
      });
    }

    let created: ScheduleTask[];
    if (apiUrl) {
      created = (
        await callRemoteApi<{ created: ScheduleTask[]; count: number }>('/api/v1/tasks/batch', {
          method: 'POST',
          body: JSON.stringify({
            tasks: remotePayload,
            ...(allMilestoneSkills.length > 0 ? { milestoneSkills: allMilestoneSkills } : {}),
          }),
        })
      ).created;
    } else {
      created = await service.createBatchTasks(localInputs);
      for (const ms of allMilestoneSkills) {
        await service.upsertMilestoneSkill(ms);
      }
    }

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
