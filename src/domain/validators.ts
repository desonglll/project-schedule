/**
 * Zero-dependency runtime validators shared across FileTaskStore, REST API router,
 * and browser localStorage. Replaces heavy schema library overhead in CLI & Web bundles.
 */

import { isValidDeadline, normalizeDeadlineInput } from './deadline.ts';
import { normalizeProjectName, normalizeWorkItemName } from './project.ts';
import {
  type MilestoneSkillConfig,
  normalizeMilestoneSkillConfig,
  normalizeSkillMode,
  normalizeSkillRefList,
  normalizeSkillRules,
} from './skill.ts';
import type {
  ActiveTaskStatus,
  ScheduleTask,
  TaskAttachment,
  TaskFilter,
  TaskStatus,
  TaskSubtask,
} from './task.ts';

export interface ParseSuccess<T> {
  ok: true;
  data: T;
}

export interface ParseFailure {
  ok: false;
  error: string;
}

export type ParseResult<T> = ParseSuccess<T> | ParseFailure;

const VALID_STATUSES = new Set<string>(['todo', 'in_progress', 'blocked', 'in_review', 'done']);
const VALID_ACTIVE_STATUSES = new Set<string>(['todo', 'in_progress', 'blocked', 'in_review']);
const VALID_FILTERS = new Set<string>([
  'all',
  'active',
  'in_progress',
  'blocked',
  'in_review',
  'todo',
  'done',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && VALID_STATUSES.has(value);
}

export function isActiveTaskStatus(value: unknown): value is ActiveTaskStatus {
  return typeof value === 'string' && VALID_ACTIVE_STATUSES.has(value);
}

export function isTaskFilter(value: unknown): value is TaskFilter {
  return typeof value === 'string' && VALID_FILTERS.has(value);
}

export function parseTaskSubtask(input: unknown): ParseResult<TaskSubtask> {
  if (!isRecord(input)) {
    return { ok: false, error: 'Subtask must be an object' };
  }
  const { id, title, completed, createdAt } = input;
  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(title) ||
    typeof completed !== 'boolean' ||
    !isNonEmptyString(createdAt)
  ) {
    return { ok: false, error: 'Subtask is missing required fields' };
  }
  return { ok: true, data: { id, title, completed, createdAt } };
}

export function parseTaskSubtasks(input: unknown): ParseResult<TaskSubtask[]> {
  if (!Array.isArray(input)) {
    return { ok: false, error: 'subtasks must be an array' };
  }
  const list: TaskSubtask[] = [];
  for (const item of input) {
    const parsed = parseTaskSubtask(item);
    if (!parsed.ok) {
      return parsed;
    }
    list.push(parsed.data);
  }
  return { ok: true, data: list };
}

export function parseTaskAttachment(input: unknown): ParseResult<TaskAttachment> {
  if (!isRecord(input)) {
    return { ok: false, error: 'Attachment must be an object' };
  }
  const { id, name, mimeType, size, url, storageFileName, dataUrl, createdAt } = input;
  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(name) ||
    !isNonEmptyString(mimeType) ||
    typeof size !== 'number' ||
    !Number.isInteger(size) ||
    size < 0 ||
    !isNonEmptyString(url) ||
    !isNonEmptyString(createdAt)
  ) {
    return { ok: false, error: 'Attachment is missing required fields' };
  }
  if (storageFileName !== undefined && !isNonEmptyString(storageFileName)) {
    return { ok: false, error: 'Invalid attachment storageFileName' };
  }
  if (dataUrl !== undefined && typeof dataUrl !== 'string') {
    return { ok: false, error: 'Invalid attachment dataUrl' };
  }
  const att: TaskAttachment = {
    id,
    name,
    mimeType,
    size,
    url,
    createdAt,
  };
  if (storageFileName !== undefined) {
    att.storageFileName = storageFileName;
  }
  if (dataUrl !== undefined) {
    att.dataUrl = dataUrl;
  }
  return { ok: true, data: att };
}

export function parseTaskAttachments(input: unknown): ParseResult<TaskAttachment[]> {
  if (!Array.isArray(input)) {
    return { ok: false, error: 'attachments must be an array' };
  }
  const list: TaskAttachment[] = [];
  for (const item of input) {
    const parsed = parseTaskAttachment(item);
    if (!parsed.ok) {
      return parsed;
    }
    list.push(parsed.data);
  }
  return { ok: true, data: list };
}

