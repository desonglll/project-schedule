import { existsSync, type FSWatcher, watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import type { ShareSnapshotPayload } from '../domain/shareFormat.ts';
import {
  type MilestoneSkillConfig,
  normalizeMilestoneSkillConfig,
  normalizeSkillMode,
  normalizeSkillRefList,
  normalizeSkillRules,
  type SkillRef,
  type TaskSkillMode,
  type UpsertMilestoneSkillInput,
} from '../domain/skill.ts';
import {
  type ActiveTaskStatus,
  createSubtask,
  type ScheduleTask,
  type TaskAttachment,
  type TaskFilter,
  type TaskStatus,
  type TaskSubtask,
} from '../domain/task.ts';
import type { RevisionSource } from '../domain/taskHistory.ts';
import {
  isActiveTaskStatus,
  isTaskStatus,
  parseScheduleTaskArray,
  parseTaskAttachments,
  parseTaskSubtasks,
} from '../domain/validators.ts';
import { authenticateRequest, handleAuthRoute } from './authRoutes.ts';
import { ScheduleEventHub } from './eventHub.ts';
import { FileTaskStore, getDefaultDataDir, inspectDataFileLocation } from './fileStore.ts';
import { buildOpenApiSpec, renderApiDocsHtml } from './openapi.ts';
import {
  type CreateSubtaskDraftInput,
  type CreateTaskServiceInput,
  ScheduleService,
  ServiceError,
} from './service.ts';
import { SqliteScheduleStore } from './sqliteStore.ts';

function expectRecord(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ServiceError('VALIDATION_ERROR', '请求体必须是 JSON 对象', 400);
  }
  return input as Record<string, unknown>;
}

function isRecordObj(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseFlexibleSubtasks(input: unknown): TaskSubtask[] {
  if (!Array.isArray(input)) {
    throw new ServiceError('VALIDATION_ERROR', 'subtasks must be an array', 400);
  }
  if (input.every((item) => typeof item === 'string')) {
    const nowIso = new Date().toISOString();
    return input
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .map((s) => createSubtask(s, nowIso));
  }
  const res = parseTaskSubtasks(input);
  if (!res.ok) {
    throw new ServiceError('VALIDATION_ERROR', res.error, 400);
  }
  return res.data;
}

function parseChildTaskDrafts(input: unknown): {
  childTasks?: CreateSubtaskDraftInput[];
  legacySubtasks?: TaskSubtask[];
} {
  if (!Array.isArray(input)) {
    throw new ServiceError('VALIDATION_ERROR', 'subtasks must be an array', 400);
  }
  if (input.length === 0) {
    return {};
  }
  if (input.every((item) => typeof item === 'string')) {
    const drafts = input
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .map((title) => ({ title }));
    return { childTasks: drafts };
  }
  const legacyRes = parseTaskSubtasks(input);
  if (legacyRes.ok) {
    return { legacySubtasks: legacyRes.data };
  }
  const drafts: CreateSubtaskDraftInput[] = [];
  for (const raw of input) {
    if (!isRecordObj(raw) || typeof raw.title !== 'string' || !raw.title.trim()) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'Each subtask must be a string or an object with a non-empty title',
        400,
      );
    }
    if (raw.status !== undefined && !isActiveTaskStatus(raw.status)) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'subtask status must be todo, in_progress, blocked, or in_review',
        400,
      );
    }
    if (raw.deadline !== undefined && (typeof raw.deadline !== 'string' || !raw.deadline.trim())) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'subtask deadline must be a non-empty string',
        400,
      );
    }
    if (raw.details !== undefined && typeof raw.details !== 'string') {
      throw new ServiceError('VALIDATION_ERROR', 'subtask details must be a string', 400);
    }
    if (raw.plan !== undefined && typeof raw.plan !== 'string') {
      throw new ServiceError('VALIDATION_ERROR', 'subtask plan must be a string', 400);
    }
    if (raw.skills !== undefined && !Array.isArray(raw.skills)) {
      throw new ServiceError('VALIDATION_ERROR', 'subtask skills must be an array', 400);
    }
    if (
      raw.skillRules !== undefined &&
      raw.skillRules !== null &&
      typeof raw.skillRules !== 'string'
    ) {
      throw new ServiceError('VALIDATION_ERROR', 'subtask skillRules must be a string', 400);
    }
    if (
      raw.skillMode !== undefined &&
      raw.skillMode !== null &&
      !normalizeSkillMode(raw.skillMode)
    ) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'subtask skillMode must be inherit or override',
        400,
      );
    }
    drafts.push({
      title: raw.title.trim(),
      deadline: typeof raw.deadline === 'string' ? raw.deadline : undefined,
      status: raw.status as ActiveTaskStatus | undefined,
      details: typeof raw.details === 'string' ? raw.details : undefined,
      plan: typeof raw.plan === 'string' ? raw.plan : undefined,
      skills: Array.isArray(raw.skills) ? normalizeSkillRefList(raw.skills) : undefined,
      skillRules:
        typeof raw.skillRules === 'string' ? normalizeSkillRules(raw.skillRules) : undefined,
      skillMode: normalizeSkillMode(raw.skillMode),
    });
  }
  return { childTasks: drafts };
}

