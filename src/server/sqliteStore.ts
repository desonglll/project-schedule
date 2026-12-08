import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { normalizeQueueOrders } from '../domain/scheduleSort.ts';
import type { ShareSnapshotPayload } from '../domain/shareFormat.ts';
import {
  type MilestoneSkillConfig,
  normalizeMilestoneSkillConfig,
  normalizeSkillMode,
  normalizeSkillRefList,
  type SkillRef,
} from '../domain/skill.ts';
import {
  type ActiveTaskStatus,
  createTaskId,
  migrateLegacySubtasks,
  type ScheduleTask,
  sanitizeAttachmentFileName,
  type TaskAttachment,
  type TaskStatus,
  type TaskSubtask,
} from '../domain/task.ts';
import {
  computeTaskDiff,
  formatDiffCommitMessage,
  hasTaskDiff,
  type RevisionSource,
  type TaskDiffEntry,
  type TaskRevision,
} from '../domain/taskHistory.ts';
import { expandUserPath, getDefaultDataDir } from './fileStore.ts';
import { ServiceError, type TaskStore } from './service.ts';

interface SqliteStatement {
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number | bigint };
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

const runtimeRequire = createRequire(import.meta.url);

function openSqliteDatabase(dbPath: string): SqliteDatabase {
  if (typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined') {
    const bunSqlite = runtimeRequire('bun:sqlite') as {
      Database: new (filename: string) => SqliteDatabase;
    };
    return new bunSqlite.Database(dbPath);
  }
  const nodeSqlite = runtimeRequire('node:sqlite') as {
    DatabaseSync: new (filename: string) => SqliteDatabase;
  };
  return new nodeSqlite.DatabaseSync(dbPath);
}

export const STANDARD_DB_FILE_NAME = 'schedule.db';
const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_REVISIONS_PER_USER = 100;
const USERNAME_PATTERN = /^[a-zA-Z0-9._@+-]{2,64}$/;

export interface AuthUser {
  id: string;
  username: string;
  createdAt: string;
}

export interface AuthSessionResult {
  user: AuthUser;
  token: string;
  expiresAt: string;
}

export interface UserTaskStore extends TaskStore {
  readonly userId: string;
  readonly filePath: string;
  countTasks(): number;
  getLatestRevisionSeq(): number;
  listRevisionsSince(sinceSeqOrIso: string, limit?: number): TaskRevision[];
  listRevisions(limit?: number): TaskRevision[];
  getRevision(seq: number): TaskRevision | null;
  restoreRevision(seq: number): { tasks: ScheduleTask[]; revision: TaskRevision | null };
  saveAttachment(input: { name: string; mimeType: string; bytes: Buffer }): Promise<TaskAttachment>;
  readAttachmentBytes(fileName: string): Promise<Buffer | null>;
}