export function parseScheduleTask(input: unknown): ParseResult<ScheduleTask> {
  if (!isRecord(input)) {
    return { ok: false, error: 'Task must be an object' };
  }
  const {
    id,
    title,
    deadline,
    status,
    previousActiveStatus,
    queueOrder,
    parentId,
    project,
    workItem,
    details,
    plan,
    subtasks,
    attachments,
    skills,
    skillRules,
    skillMode,
    createdAt,
    updatedAt,
    completedAt,
  } = input;

  if (!isNonEmptyString(id) || !isNonEmptyString(title)) {
    return { ok: false, error: 'Task requires non-empty id and title' };
  }
  if (typeof deadline !== 'string' || !isValidDeadline(deadline)) {
    return { ok: false, error: 'Invalid deadline datetime' };
  }
  if (!isTaskStatus(status)) {
    return { ok: false, error: 'Invalid task status' };
  }
  if (!isActiveTaskStatus(previousActiveStatus)) {
    return { ok: false, error: 'Invalid previousActiveStatus' };
  }
  if (
    queueOrder !== null &&
    (typeof queueOrder !== 'number' || !Number.isInteger(queueOrder) || queueOrder < 0)
  ) {
    return { ok: false, error: 'Invalid queueOrder' };
  }
  if (!isNonEmptyString(createdAt) || !isNonEmptyString(updatedAt)) {
    return { ok: false, error: 'Task requires createdAt and updatedAt' };
  }
  if (completedAt !== null && typeof completedAt !== 'string') {
    return { ok: false, error: 'Invalid completedAt' };
  }
  if (parentId !== undefined && parentId !== null && typeof parentId !== 'string') {
    return { ok: false, error: 'Invalid parentId' };
  }
  if (project !== undefined && project !== null && typeof project !== 'string') {
    return { ok: false, error: 'Invalid project' };
  }
  if (workItem !== undefined && workItem !== null && typeof workItem !== 'string') {
    return { ok: false, error: 'Invalid workItem' };
  }
  if (details !== undefined && typeof details !== 'string') {
    return { ok: false, error: 'Invalid details' };
  }
  if (plan !== undefined && typeof plan !== 'string') {
    return { ok: false, error: 'Invalid plan' };
  }

  let parsedSubtasks: TaskSubtask[] | undefined;
  if (subtasks !== undefined) {
    const subRes = parseTaskSubtasks(subtasks);
    if (!subRes.ok) {
      return subRes;
    }
    parsedSubtasks = subRes.data;
  }

  let parsedAttachments: TaskAttachment[] | undefined;
  if (attachments !== undefined) {
    const attRes = parseTaskAttachments(attachments);
    if (!attRes.ok) {
      return attRes;
    }
    parsedAttachments = attRes.data;
  }

  const task: ScheduleTask = {
    id,
    title,
    deadline: normalizeDeadlineInput(deadline),
    status,
    previousActiveStatus,
    queueOrder,
    createdAt,
    updatedAt,
    completedAt,
  };
  const normalizedParentId =
    typeof parentId === 'string' && parentId.trim().length > 0 ? parentId.trim() : undefined;
  if (normalizedParentId !== undefined) {
    task.parentId = normalizedParentId;
  }
  const normalizedProject = typeof project === 'string' ? normalizeProjectName(project) : undefined;
  if (normalizedProject !== undefined) {
    task.project = normalizedProject;
  }
  const normalizedWorkItem =
    typeof workItem === 'string' ? normalizeWorkItemName(workItem) : undefined;
  if (normalizedWorkItem !== undefined) {
    task.workItem = normalizedWorkItem;
  }
  if (details !== undefined) {
    task.details = details;
  }
  if (plan !== undefined) {
    task.plan = plan;
  }
  if (parsedSubtasks !== undefined) {
    task.subtasks = parsedSubtasks;
  }
  if (parsedAttachments !== undefined) {
    task.attachments = parsedAttachments;
  }
  if (skills !== undefined) {
    if (!Array.isArray(skills)) {
      return { ok: false, error: 'Invalid skills' };
    }
    const normalizedSkills = normalizeSkillRefList(skills);
    if (normalizedSkills.length > 0) {
      task.skills = normalizedSkills;
    }
  }
  if (skillRules !== undefined && skillRules !== null) {
    if (typeof skillRules !== 'string') {
      return { ok: false, error: 'Invalid skillRules' };
    }
    const normalizedRules = normalizeSkillRules(skillRules);
    if (normalizedRules !== undefined) {
      task.skillRules = normalizedRules;
    }
  }
  if (skillMode !== undefined && skillMode !== null) {
    const normalizedMode = normalizeSkillMode(skillMode);
    if (!normalizedMode) {
      return { ok: false, error: 'Invalid skillMode' };
    }
    if (normalizedMode === 'override') {
      task.skillMode = 'override';
    }
  }
  return { ok: true, data: task };
}

export function parseScheduleTaskArray(input: unknown): ParseResult<ScheduleTask[]> {
  if (!Array.isArray(input)) {
    return { ok: false, error: 'tasks must be an array' };
  }
  const tasks: ScheduleTask[] = [];
  for (const item of input) {
    const parsed = parseScheduleTask(item);
    if (!parsed.ok) {
      return parsed;
    }
    tasks.push(parsed.data);
  }
  return { ok: true, data: tasks };
}

export function parseScheduleDataFile(
  input: unknown,
  expectedVersion: number,
): ParseResult<{
  version: number;
  updatedAt?: string;
  tasks: ScheduleTask[];
  milestoneSkills?: MilestoneSkillConfig[];
}> {
  if (!isRecord(input)) {
    return { ok: false, error: 'Data file root must be an object' };
  }
  if (input.version !== expectedVersion) {
    return { ok: false, error: `Expected version ${expectedVersion}` };
  }
  if (input.updatedAt !== undefined && typeof input.updatedAt !== 'string') {
    return { ok: false, error: 'Invalid updatedAt' };
  }
  const tasksRes = parseScheduleTaskArray(input.tasks);
  if (!tasksRes.ok) {
    return tasksRes;
  }
  let milestoneSkills: MilestoneSkillConfig[] | undefined;
  if (input.milestoneSkills !== undefined) {
    if (!Array.isArray(input.milestoneSkills)) {
      return { ok: false, error: 'milestoneSkills must be an array' };
    }
    milestoneSkills = [];
    for (const rawConfig of input.milestoneSkills) {
      const normalized = normalizeMilestoneSkillConfig(rawConfig);
      if (normalized) {
        milestoneSkills.push(normalized);
      }
    }
  }
  return {
    ok: true,
    data: {
      version: expectedVersion,
      updatedAt: input.updatedAt,
      tasks: tasksRes.data,
      ...(milestoneSkills !== undefined ? { milestoneSkills } : {}),
    },
  };
}