function parseCreateTaskBody(input: unknown): CreateTaskServiceInput {
  const obj = expectRecord(input);
  if (typeof obj.title !== 'string' || !obj.title.trim()) {
    throw new ServiceError('VALIDATION_ERROR', '标题不能为空', 400);
  }
  if (obj.deadline !== undefined && (typeof obj.deadline !== 'string' || !obj.deadline.trim())) {
    throw new ServiceError('VALIDATION_ERROR', '截止时间不能为空', 400);
  }
  if (obj.status !== undefined && !isActiveTaskStatus(obj.status)) {
    throw new ServiceError(
      'VALIDATION_ERROR',
      'status must be todo, in_progress, blocked, or in_review',
      400,
    );
  }
  if (obj.jumpToFront !== undefined && typeof obj.jumpToFront !== 'boolean') {
    throw new ServiceError('VALIDATION_ERROR', 'jumpToFront 必须是布尔值', 400);
  }
  if (obj.parentId !== undefined && obj.parentId !== null && typeof obj.parentId !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'parentId must be a string', 400);
  }
  if (obj.project !== undefined && obj.project !== null && typeof obj.project !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'project must be a string', 400);
  }
  const rawWorkItem = obj.workItem !== undefined ? obj.workItem : obj.milestone;
  if (rawWorkItem !== undefined && rawWorkItem !== null && typeof rawWorkItem !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'milestone / workItem must be a string', 400);
  }
  if (obj.details !== undefined && typeof obj.details !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'details 必须是字符串', 400);
  }
  if (obj.plan !== undefined && typeof obj.plan !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'plan 必须是字符串', 400);
  }
  let subtasks: TaskSubtask[] | undefined;
  let childTasks: CreateSubtaskDraftInput[] | undefined;
  if (obj.subtasks !== undefined) {
    const parsedSubs = parseChildTaskDrafts(obj.subtasks);
    subtasks = parsedSubs.legacySubtasks;
    childTasks = parsedSubs.childTasks;
  }
  let attachments: TaskAttachment[] | undefined;
  if (obj.attachments !== undefined) {
    const res = parseTaskAttachments(obj.attachments);
    if (!res.ok) {
      throw new ServiceError('VALIDATION_ERROR', res.error, 400);
    }
    attachments = res.data;
  }
  if (obj.skills !== undefined && !Array.isArray(obj.skills)) {
    throw new ServiceError('VALIDATION_ERROR', 'skills must be an array', 400);
  }
  if (
    obj.skillRules !== undefined &&
    obj.skillRules !== null &&
    typeof obj.skillRules !== 'string'
  ) {
    throw new ServiceError('VALIDATION_ERROR', 'skillRules must be a string', 400);
  }
  if (obj.skillMode !== undefined && obj.skillMode !== null && !normalizeSkillMode(obj.skillMode)) {
    throw new ServiceError('VALIDATION_ERROR', 'skillMode must be inherit or override', 400);
  }
  return {
    title: obj.title,
    deadline: obj.deadline,
    status: obj.status as ActiveTaskStatus | undefined,
    jumpToFront: obj.jumpToFront,
    parentId: typeof obj.parentId === 'string' ? obj.parentId : undefined,
    project: typeof obj.project === 'string' ? obj.project : undefined,
    workItem: typeof rawWorkItem === 'string' ? rawWorkItem : undefined,
    details: obj.details,
    plan: obj.plan,
    subtasks,
    childTasks,
    attachments,
    skills: Array.isArray(obj.skills) ? normalizeSkillRefList(obj.skills) : undefined,
    skillRules:
      typeof obj.skillRules === 'string' ? normalizeSkillRules(obj.skillRules) : undefined,
    skillMode: normalizeSkillMode(obj.skillMode),
  };
}

function parseCreateShareBody(input: unknown): Omit<ShareSnapshotPayload, 'id'> {
  const obj = expectRecord(input);
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) {
    throw new ServiceError('VALIDATION_ERROR', 'Share title is required', 400);
  }
  const tasksRes = parseScheduleTaskArray(obj.tasks);
  if (!tasksRes.ok) {
    throw new ServiceError('VALIDATION_ERROR', tasksRes.error, 400);
  }
  if (tasksRes.data.length === 0) {
    throw new ServiceError('VALIDATION_ERROR', 'At least one task is required to share', 400);
  }
  if (tasksRes.data.length > 500) {
    throw new ServiceError('VALIDATION_ERROR', 'Share snapshot supports up to 500 tasks', 400);
  }
  let milestoneSkills: MilestoneSkillConfig[] | undefined;
  if (Array.isArray(obj.milestoneSkills)) {
    milestoneSkills = obj.milestoneSkills
      .map((entry) => normalizeMilestoneSkillConfig(entry))
      .filter((entry): entry is MilestoneSkillConfig => entry !== null);
  }
  const rawOptions = isRecordObj(obj.options) ? obj.options : undefined;
  const options = rawOptions
    ? {
        includeSubtasks:
          typeof rawOptions.includeSubtasks === 'boolean' ? rawOptions.includeSubtasks : true,
        includeDetails:
          typeof rawOptions.includeDetails === 'boolean' ? rawOptions.includeDetails : true,
        includeSkills:
          typeof rawOptions.includeSkills === 'boolean' ? rawOptions.includeSkills : false,
      }
    : undefined;
  return {
    title: title.slice(0, 160),
    ...(typeof obj.subtitle === 'string' && obj.subtitle.trim()
      ? { subtitle: obj.subtitle.trim().slice(0, 240) }
      : {}),
    createdAt: new Date().toISOString(),
    tasks: tasksRes.data,
    ...(milestoneSkills && milestoneSkills.length > 0 ? { milestoneSkills } : {}),
    ...(options ? { options } : {}),
  };
}

function parseMilestoneSkillBody(input: unknown): UpsertMilestoneSkillInput {
  const obj = expectRecord(input);
  const rawWorkItem = obj.workItem !== undefined ? obj.workItem : obj.milestone;
  if (typeof rawWorkItem !== 'string' || !rawWorkItem.trim()) {
    throw new ServiceError('VALIDATION_ERROR', 'milestone / workItem is required', 400);
  }
  if (obj.project !== undefined && obj.project !== null && typeof obj.project !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'project must be a string or null', 400);
  }
  if (obj.skills !== undefined && !Array.isArray(obj.skills)) {
    throw new ServiceError('VALIDATION_ERROR', 'skills must be an array', 400);
  }
  if (obj.rules !== undefined && obj.rules !== null && typeof obj.rules !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'rules must be a string or null', 400);
  }
  return {
    project: typeof obj.project === 'string' ? obj.project : null,
    workItem: rawWorkItem,
    skills: Array.isArray(obj.skills) ? normalizeSkillRefList(obj.skills) : [],
    rules: typeof obj.rules === 'string' ? obj.rules : null,
  };
}