interface RawTaskRow {
  id: string;
  title: string;
  deadline: string;
  status: string;
  previous_active_status: string;
  queue_order: number | null;
  parent_id: string | null;
  project: string | null;
  work_item: string | null;
  details: string | null;
  plan: string | null;
  subtasks_json: string | null;
  attachments_json: string | null;
  skills_json: string | null;
  skill_rules: string | null;
  skill_mode: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export function getDefaultDbFilePath(): string {
  const fromEnv = process.env.SCHEDULE_DB_FILE?.trim();
  if (fromEnv) {
    return expandUserPath(fromEnv);
  }
  return path.join(getDefaultDataDir(), STANDARD_DB_FILE_NAME);
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const salt = parts[1];
  const expectedHex = parts[2];
  if (!salt || !expectedHex) {
    return false;
  }
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = scryptSync(password, salt, 64);
  if (expected.length !== actual.length) {
    return false;
  }
  return timingSafeEqual(expected, actual);
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function generateSessionToken(): string {
  return `sch_tok_${randomBytes(32).toString('base64url')}`;
}

function parseJsonColumn<T>(raw: string | null): T | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

function rowToScheduleTask(row: RawTaskRow): ScheduleTask {
  const subtasks = parseJsonColumn<TaskSubtask[]>(row.subtasks_json);
  const attachments = parseJsonColumn<TaskAttachment[]>(row.attachments_json);
  const rawSkills = parseJsonColumn<SkillRef[]>(row.skills_json);
  const skills = rawSkills ? normalizeSkillRefList(rawSkills) : undefined;
  const skillMode = normalizeSkillMode(row.skill_mode);
  return {
    id: row.id,
    title: row.title,
    deadline: row.deadline,
    status: row.status as TaskStatus,
    previousActiveStatus: row.previous_active_status as ActiveTaskStatus,
    queueOrder: row.queue_order,
    ...(row.parent_id ? { parentId: row.parent_id } : {}),
    ...(row.project ? { project: row.project } : {}),
    ...(row.work_item ? { workItem: row.work_item } : {}),
    ...(row.details ? { details: row.details } : {}),
    ...(row.plan ? { plan: row.plan } : {}),
    ...(subtasks && subtasks.length > 0 ? { subtasks } : {}),
    ...(attachments && attachments.length > 0 ? { attachments } : {}),
    ...(skills && skills.length > 0 ? { skills } : {}),
    ...(row.skill_rules ? { skillRules: row.skill_rules } : {}),
    ...(skillMode === 'override' ? { skillMode } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export class SqliteScheduleStore {
  readonly dbPath: string;
  private readonly db: SqliteDatabase;

  constructor(dbPath?: string) {
    this.dbPath = dbPath?.trim() ? expandUserPath(dbPath) : getDefaultDbFilePath();
    mkdirSync(path.dirname(this.dbPath), { recursive: true });
    this.db = openSqliteDatabase(this.dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        label TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        last_used_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        deadline TEXT NOT NULL,
        status TEXT NOT NULL,
        previous_active_status TEXT NOT NULL,
        queue_order INTEGER,
        parent_id TEXT,
        project TEXT,
        work_item TEXT,
        details TEXT,
        plan TEXT,
        subtasks_json TEXT,
        attachments_json TEXT,
        skills_json TEXT,
        skill_rules TEXT,
        skill_mode TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        PRIMARY KEY (user_id, id)
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status);

      CREATE TABLE IF NOT EXISTS milestone_skills (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        scope_key TEXT NOT NULL,
        project TEXT,
        work_item TEXT NOT NULL,
        skills_json TEXT NOT NULL DEFAULT '[]',
        rules TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, scope_key)
      );

      CREATE INDEX IF NOT EXISTS idx_milestone_skills_user ON milestone_skills(user_id);

      CREATE TABLE IF NOT EXISTS shares (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_shares_user_created ON shares(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS task_revisions (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        source TEXT NOT NULL,
        message TEXT NOT NULL,
        added_count INTEGER NOT NULL DEFAULT 0,
        modified_count INTEGER NOT NULL DEFAULT 0,
        removed_count INTEGER NOT NULL DEFAULT 0,
        changes_json TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        task_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, seq)
      );

      CREATE INDEX IF NOT EXISTS idx_revisions_user_seq ON task_revisions(user_id, seq DESC);
    `);

    // Non-destructive schema migration for existing SQLite databases created before `project` / `work_item` columns
    const cols = this.db.prepare('PRAGMA table_info(tasks)').all() as Array<{ name?: string }>;
    if (!cols.some((c) => c.name === 'project')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN project TEXT');
    }
    if (!cols.some((c) => c.name === 'work_item')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN work_item TEXT');
    }
    if (!cols.some((c) => c.name === 'parent_id')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN parent_id TEXT');
    }
    if (!cols.some((c) => c.name === 'skills_json')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN skills_json TEXT');
    }
    if (!cols.some((c) => c.name === 'skill_rules')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN skill_rules TEXT');
    }
    if (!cols.some((c) => c.name === 'skill_mode')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN skill_mode TEXT');
    }
    if (!cols.some((c) => c.name === 'plan')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN plan TEXT');
    }
  }

  close(): void {
    this.db.close();
  }

  registerUser(input: { username: string; password: string; label?: string }): AuthSessionResult {
    const username = input.username.trim();
    const password = input.password;
    if (!USERNAME_PATTERN.test(username)) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'Username must be 2–64 characters (letters, digits, ., _, -, +, @)',
        400,
      );
    }
    if (password.length < 6 || password.length > 128) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'Password must be between 6 and 128 characters',
        400,
      );
    }

    const existing = this.db.prepare('SELECT id FROM users WHERE username = ?').get(username) as
      | { id: string }
      | undefined;
    if (existing) {
      throw new ServiceError('USERNAME_TAKEN', `Username "${username}" is already registered`, 409);
    }

    const nowIso = new Date().toISOString();
    const user: AuthUser = {
      id: randomUUID(),
      username,
      createdAt: nowIso,
    };
    const passwordHash = hashPassword(password);

    this.db
      .prepare(
        'INSERT INTO users (id, username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(user.id, user.username, passwordHash, nowIso, nowIso);

    return this.createSession(user, input.label);
  }

  loginUser(input: { username: string; password: string; label?: string }): AuthSessionResult {
    const username = input.username.trim();
    const password = input.password;
    if (!username || !password) {
      throw new ServiceError('VALIDATION_ERROR', 'Username and password are required', 400);
    }

    const row = this.db
      .prepare('SELECT id, username, password_hash, created_at FROM users WHERE username = ?')
      .get(username) as
      | { id: string; username: string; password_hash: string; created_at: string }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new ServiceError('INVALID_CREDENTIALS', 'Invalid username or password', 401);
    }

    return this.createSession(
      { id: row.id, username: row.username, createdAt: row.created_at },
      input.label,
    );
  }

  authenticateToken(rawToken: string): AuthUser | null {
    const token = rawToken.trim();
    if (!token) {
      return null;
    }
    const tokenHash = hashToken(token);
    const nowIso = new Date().toISOString();
    const row = this.db
      .prepare(
        `SELECT u.id, u.username, u.created_at, s.expires_at
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as
      | { id: string; username: string; created_at: string; expires_at: string }
      | undefined;

    if (!row) {
      return null;
    }
    if (row.expires_at <= nowIso) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }

    this.db
      .prepare('UPDATE sessions SET last_used_at = ? WHERE token_hash = ?')
      .run(nowIso, tokenHash);

    return {
      id: row.id,
      username: row.username,
      createdAt: row.created_at,
    };
  }

  revokeToken(rawToken: string): boolean {
    const token = rawToken.trim();
    if (!token) {
      return false;
    }
    const res = this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
    return Number(res.changes) > 0;
  }

  private createSession(user: AuthUser, label?: string): AuthSessionResult {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + SESSION_TTL_MS).toISOString();
    const token = generateSessionToken();

    // Prune expired sessions for this user opportunistically
    this.db
      .prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?')
      .run(user.id, nowIso);

    this.db
      .prepare(
        `INSERT INTO sessions (token_hash, user_id, label, created_at, expires_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(hashToken(token), user.id, label?.trim() || null, nowIso, expiresAt, nowIso);

    return { user, token, expiresAt };
  }

  readUserTasks(userId: string): ScheduleTask[] {
    const rows = this.db
      .prepare(
        `SELECT id, title, deadline, status, previous_active_status, queue_order,
                parent_id, project, work_item, details, plan, subtasks_json, attachments_json,
                skills_json, skill_rules, skill_mode, created_at, updated_at, completed_at
         FROM tasks
         WHERE user_id = ?`,
      )
      .all(userId) as unknown as RawTaskRow[];

    const migrated = migrateLegacySubtasks(rows.map(rowToScheduleTask));
    return normalizeQueueOrders(migrated.tasks);
  }

  readUserMilestoneSkills(userId: string): MilestoneSkillConfig[] {
    const rows = this.db
      .prepare(
        `SELECT scope_key, project, work_item, skills_json, rules, updated_at
         FROM milestone_skills
         WHERE user_id = ?
         ORDER BY COALESCE(project, ''), work_item`,
      )
      .all(userId) as Array<{
      scope_key: string;
      project: string | null;
      work_item: string;
      skills_json: string;
      rules: string | null;
      updated_at: string;
    }>;

    const list: MilestoneSkillConfig[] = [];
    for (const row of rows) {
      const normalized = normalizeMilestoneSkillConfig({
        project: row.project ?? undefined,
        workItem: row.work_item,
        skills: parseJsonColumn<SkillRef[]>(row.skills_json) ?? [],
        rules: row.rules ?? undefined,
        updatedAt: row.updated_at,
      });
      if (normalized) {
        list.push(normalized);
      }
    }
    return list;
  }

  writeUserMilestoneSkills(
    userId: string,
    configs: readonly MilestoneSkillConfig[],
  ): MilestoneSkillConfig[] {
    const normalized = configs
      .map((item) => normalizeMilestoneSkillConfig(item))
      .filter((item): item is MilestoneSkillConfig => item !== null);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM milestone_skills WHERE user_id = ?').run(userId);
      const insert = this.db.prepare(
        `INSERT INTO milestone_skills (
          user_id, scope_key, project, work_item, skills_json, rules, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const cfg of normalized) {
        insert.run(
          userId,
          cfg.key,
          cfg.project ?? null,
          cfg.workItem,
          JSON.stringify(cfg.skills),
          cfg.rules ?? null,
          cfg.updatedAt,
        );
      }
      this.db.exec('COMMIT');
      return normalized;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  writeUserTasks(
    userId: string,
    tasks: readonly ScheduleTask[],
    meta: { source?: RevisionSource; message?: string } = {},
  ): ScheduleTask[] {
    const normalized = normalizeQueueOrders(migrateLegacySubtasks(tasks).tasks);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const prevTasks = this.readUserTasks(userId);
      const diff = computeTaskDiff(prevTasks, normalized);

      this.db.prepare('DELETE FROM tasks WHERE user_id = ?').run(userId);
      const insert = this.db.prepare(
        `INSERT INTO tasks (
          id, user_id, title, deadline, status, previous_active_status, queue_order,
          parent_id, project, work_item, details, plan, subtasks_json, attachments_json,
          skills_json, skill_rules, skill_mode, created_at, updated_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const task of normalized) {
        insert.run(
          task.id,
          userId,
          task.title,
          task.deadline,
          task.status,
          task.previousActiveStatus,
          task.queueOrder,
          task.parentId ?? null,
          task.project ?? null,
          task.workItem ?? null,
          task.details ?? null,
          task.plan ?? null,
          task.subtasks && task.subtasks.length > 0 ? JSON.stringify(task.subtasks) : null,
          task.attachments && task.attachments.length > 0 ? JSON.stringify(task.attachments) : null,
          task.skills && task.skills.length > 0 ? JSON.stringify(task.skills) : null,
          task.skillRules ?? null,
          task.skillMode ?? null,
          task.createdAt,
          task.updatedAt,
          task.completedAt,
        );
      }

      if (hasTaskDiff(diff)) {
        const lastRow = this.db
          .prepare('SELECT MAX(seq) AS max_seq FROM task_revisions WHERE user_id = ?')
          .get(userId) as { max_seq: number | null } | undefined;
        const nextSeq = Number(lastRow?.max_seq ?? 0) + 1;
        const source: RevisionSource = meta.source ?? 'api';
        const message = meta.message?.trim() || formatDiffCommitMessage(diff);
        const nowIso = new Date().toISOString();

        this.db
          .prepare(
            `INSERT INTO task_revisions (
              user_id, seq, source, message, added_count, modified_count, removed_count,
              changes_json, snapshot_json, task_count, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            userId,
            nextSeq,
            source,
            message,
            diff.added,
            diff.modified,
            diff.removed,
            JSON.stringify(diff.entries),
            JSON.stringify(normalized),
            normalized.length,
            nowIso,
          );

        const cutoff = nextSeq - MAX_REVISIONS_PER_USER;
        if (cutoff > 0) {
          this.db
            .prepare('DELETE FROM task_revisions WHERE user_id = ? AND seq <= ?')
            .run(userId, cutoff);
        }
      }

      this.db.exec('COMMIT');
      return normalized;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  listUserRevisions(userId: string, limit: number = 30): TaskRevision[] {
    const safeLimit = Math.max(1, Math.min(MAX_REVISIONS_PER_USER, Math.trunc(limit)));
    const rows = this.db
      .prepare(
        `SELECT seq, source, message, added_count, modified_count, removed_count,
                changes_json, task_count, created_at
         FROM task_revisions
         WHERE user_id = ?
         ORDER BY seq DESC
         LIMIT ?`,
      )
      .all(userId, safeLimit) as Array<{
      seq: number;
      source: string;
      message: string;
      added_count: number;
      modified_count: number;
      removed_count: number;
      changes_json: string;
      task_count: number;
      created_at: string;
    }>;

    return rows.map((row) => ({
      seq: Number(row.seq),
      createdAt: row.created_at,
      source: row.source as RevisionSource,
      message: row.message,
      summary: {
        added: Number(row.added_count),
        modified: Number(row.modified_count),
        removed: Number(row.removed_count),
      },
      changes: parseJsonColumn<TaskDiffEntry[]>(row.changes_json) ?? [],
      taskCount: Number(row.task_count),
    }));
  }

  getUserRevision(userId: string, seq: number): TaskRevision | null {
    const row = this.db
      .prepare(
        `SELECT seq, source, message, added_count, modified_count, removed_count,
                changes_json, snapshot_json, task_count, created_at
         FROM task_revisions
         WHERE user_id = ? AND seq = ?`,
      )
      .get(userId, seq) as
      | {
          seq: number;
          source: string;
          message: string;
          added_count: number;
          modified_count: number;
          removed_count: number;
          changes_json: string;
          snapshot_json: string;
          task_count: number;
          created_at: string;
        }
      | undefined;

    if (!row) {
      return null;
    }
    return {
      seq: Number(row.seq),
      createdAt: row.created_at,
      source: row.source as RevisionSource,
      message: row.message,
      summary: {
        added: Number(row.added_count),
        modified: Number(row.modified_count),
        removed: Number(row.removed_count),
      },
      changes: parseJsonColumn<TaskDiffEntry[]>(row.changes_json) ?? [],
      taskCount: Number(row.task_count),
      tasks: parseJsonColumn<ScheduleTask[]>(row.snapshot_json) ?? [],
    };
  }

  restoreUserRevision(
    userId: string,
    seq: number,
  ): { tasks: ScheduleTask[]; revision: TaskRevision | null } {
    const target = this.getUserRevision(userId, seq);
    if (!target?.tasks) {
      throw new ServiceError('REVISION_NOT_FOUND', `Revision #${seq} not found`, 404);
    }
    const restored = this.writeUserTasks(userId, target.tasks, {
      source: 'rollback',
      message: `Restore to revision #${seq}`,
    });
    const latest = this.listUserRevisions(userId, 1)[0] ?? null;
    return { tasks: restored, revision: latest };
  }

  countUserTasks(userId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM tasks WHERE user_id = ?')
      .get(userId) as { cnt: number } | undefined;
    return Number(row?.cnt ?? 0);
  }

  getLatestUserRevisionSeq(userId: string): number {
    const row = this.db
      .prepare('SELECT MAX(seq) AS max_seq FROM task_revisions WHERE user_id = ?')
      .get(userId) as { max_seq: number | null } | undefined;
    return Number(row?.max_seq ?? 0);
  }

  listUserRevisionsSince(
    userId: string,
    sinceSeqOrIso: string,
    limit: number = 50,
  ): TaskRevision[] {
    const safeLimit = Math.max(1, Math.min(MAX_REVISIONS_PER_USER, Math.trunc(limit)));
    const trimmed = sinceSeqOrIso.trim();
    const isSeq = /^\d+$/.test(trimmed);
    const rows = (
      isSeq
        ? this.db
            .prepare(
              `SELECT seq, source, message, added_count, modified_count, removed_count,
                      changes_json, task_count, created_at
               FROM task_revisions
               WHERE user_id = ? AND seq > ?
               ORDER BY seq ASC
               LIMIT ?`,
            )
            .all(userId, Number(trimmed), safeLimit)
        : this.db
            .prepare(
              `SELECT seq, source, message, added_count, modified_count, removed_count,
                      changes_json, task_count, created_at
               FROM task_revisions
               WHERE user_id = ? AND created_at > ?
               ORDER BY seq ASC
               LIMIT ?`,
            )
            .all(userId, trimmed, safeLimit)
    ) as Array<{
      seq: number;
      source: string;
      message: string;
      added_count: number;
      modified_count: number;
      removed_count: number;
      changes_json: string;
      task_count: number;
      created_at: string;
    }>;

    return rows.map((row) => ({
      seq: Number(row.seq),
      createdAt: row.created_at,
      source: row.source as RevisionSource,
      message: row.message,
      summary: {
        added: Number(row.added_count),
        modified: Number(row.modified_count),
        removed: Number(row.removed_count),
      },
      changes: parseJsonColumn<TaskDiffEntry[]>(row.changes_json) ?? [],
      taskCount: Number(row.task_count),
    }));
  }

  private getUserAttachmentsDir(userId: string): string {
    return path.join(path.dirname(this.dbPath), 'attachments', userId);
  }

  createShare(userId: string, snapshot: Omit<ShareSnapshotPayload, 'id'>): ShareSnapshotPayload {
    const id = `shr_${randomBytes(9).toString('base64url')}`;
    const createdAt = snapshot.createdAt || new Date().toISOString();
    const record: ShareSnapshotPayload = {
      ...snapshot,
      id,
      createdAt,
    };
    this.db
      .prepare(
        `INSERT INTO shares (id, user_id, title, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, userId, record.title, JSON.stringify(record), createdAt);
    return record;
  }

  getShare(shareId: string): ShareSnapshotPayload | null {
    const trimmed = shareId.trim();
    if (!trimmed) return null;
    const row = this.db.prepare('SELECT payload_json FROM shares WHERE id = ?').get(trimmed) as
      | { payload_json: string }
      | undefined;
    if (!row?.payload_json) return null;
    return parseJsonColumn<ShareSnapshotPayload>(row.payload_json) ?? null;
  }

  forUser(userId: string, source: RevisionSource = 'api'): UserTaskStore {
    return {
      userId,
      filePath: this.dbPath,
      readTasks: async () => this.readUserTasks(userId),
      writeTasks: async (tasks) => this.writeUserTasks(userId, tasks, { source }),
      readMilestoneSkills: async () => this.readUserMilestoneSkills(userId),
      writeMilestoneSkills: async (configs) => this.writeUserMilestoneSkills(userId, configs),
      countTasks: () => this.countUserTasks(userId),
      getLatestRevisionSeq: () => this.getLatestUserRevisionSeq(userId),
      listRevisionsSince: (since, limit) => this.listUserRevisionsSince(userId, since, limit),
      listRevisions: (limit) => this.listUserRevisions(userId, limit),
      getRevision: (seq) => this.getUserRevision(userId, seq),
      restoreRevision: (seq) => this.restoreUserRevision(userId, seq),
      saveAttachment: async ({ name, mimeType, bytes }) => {
        const dir = this.getUserAttachmentsDir(userId);
        await mkdir(dir, { recursive: true });
        const id = `att-${createTaskId().slice(0, 12)}`;
        const safeName = sanitizeAttachmentFileName(name);
        const storageFileName = `${id}-${safeName}`;
        await writeFile(path.join(dir, storageFileName), bytes);
        return {
          id,
          name: safeName,
          mimeType: mimeType || 'application/octet-stream',
          size: bytes.length,
          url: `/api/v1/attachments/${encodeURIComponent(storageFileName)}`,
          storageFileName,
          createdAt: new Date().toISOString(),
        };
      },
      readAttachmentBytes: async (fileName) => {
        const base = path.basename(fileName);
        if (!base || base !== fileName || base.includes('..')) {
          return null;
        }
        try {
          return await readFile(path.join(this.getUserAttachmentsDir(userId), base));
        } catch {
          return null;
        }
      },
    };
  }
}