function parseBatchCreateBody(input: unknown): {
  inputs: CreateTaskServiceInput[];
  milestoneSkills?: UpsertMilestoneSkillInput[];
} {
  const list = Array.isArray(input)
    ? input
    : isRecordObj(input) && Array.isArray(input.tasks)
      ? input.tasks
      : null;
  if (!list) {
    throw new ServiceError(
      'VALIDATION_ERROR',
      'Batch plan body must be an array of tasks or { "tasks": [...] }',
      400,
    );
  }
  if (list.length > 200) {
    throw new ServiceError('VALIDATION_ERROR', 'Batch plan supports up to 200 tasks per call', 400);
  }
  let milestoneSkills: UpsertMilestoneSkillInput[] | undefined;
  if (isRecordObj(input) && input.milestoneSkills !== undefined) {
    const rawMs = input.milestoneSkills;
    if (Array.isArray(rawMs)) {
      milestoneSkills = rawMs.map((entry) => parseMilestoneSkillBody(entry));
    } else if (isRecordObj(rawMs)) {
      milestoneSkills = [parseMilestoneSkillBody(rawMs)];
    } else {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'milestoneSkills must be an object or array of objects',
        400,
      );
    }
  }
  return {
    inputs: list.map((item) => parseCreateTaskBody(item)),
    milestoneSkills,
  };
}

function parseUpdateTaskBody(
  input: unknown,
  headerIfUnmodifiedSince?: string,
): {
  title?: string;
  deadline?: string;
  status?: TaskStatus;
  parentId?: string | null;
  project?: string | null;
  workItem?: string | null;
  details?: string;
  plan?: string;
  appendNote?: string;
  subtasks?: TaskSubtask[];
  attachments?: TaskAttachment[];
  skills?: SkillRef[] | null;
  skillRules?: string | null;
  skillMode?: TaskSkillMode | null;
  ifUnmodifiedSince?: string;
} {
  const obj = expectRecord(input);
  if (obj.title !== undefined && (typeof obj.title !== 'string' || !obj.title.trim())) {
    throw new ServiceError('VALIDATION_ERROR', '标题不能为空', 400);
  }
  if (obj.deadline !== undefined && (typeof obj.deadline !== 'string' || !obj.deadline.trim())) {
    throw new ServiceError('VALIDATION_ERROR', '截止时间不能为空', 400);
  }
  if (obj.status !== undefined && !isTaskStatus(obj.status)) {
    throw new ServiceError(
      'VALIDATION_ERROR',
      'status must be todo, in_progress, blocked, in_review, or done',
      400,
    );
  }
  if (obj.parentId !== undefined && obj.parentId !== null && typeof obj.parentId !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'parentId must be a string or null', 400);
  }
  if (obj.project !== undefined && obj.project !== null && typeof obj.project !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'project must be a string or null', 400);
  }
  const rawWorkItem = obj.workItem !== undefined ? obj.workItem : obj.milestone;
  if (rawWorkItem !== undefined && rawWorkItem !== null && typeof rawWorkItem !== 'string') {
    throw new ServiceError(
      'VALIDATION_ERROR',
      'milestone / workItem must be a string or null',
      400,
    );
  }
  if (obj.details !== undefined && typeof obj.details !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'details 必须是字符串', 400);
  }
  if (obj.plan !== undefined && typeof obj.plan !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'plan 必须是字符串', 400);
  }
  const rawNote = obj.appendNote !== undefined ? obj.appendNote : obj.note;
  if (rawNote !== undefined && typeof rawNote !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'note must be a string', 400);
  }
  let subtasks: TaskSubtask[] | undefined;
  if (obj.subtasks !== undefined) {
    subtasks = parseFlexibleSubtasks(obj.subtasks);
  }
  let attachments: TaskAttachment[] | undefined;
  if (obj.attachments !== undefined) {
    const res = parseTaskAttachments(obj.attachments);
    if (!res.ok) {
      throw new ServiceError('VALIDATION_ERROR', res.error, 400);
    }
    attachments = res.data;
  }
  let skills: SkillRef[] | null | undefined;
  if (obj.skills !== undefined) {
    if (obj.skills === null) {
      skills = null;
    } else if (Array.isArray(obj.skills)) {
      skills = normalizeSkillRefList(obj.skills);
    } else {
      throw new ServiceError('VALIDATION_ERROR', 'skills must be an array or null', 400);
    }
  }
  if (
    obj.skillRules !== undefined &&
    obj.skillRules !== null &&
    typeof obj.skillRules !== 'string'
  ) {
    throw new ServiceError('VALIDATION_ERROR', 'skillRules must be a string or null', 400);
  }
  let skillMode: TaskSkillMode | null | undefined;
  if (obj.skillMode !== undefined) {
    if (obj.skillMode === null) {
      skillMode = null;
    } else {
      const normalizedMode = normalizeSkillMode(obj.skillMode);
      if (!normalizedMode) {
        throw new ServiceError('VALIDATION_ERROR', 'skillMode must be inherit or override', 400);
      }
      skillMode = normalizedMode;
    }
  }
  const ifUnmodifiedSince =
    typeof obj.ifUnmodifiedSince === 'string' && obj.ifUnmodifiedSince.trim()
      ? obj.ifUnmodifiedSince.trim()
      : headerIfUnmodifiedSince?.trim() || undefined;
  if (
    obj.title === undefined &&
    obj.deadline === undefined &&
    obj.status === undefined &&
    obj.parentId === undefined &&
    obj.project === undefined &&
    rawWorkItem === undefined &&
    obj.details === undefined &&
    obj.plan === undefined &&
    rawNote === undefined &&
    subtasks === undefined &&
    attachments === undefined &&
    skills === undefined &&
    obj.skillRules === undefined &&
    skillMode === undefined
  ) {
    throw new ServiceError(
      'VALIDATION_ERROR',
      'At least one field to update is required (title / deadline / status / parentId / project / milestone / details / plan / note / subtasks / attachments / skills / skillRules / skillMode)',
      400,
    );
  }
  return {
    title: obj.title as string | undefined,
    deadline: obj.deadline as string | undefined,
    status: obj.status as TaskStatus | undefined,
    parentId: obj.parentId as string | null | undefined,
    project: obj.project as string | null | undefined,
    workItem: rawWorkItem as string | null | undefined,
    details: obj.details as string | undefined,
    plan: obj.plan as string | undefined,
    appendNote: typeof rawNote === 'string' ? rawNote : undefined,
    subtasks,
    attachments,
    skills,
    skillRules: obj.skillRules as string | null | undefined,
    skillMode,
    ifUnmodifiedSince,
  };
}

function parseUploadAttachmentBody(input: unknown): {
  name: string;
  mimeType?: string;
  dataBase64: string;
} {
  const obj = expectRecord(input);
  if (typeof obj.name !== 'string' || !obj.name.trim()) {
    throw new ServiceError('VALIDATION_ERROR', '附件文件名不能为空', 400);
  }
  if (typeof obj.dataBase64 !== 'string' || !obj.dataBase64.trim()) {
    throw new ServiceError('VALIDATION_ERROR', '附件内容不能为空', 400);
  }
  return {
    name: obj.name,
    mimeType: typeof obj.mimeType === 'string' && obj.mimeType.trim() ? obj.mimeType : undefined,
    dataBase64: obj.dataBase64,
  };
}

function parseSetStatusBody(
  input: unknown,
  headerIfUnmodifiedSince?: string,
): { status: TaskStatus; note?: string; ifUnmodifiedSince?: string } {
  const obj = expectRecord(input);
  if (!isTaskStatus(obj.status)) {
    throw new ServiceError(
      'VALIDATION_ERROR',
      'status must be todo, in_progress, blocked, in_review, or done',
      400,
    );
  }
  const note = typeof obj.note === 'string' && obj.note.trim() ? obj.note.trim() : undefined;
  const ifUnmodifiedSince =
    typeof obj.ifUnmodifiedSince === 'string' && obj.ifUnmodifiedSince.trim()
      ? obj.ifUnmodifiedSince.trim()
      : headerIfUnmodifiedSince?.trim() || undefined;
  return { status: obj.status, note, ifUnmodifiedSince };
}

function parseNoteBody(
  input: unknown,
  headerIfUnmodifiedSince?: string,
): { note: string; ifUnmodifiedSince?: string } {
  const obj = expectRecord(input);
  const note = typeof obj.note === 'string' ? obj.note.trim() : '';
  if (!note) {
    throw new ServiceError('VALIDATION_ERROR', 'note cannot be empty', 400);
  }
  const ifUnmodifiedSince =
    typeof obj.ifUnmodifiedSince === 'string' && obj.ifUnmodifiedSince.trim()
      ? obj.ifUnmodifiedSince.trim()
      : headerIfUnmodifiedSince?.trim() || undefined;
  return { note, ifUnmodifiedSince };
}

function parseSubtaskMutationBody(
  input: unknown,
  headerIfUnmodifiedSince?: string,
): {
  op: 'add' | 'done' | 'undone' | 'toggle' | 'rm';
  title?: string;
  details?: string;
  plan?: string;
  deadline?: string;
  status?: ActiveTaskStatus;
  target?: string;
  ifUnmodifiedSince?: string;
} {
  const obj = expectRecord(input);
  const op = obj.op;
  if (op !== 'add' && op !== 'done' && op !== 'undone' && op !== 'toggle' && op !== 'rm') {
    throw new ServiceError('VALIDATION_ERROR', 'op must be add, done, undone, toggle, or rm', 400);
  }
  if (obj.status !== undefined && !isActiveTaskStatus(obj.status)) {
    throw new ServiceError(
      'VALIDATION_ERROR',
      'status must be todo, in_progress, blocked, or in_review',
      400,
    );
  }
  const ifUnmodifiedSince =
    typeof obj.ifUnmodifiedSince === 'string' && obj.ifUnmodifiedSince.trim()
      ? obj.ifUnmodifiedSince.trim()
      : headerIfUnmodifiedSince?.trim() || undefined;
  return {
    op,
    title: typeof obj.title === 'string' ? obj.title : undefined,
    details: typeof obj.details === 'string' ? obj.details : undefined,
    plan: typeof obj.plan === 'string' ? obj.plan : undefined,
    deadline: typeof obj.deadline === 'string' ? obj.deadline : undefined,
    status: obj.status as ActiveTaskStatus | undefined,
    target:
      typeof obj.target === 'string'
        ? obj.target
        : typeof obj.target === 'number'
          ? String(obj.target)
          : undefined,
    ifUnmodifiedSince,
  };
}

function parseJumpBody(input: unknown): { position?: number } {
  const obj = expectRecord(input);
  if (
    obj.position !== undefined &&
    (typeof obj.position !== 'number' || !Number.isInteger(obj.position) || obj.position < 0)
  ) {
    throw new ServiceError('VALIDATION_ERROR', 'position 必须是非负整数', 400);
  }
  return { position: obj.position };
}

function parseMoveBody(input: unknown): { delta: -1 | 1 } {
  const obj = expectRecord(input);
  if (obj.delta !== -1 && obj.delta !== 1) {
    throw new ServiceError('VALIDATION_ERROR', 'delta 必须是 -1 或 1', 400);
  }
  return { delta: obj.delta };
}

function parseSyncTasksBody(input: unknown): { tasks: ScheduleTask[] } {
  const obj = expectRecord(input);
  const res = parseScheduleTaskArray(obj.tasks);
  if (!res.ok) {
    throw new ServiceError('VALIDATION_ERROR', res.error, 400);
  }
  return { tasks: res.data };
}

function parseUpdateStorageBody(input: unknown): { dataFile: string | null; migrate?: boolean } {
  const obj = expectRecord(input);
  if (obj.dataFile !== null && typeof obj.dataFile !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'dataFile 必须是路径字符串或 null', 400);
  }
  if (obj.migrate !== undefined && typeof obj.migrate !== 'boolean') {
    throw new ServiceError('VALIDATION_ERROR', 'migrate 必须是布尔值', 400);
  }
  return { dataFile: obj.dataFile, migrate: obj.migrate };
}

export function resolveWebDistDir(explicitWebDir?: string): string | undefined {
  const candidates: string[] = [];
  if (explicitWebDir?.trim()) {
    candidates.push(path.resolve(explicitWebDir.trim()));
  }
  const fromEnv = process.env.SCHEDULE_WEB_DIR?.trim();
  if (fromEnv) {
    candidates.push(path.resolve(fromEnv));
  }
  const scriptDir = process.argv[1] ? path.dirname(path.resolve(process.argv[1])) : null;
  if (scriptDir) {
    candidates.push(path.resolve(scriptDir, '..', 'dist'));
    candidates.push(path.resolve(scriptDir, '..', '..', 'dist'));
  }
  const execDir = path.dirname(process.execPath);
  candidates.push(path.resolve(execDir, '..', 'dist'));
  candidates.push(path.resolve(execDir, 'web'));
  candidates.push(path.resolve(process.cwd(), 'dist'));
  candidates.push(path.join(getDefaultDataDir(), 'web'));

  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return explicitWebDir ? path.resolve(explicitWebDir) : path.resolve(process.cwd(), 'dist');
}

const MAX_BODY_BYTES = 16 * 1024 * 1024;

const STATIC_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.ico': 'image/x-icon',
};

async function tryServeWebAsset(
  webDir: string | undefined,
  pathname: string,
  res: ServerResponse,
): Promise<boolean> {
  if (!webDir || !existsSync(path.join(webDir, 'index.html'))) {
    return false;
  }
  const normalized = pathname === '/' ? '/index.html' : pathname;
  const candidate = path.resolve(webDir, `.${normalized}`);
  if (!candidate.startsWith(path.resolve(webDir))) {
    return false;
  }
  const targetFile = existsSync(candidate) ? candidate : path.join(webDir, 'index.html');
  const ext = path.extname(targetFile).toLowerCase();
  const contentType = STATIC_MIME_TYPES[ext] ?? 'application/octet-stream';
  const content = await readFile(targetFile);
  res.writeHead(200, { 'Content-Type': contentType });
  res.end(content);
  return true;
}

function buildCorsHeaders(req: IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.trim()) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      Vary: 'Origin',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers':
        'Content-Type,Authorization,X-Schedule-Source,If-Unmodified-Since',
    };
  }
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type,Authorization,X-Schedule-Source,If-Unmodified-Since',
  };
}

function sendJson(
  req: IncomingMessage,
  res: ServerResponse,
  statusCode: number,
  data: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    ...buildCorsHeaders(req),
    ...extraHeaders,
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    totalBytes += buffer.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new ServiceError('PAYLOAD_TOO_LARGE', '请求体超过 1MB 限制', 413);
    }
    chunks.push(buffer);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {};
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new ServiceError('INVALID_JSON', '请求体不是合法的 JSON', 400);
  }
}

export function createScheduleServer(
  options: { dataFile?: string; dbFile?: string; authEnabled?: boolean; webDir?: string } = {},
): {
  server: Server;
  service: ScheduleService;
  sqliteStore: SqliteScheduleStore | null;
  authEnabled: boolean;
  webDir: string | undefined;
} {
  const authEnabled = Boolean(
    options.authEnabled ||
      options.dbFile?.trim() ||
      process.env.SCHEDULE_AUTH_ENABLED === '1' ||
      process.env.SCHEDULE_AUTH_ENABLED === 'true' ||
      process.env.SCHEDULE_DB_FILE?.trim(),
  );
  const store = new FileTaskStore(options.dataFile);
  const service = new ScheduleService(store);
  const sqliteStore = authEnabled ? new SqliteScheduleStore(options.dbFile) : null;
  const webDir = resolveWebDistDir(options.webDir);
  const eventHub = new ScheduleEventHub();
  const activeSseResponses = new Set<ServerResponse>();
  let fileWatcher: FSWatcher | null = null;
  let fileWatchDebounce: ReturnType<typeof setTimeout> | null = null;

  const setupFileWatcher = () => {
    if (sqliteStore) return;
    if (fileWatcher) {
      fileWatcher.close();
      fileWatcher = null;
    }
    const targetDir = path.dirname(store.filePath);
    const targetName = path.basename(store.filePath);
    if (!existsSync(targetDir)) {
      return;
    }
    try {
      fileWatcher = watch(targetDir, (_eventType, filename) => {
        if (filename && String(filename) !== targetName) {
          return;
        }
        if (fileWatchDebounce) {
          clearTimeout(fileWatchDebounce);
        }
        fileWatchDebounce = setTimeout(() => {
          fileWatchDebounce = null;
          eventHub.publish('file', {
            seq: null,
            source: 'file',
            updatedAt: new Date().toISOString(),
          });
        }, 120);
      });
      fileWatcher.unref?.();
    } catch {
      fileWatcher = null;
    }
  };
  setupFileWatcher();

  const server = createServer(async (req, res) => {
    const reply = (statusCode: number, data: unknown, extraHeaders?: Record<string, string>) =>
      sendJson(req, res, statusCode, data, extraHeaders);

    try {
      const method = req.method ?? 'GET';
      if (method === 'OPTIONS') {
        res.writeHead(204, buildCorsHeaders(req));
        res.end();
        return;
      }

      const host = req.headers.host ?? '127.0.0.1:3456';
      const url = new URL(req.url ?? '/', `http://${host}`);
      const pathname = url.pathname.replace(/\/+$/, '') || '/';

      if (method === 'GET' && pathname === '/health') {
        reply(200, {
          ok: true,
          timestamp: new Date().toISOString(),
          authRequired: authEnabled,
          storageEngine: sqliteStore ? 'sqlite' : 'file',
          dataFile: sqliteStore ? sqliteStore.dbPath : store.filePath,
          defaultDataFile: sqliteStore ? sqliteStore.dbPath : store.defaultFilePath,
          storageSource: sqliteStore ? 'default' : store.source,
          ...(authEnabled ? {} : { pid: process.pid }),
        });
        return;
      }

      if (method === 'GET' && pathname === '/openapi.json') {
        reply(200, buildOpenApiSpec(`http://${host}`));
        return;
      }

      if (method === 'GET' && pathname === '/docs') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderApiDocsHtml());
        return;
      }

      if (method === 'GET' && pathname === '/') {
        if (await tryServeWebAsset(webDir, pathname, res)) {
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderApiDocsHtml());
        return;
      }

      if (
        await handleAuthRoute({
          req,
          res,
          method,
          pathname,
          sqliteStore,
          readJsonBody,
          sendJson: (_res, code, data, extraHeaders) => reply(code, data, extraHeaders),
        })
      ) {
        return;
      }

      // Public read-only share endpoint (no authentication required for recipients)
      const publicShareMatch = /^\/api\/v1\/shares\/([a-zA-Z0-9_-]{6,64})$/.exec(pathname);
      if (method === 'GET' && publicShareMatch) {
        const shareId = publicShareMatch[1] ?? '';
        const share = sqliteStore ? sqliteStore.getShare(shareId) : await store.getShare(shareId);
        if (!share) {
          reply(404, {
            error: { code: 'SHARE_NOT_FOUND', message: `Share snapshot not found: ${shareId}` },
          });
          return;
        }
        reply(200, { share });
        return;
      }

      // Public SPA static asset fallback before auth check so `/s/<shareId>` loads without login
      if (method === 'GET' && !pathname.startsWith('/api/')) {
        if (await tryServeWebAsset(webDir, pathname, res)) {
          return;
        }
      }

      // Resolve scoped service & attachment store (per-user SQLite when auth enabled, else local file)
      const rawSource = String(req.headers['x-schedule-source'] ?? '').toLowerCase();
      const revisionSource: RevisionSource =
        rawSource === 'web' || rawSource === 'cli' ? rawSource : 'api';
      let reqService = service;
      let reqFilePath = store.filePath;
      const reqAuthUser = sqliteStore ? authenticateRequest(req, sqliteStore) : null;
      const reqUserStore =
        sqliteStore && reqAuthUser ? sqliteStore.forUser(reqAuthUser.id, revisionSource) : null;
      if (reqUserStore) {
        reqService = new ScheduleService(reqUserStore);
        reqFilePath = reqUserStore.filePath;
      }
      const reqChannel = reqAuthUser ? `user:${reqAuthUser.id}` : 'file';
      const emitChange = (sourceOverride?: string) => {
        const seq = reqUserStore ? reqUserStore.getLatestRevisionSeq() : null;
        eventHub.publish(reqChannel, {
          seq,
          source: sourceOverride ?? revisionSource,
          updatedAt: new Date().toISOString(),
        });
      };

      if (method === 'GET' && pathname === '/api/v1/events') {
        const latestSeq = reqUserStore ? reqUserStore.getLatestRevisionSeq() : null;
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
          ...buildCorsHeaders(req),
        });
        res.flushHeaders?.();
        activeSseResponses.add(res);

        const writeEvent = (eventName: string, payload: unknown) => {
          if (res.writableEnded || res.destroyed) return;
          res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
        };

        writeEvent('connected', {
          seq: latestSeq,
          timestamp: new Date().toISOString(),
        });

        const unsubscribe = eventHub.subscribe(reqChannel, (change) => {
          writeEvent('tasks_changed', change);
        });

        const heartbeat = setInterval(() => {
          if (res.writableEnded || res.destroyed) return;
          res.write(': ping\n\n');
        }, 25_000);
        heartbeat.unref?.();

        let cleaned = false;
        const cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          clearInterval(heartbeat);
          unsubscribe();
          activeSseResponses.delete(res);
        };
        req.on('close', cleanup);
        res.on('close', cleanup);
        return;
      }

      if (method === 'GET' && pathname === '/api/v1/history') {
        if (!reqUserStore) {
          reply(200, { revisions: [], supported: false });
          return;
        }
        const limitParam = Number(url.searchParams.get('limit') ?? 30);
        const revisions = reqUserStore.listRevisions(Number.isFinite(limitParam) ? limitParam : 30);
        reply(200, { revisions, supported: true });
        return;
      }

      if (method === 'GET' && pathname === '/api/v1/changes') {
        const since = url.searchParams.get('since')?.trim() ?? '';
        const checkedAt = new Date().toISOString();
        const allTasks = await reqService.listTasks();
        if (reqUserStore) {
          const latestSeq = reqUserStore.getLatestRevisionSeq();
          const revisions = since ? reqUserStore.listRevisionsSince(since, 50) : [];
          const touchedIds = new Set<string>();
          for (const rev of revisions) {
            for (const ch of rev.changes) {
              touchedIds.add(ch.taskId);
            }
          }
          const changedTasks = since
            ? allTasks.filter(
                (t) => touchedIds.has(t.id) || (!/^\d+$/.test(since) && t.updatedAt > since),
              )
            : [];
          reply(200, {
            latestSeq,
            checkedAt,
            hasChanges: revisions.length > 0 || changedTasks.length > 0,
            revisions,
            changedTasks,
          });
          return;
        }
        const changedTasks = since ? allTasks.filter((t) => t.updatedAt > since) : [];
        reply(200, {
          latestSeq: null,
          checkedAt,
          hasChanges: changedTasks.length > 0,
          revisions: [],
          changedTasks,
        });
        return;
      }

      const historyMatch = /^\/api\/v1\/history\/(\d+)(?:\/(restore))?$/.exec(pathname);
      if (historyMatch) {
        if (!reqUserStore) {
          throw new ServiceError(
            'HISTORY_UNAVAILABLE',
            'Server revision history requires SQLite auth mode',
            400,
          );
        }
        const seq = Number(historyMatch[1]);
        const action = historyMatch[2];
        if (!action && method === 'GET') {
          const revision = reqUserStore.getRevision(seq);
          if (!revision) {
            throw new ServiceError('REVISION_NOT_FOUND', `Revision #${seq} not found`, 404);
          }
          reply(200, { revision });
          return;
        }
        if (action === 'restore' && method === 'POST') {
          const restored = reqUserStore.restoreRevision(seq);
          emitChange('rollback');
          reply(200, {
            tasks: restored.tasks,
            count: restored.tasks.length,
            revision: restored.revision,
          });
          return;
        }
      }

      if (method === 'GET' && pathname === '/api/v1/stats') {
        const stats = await reqService.getStats();
        reply(200, { stats });
        return;
      }

      if (pathname === '/api/v1/storage') {
        if (sqliteStore && reqUserStore) {
          if (method === 'GET') {
            reply(200, {
              dataFile: sqliteStore.dbPath,
              defaultDataFile: sqliteStore.dbPath,
              configFile: store.configFilePath,
              source: options.dbFile ? 'flag' : process.env.SCHEDULE_DB_FILE ? 'env' : 'default',
              exists: true,
              taskCount: reqUserStore.countTasks(),
              storageEngine: 'sqlite',
            });
            return;
          }
          if (method === 'PUT') {
            throw new ServiceError(
              'UNSUPPORTED_IN_SQLITE_MODE',
              'Storage file switching is not available in multi-user SQLite mode',
              400,
            );
          }
        }
        if (method === 'GET') {
          const inspected = await inspectDataFileLocation(
            store.source === 'flag' ? store.filePath : undefined,
          );
          reply(200, {
            ...inspected,
            dataFile: store.filePath,
            source: store.source,
            storageEngine: 'file',
          });
          return;
        }
        if (method === 'PUT') {
          const body = parseUpdateStorageBody(await readJsonBody(req));
          const switched = await store.switchStorageLocation(body.dataFile, {
            migrate: body.migrate ?? true,
            persistConfig: !options.dataFile,
          });
          setupFileWatcher();
          emitChange();
          reply(200, {
            ...switched,
            count: switched.tasks.length,
          });
          return;
        }
      }

      if (method === 'POST' && pathname === '/api/v1/attachments') {
        const body = parseUploadAttachmentBody(await readJsonBody(req));
        const base64Clean = body.dataBase64.replace(/^data:[^;]+;base64,/, '');
        const bytes = Buffer.from(base64Clean, 'base64');
        const attachment = reqUserStore
          ? await reqUserStore.saveAttachment({
              name: body.name,
              mimeType: body.mimeType ?? 'application/octet-stream',
              bytes,
            })
          : await store.saveAttachment({
              name: body.name,
              mimeType: body.mimeType ?? 'application/octet-stream',
              bytes,
            });
        reply(201, { attachment });
        return;
      }

      const attachmentGetMatch = /^\/api\/v1\/attachments\/([^/]+)$/.exec(pathname);
      if (method === 'GET' && attachmentGetMatch) {
        const fileName = decodeURIComponent(attachmentGetMatch[1] ?? '');
        const bytes = reqUserStore
          ? await reqUserStore.readAttachmentBytes(fileName)
          : await store.readAttachmentBytes(fileName);
        if (!bytes) {
          reply(404, {
            error: { code: 'ATTACHMENT_NOT_FOUND', message: `Attachment not found: ${fileName}` },
          });
          return;
        }
        const ext = path.extname(fileName).toLowerCase();
        const contentType = STATIC_MIME_TYPES[ext] ?? 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': contentType,
          ...buildCorsHeaders(req),
          'Cache-Control': 'private, max-age=31536000, immutable',
        });
        res.end(bytes);
        return;
      }

      if (pathname === '/api/v1/tasks') {
        if (method === 'GET') {
          const filter = url.searchParams.get('filter') as TaskFilter | null;
          const status = url.searchParams.get('status') as TaskStatus | null;
          const queuedParam = url.searchParams.get('queued');
          const queued =
            queuedParam === 'true' ? true : queuedParam === 'false' ? false : undefined;
          const q = url.searchParams.get('q') ?? undefined;
          const parentId =
            url.searchParams.get('parentId') ?? url.searchParams.get('parent') ?? undefined;
          const project = url.searchParams.get('project') ?? undefined;
          const workItem =
            url.searchParams.get('milestone') ?? url.searchParams.get('workItem') ?? undefined;
          const tasks = await reqService.listTasks({
            filter: filter ?? undefined,
            status: status ?? undefined,
            queued,
            parentId,
            project,
            workItem,
            q,
          });
          const latestSeq = reqUserStore ? reqUserStore.getLatestRevisionSeq() : null;
          reply(200, { tasks, count: tasks.length, dataFile: reqFilePath, latestSeq });
          return;
        }

        if (method === 'POST') {
          const body = parseCreateTaskBody(await readJsonBody(req));
          const task = await reqService.createTask(body);
          emitChange();
          reply(201, { task });
          return;
        }
      }

      if (method === 'POST' && pathname === '/api/v1/shares') {
        const body = parseCreateShareBody(await readJsonBody(req));
        const share =
          sqliteStore && reqAuthUser
            ? sqliteStore.createShare(reqAuthUser.id, {
                ...body,
                author: reqAuthUser.username,
              })
            : await store.createShare(body);
        reply(201, { share, urlPath: `/s/${share.id}` });
        return;
      }

      if (pathname === '/api/v1/milestones/skills') {
        if (method === 'GET') {
          const project = url.searchParams.get('project') ?? undefined;
          const workItem =
            url.searchParams.get('milestone') ?? url.searchParams.get('workItem') ?? undefined;
          const items = await reqService.listMilestoneSkills({ project, workItem });
          reply(200, { items, count: items.length });
          return;
        }
        if (method === 'PUT') {
          const body = parseMilestoneSkillBody(await readJsonBody(req));
          const result = await reqService.upsertMilestoneSkill(body);
          emitChange('milestone_skills');
          reply(200, result);
          return;
        }
        if (method === 'DELETE') {
          const project = url.searchParams.get('project') ?? undefined;
          const workItem =
            url.searchParams.get('milestone') ?? url.searchParams.get('workItem') ?? '';
          if (!workItem.trim()) {
            throw new ServiceError(
              'VALIDATION_ERROR',
              'milestone / workItem query parameter is required',
              400,
            );
          }
          const deleted = await reqService.deleteMilestoneSkill(project, workItem);
          if (deleted) {
            emitChange('milestone_skills');
          }
          reply(200, { deleted });
          return;
        }
      }

      if (method === 'GET' && pathname === '/api/v1/tasks/next') {
        const project = url.searchParams.get('project') ?? undefined;
        const workItem =
          url.searchParams.get('milestone') ?? url.searchParams.get('workItem') ?? undefined;
        const parentId =
          url.searchParams.get('parentId') ?? url.searchParams.get('parent') ?? undefined;
        const includeInProgressParam = url.searchParams.get('includeInProgress');
        const includeInProgress = includeInProgressParam !== 'false';
        const result = await reqService.getNextTask({
          project,
          workItem,
          parentId,
          includeInProgress,
        });
        const latestSeq = reqUserStore ? reqUserStore.getLatestRevisionSeq() : null;
        reply(200, {
          task: result.task,
          effectiveSkills: result.effectiveSkills,
          counts: result.counts,
          cursor: {
            updatedAt: result.task?.updatedAt ?? null,
            revisionSeq: latestSeq,
            checkedAt: new Date().toISOString(),
          },
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/tasks/batch') {
        const parsedBatch = parseBatchCreateBody(await readJsonBody(req));
        const created = await reqService.createBatchTasks(parsedBatch.inputs);
        const savedMilestoneSkills = [];
        if (parsedBatch.milestoneSkills) {
          for (const ms of parsedBatch.milestoneSkills) {
            const resMs = await reqService.upsertMilestoneSkill(ms);
            if (resMs.item) savedMilestoneSkills.push(resMs.item);
          }
        }
        emitChange();
        reply(201, {
          created,
          count: created.length,
          ...(savedMilestoneSkills.length > 0 ? { milestoneSkills: savedMilestoneSkills } : {}),
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/tasks/clear-completed') {
        const result = await reqService.clearCompleted();
        emitChange();
        reply(200, result);
        return;
      }

      if (method === 'PUT' && pathname === '/api/v1/tasks/sync') {
        const body = parseSyncTasksBody(await readJsonBody(req));
        const tasks = await reqService.replaceAllTasks(body.tasks);
        const latestSeq = reqUserStore ? reqUserStore.getLatestRevisionSeq() : null;
        emitChange();
        reply(200, { tasks, count: tasks.length, dataFile: reqFilePath, latestSeq });
        return;
      }

      const taskActionMatch = /^\/api\/v1\/tasks\/([^/]+)(?:\/([^/]+))?$/.exec(pathname);
      if (taskActionMatch) {
        const taskId = decodeURIComponent(taskActionMatch[1] ?? '');
        const action = taskActionMatch[2];

        const headerIfUnmodified =
          typeof req.headers['if-unmodified-since'] === 'string'
            ? req.headers['if-unmodified-since']
            : undefined;

        if (!action) {
          if (method === 'GET') {
            const task = await reqService.getTask(taskId);
            const effectiveSkills = await reqService.resolveTaskSkills(task);
            reply(200, { task, effectiveSkills });
            return;
          }
          if (method === 'PATCH') {
            const body = parseUpdateTaskBody(await readJsonBody(req), headerIfUnmodified);
            const task = await reqService.updateTask(taskId, body);
            emitChange();
            reply(200, { task });
            return;
          }
          if (method === 'DELETE') {
            const deleted = await reqService.deleteTask(taskId);
            emitChange();
            reply(200, { deleted });
            return;
          }
        }

        if (method === 'POST' && action === 'status') {
          const body = parseSetStatusBody(await readJsonBody(req), headerIfUnmodified);
          const task = await reqService.setTaskStatus(taskId, body.status, {
            note: body.note,
            ifUnmodifiedSince: body.ifUnmodifiedSince,
          });
          emitChange();
          reply(200, { task });
          return;
        }

        if (method === 'POST' && action === 'note') {
          const body = parseNoteBody(await readJsonBody(req), headerIfUnmodified);
          const task = await reqService.appendNote(taskId, body.note, {
            ifUnmodifiedSince: body.ifUnmodifiedSince,
          });
          emitChange();
          reply(200, { task });
          return;
        }

        if (method === 'POST' && action === 'subtasks') {
          const body = parseSubtaskMutationBody(await readJsonBody(req), headerIfUnmodified);
          const result = await reqService.mutateSubtask(taskId, body);
          emitChange();
          reply(200, result);
          return;
        }

        if (method === 'POST' && action === 'toggle') {
          const task = await reqService.toggleTask(taskId);
          emitChange();
          reply(200, { task });
          return;
        }

        if (method === 'POST' && action === 'jump') {
          const body = parseJumpBody(await readJsonBody(req));
          const task = await reqService.jumpTask(taskId, body.position ?? 0);
          emitChange();
          reply(200, { task });
          return;
        }

        if (method === 'POST' && action === 'release') {
          const task = await reqService.releaseTask(taskId);
          emitChange();
          reply(200, { task });
          return;
        }

        if (method === 'POST' && action === 'move') {
          const body = parseMoveBody(await readJsonBody(req));
          const task = await reqService.moveTask(taskId, body.delta);
          emitChange();
          reply(200, { task });
          return;
        }
      }

      if (method === 'GET' && !pathname.startsWith('/api/')) {
        if (await tryServeWebAsset(webDir, pathname, res)) {
          return;
        }
      }

      reply(404, {
        error: { code: 'NOT_FOUND', message: `Route not found: ${method} ${pathname}` },
      });
    } catch (error) {
      if (error instanceof ServiceError) {
        reply(error.statusCode, {
          error: { code: error.code, message: error.message, details: error.details },
        });
        return;
      }
      reply(500, {
        error: {
          code: 'INTERNAL_ERROR',
          message: error instanceof Error ? error.message : 'Internal server error',
        },
      });
    }
  });

  server.once('close', () => {
    if (fileWatchDebounce) {
      clearTimeout(fileWatchDebounce);
      fileWatchDebounce = null;
    }
    if (fileWatcher) {
      fileWatcher.close();
      fileWatcher = null;
    }
    for (const sseRes of activeSseResponses) {
      try {
        sseRes.end();
      } catch {
        // Ignore already-closed SSE sockets
      }
    }
    activeSseResponses.clear();
    eventHub.clear();
    if (sqliteStore) {
      sqliteStore.close();
    }
  });

  return { server, service, sqliteStore, authEnabled, webDir };
}
