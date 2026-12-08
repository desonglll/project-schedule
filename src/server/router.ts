import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import type {
  ActiveTaskStatus,
  ScheduleTask,
  TaskAttachment,
  TaskFilter,
  TaskStatus,
  TaskSubtask,
} from '../domain/task.ts';
import {
  isActiveTaskStatus,
  isTaskStatus,
  parseScheduleTaskArray,
  parseTaskAttachments,
  parseTaskSubtasks,
} from '../domain/validators.ts';
import { FileTaskStore, getDefaultDataDir, inspectDataFileLocation } from './fileStore.ts';
import { buildOpenApiSpec, renderApiDocsHtml } from './openapi.ts';
import { ScheduleService, ServiceError } from './service.ts';

function expectRecord(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ServiceError('VALIDATION_ERROR', '请求体必须是 JSON 对象', 400);
  }
  return input as Record<string, unknown>;
}

function parseCreateTaskBody(input: unknown): {
  title: string;
  deadline?: string;
  status?: ActiveTaskStatus;
  jumpToFront?: boolean;
  details?: string;
  subtasks?: TaskSubtask[];
  attachments?: TaskAttachment[];
} {
  const obj = expectRecord(input);
  if (typeof obj.title !== 'string' || !obj.title.trim()) {
    throw new ServiceError('VALIDATION_ERROR', '标题不能为空', 400);
  }
  if (obj.deadline !== undefined && (typeof obj.deadline !== 'string' || !obj.deadline.trim())) {
    throw new ServiceError('VALIDATION_ERROR', '截止时间不能为空', 400);
  }
  if (obj.status !== undefined && !isActiveTaskStatus(obj.status)) {
    throw new ServiceError('VALIDATION_ERROR', '状态必须是 todo 或 in_progress', 400);
  }
  if (obj.jumpToFront !== undefined && typeof obj.jumpToFront !== 'boolean') {
    throw new ServiceError('VALIDATION_ERROR', 'jumpToFront 必须是布尔值', 400);
  }
  if (obj.details !== undefined && typeof obj.details !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'details 必须是字符串', 400);
  }
  let subtasks: TaskSubtask[] | undefined;
  if (obj.subtasks !== undefined) {
    const res = parseTaskSubtasks(obj.subtasks);
    if (!res.ok) {
      throw new ServiceError('VALIDATION_ERROR', res.error, 400);
    }
    subtasks = res.data;
  }
  let attachments: TaskAttachment[] | undefined;
  if (obj.attachments !== undefined) {
    const res = parseTaskAttachments(obj.attachments);
    if (!res.ok) {
      throw new ServiceError('VALIDATION_ERROR', res.error, 400);
    }
    attachments = res.data;
  }
  return {
    title: obj.title,
    deadline: obj.deadline,
    status: obj.status,
    jumpToFront: obj.jumpToFront,
    details: obj.details,
    subtasks,
    attachments,
  };
}

function parseUpdateTaskBody(input: unknown): {
  title?: string;
  deadline?: string;
  status?: TaskStatus;
  details?: string;
  subtasks?: TaskSubtask[];
  attachments?: TaskAttachment[];
} {
  const obj = expectRecord(input);
  if (obj.title !== undefined && (typeof obj.title !== 'string' || !obj.title.trim())) {
    throw new ServiceError('VALIDATION_ERROR', '标题不能为空', 400);
  }
  if (obj.deadline !== undefined && (typeof obj.deadline !== 'string' || !obj.deadline.trim())) {
    throw new ServiceError('VALIDATION_ERROR', '截止时间不能为空', 400);
  }
  if (obj.status !== undefined && !isTaskStatus(obj.status)) {
    throw new ServiceError('VALIDATION_ERROR', '状态必须是 todo / in_progress / done', 400);
  }
  if (obj.details !== undefined && typeof obj.details !== 'string') {
    throw new ServiceError('VALIDATION_ERROR', 'details 必须是字符串', 400);
  }
  let subtasks: TaskSubtask[] | undefined;
  if (obj.subtasks !== undefined) {
    const res = parseTaskSubtasks(obj.subtasks);
    if (!res.ok) {
      throw new ServiceError('VALIDATION_ERROR', res.error, 400);
    }
    subtasks = res.data;
  }
  let attachments: TaskAttachment[] | undefined;
  if (obj.attachments !== undefined) {
    const res = parseTaskAttachments(obj.attachments);
    if (!res.ok) {
      throw new ServiceError('VALIDATION_ERROR', res.error, 400);
    }
    attachments = res.data;
  }
  if (
    obj.title === undefined &&
    obj.deadline === undefined &&
    obj.status === undefined &&
    obj.details === undefined &&
    subtasks === undefined &&
    attachments === undefined
  ) {
    throw new ServiceError(
      'VALIDATION_ERROR',
      '至少需要提供一个要更新的字段（title / deadline / status / details / subtasks / attachments）',
      400,
    );
  }
  return {
    title: obj.title as string | undefined,
    deadline: obj.deadline as string | undefined,
    status: obj.status as TaskStatus | undefined,
    details: obj.details as string | undefined,
    subtasks,
    attachments,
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

function parseSetStatusBody(input: unknown): { status: TaskStatus } {
  const obj = expectRecord(input);
  if (!isTaskStatus(obj.status)) {
    throw new ServiceError('VALIDATION_ERROR', '状态必须是 todo / in_progress / done', 400);
  }
  return { status: obj.status };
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

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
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

export function createScheduleServer(options: { dataFile?: string; webDir?: string } = {}): {
  server: Server;
  service: ScheduleService;
  webDir: string | undefined;
} {
  const store = new FileTaskStore(options.dataFile);
  const service = new ScheduleService(store);
  const webDir = resolveWebDistDir(options.webDir);

  const server = createServer(async (req, res) => {
    try {
      const method = req.method ?? 'GET';
      if (method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type,Authorization',
        });
        res.end();
        return;
      }

      const host = req.headers.host ?? '127.0.0.1:3456';
      const url = new URL(req.url ?? '/', `http://${host}`);
      const pathname = url.pathname.replace(/\/+$/, '') || '/';

      if (method === 'GET' && pathname === '/health') {
        sendJson(res, 200, {
          ok: true,
          timestamp: new Date().toISOString(),
          dataFile: store.filePath,
          defaultDataFile: store.defaultFilePath,
          storageSource: store.source,
        });
        return;
      }

      if (method === 'GET' && pathname === '/openapi.json') {
        sendJson(res, 200, buildOpenApiSpec(`http://${host}`));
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

      if (method === 'GET' && pathname === '/api/v1/stats') {
        const stats = await service.getStats();
        sendJson(res, 200, { stats });
        return;
      }

      if (pathname === '/api/v1/storage') {
        if (method === 'GET') {
          const inspected = await inspectDataFileLocation(
            store.source === 'flag' ? store.filePath : undefined,
          );
          sendJson(res, 200, {
            ...inspected,
            dataFile: store.filePath,
            source: store.source,
          });
          return;
        }
        if (method === 'PUT') {
          const body = parseUpdateStorageBody(await readJsonBody(req));
          const switched = await store.switchStorageLocation(body.dataFile, {
            migrate: body.migrate ?? true,
            persistConfig: !options.dataFile,
          });
          sendJson(res, 200, {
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
        const attachment = await store.saveAttachment({
          name: body.name,
          mimeType: body.mimeType ?? 'application/octet-stream',
          bytes,
        });
        sendJson(res, 201, { attachment });
        return;
      }

      const attachmentGetMatch = /^\/api\/v1\/attachments\/([^/]+)$/.exec(pathname);
      if (method === 'GET' && attachmentGetMatch) {
        const fileName = decodeURIComponent(attachmentGetMatch[1] ?? '');
        const bytes = await store.readAttachmentBytes(fileName);
        if (!bytes) {
          sendJson(res, 404, {
            error: { code: 'ATTACHMENT_NOT_FOUND', message: `附件不存在：${fileName}` },
          });
          return;
        }
        const ext = path.extname(fileName).toLowerCase();
        const contentType = STATIC_MIME_TYPES[ext] ?? 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': contentType,
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=31536000, immutable',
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
          const tasks = await service.listTasks({
            filter: filter ?? undefined,
            status: status ?? undefined,
            queued,
            q,
          });
          sendJson(res, 200, { tasks, count: tasks.length, dataFile: store.filePath });
          return;
        }

        if (method === 'POST') {
          const body = parseCreateTaskBody(await readJsonBody(req));
          const task = await service.createTask(body);
          sendJson(res, 201, { task });
          return;
        }
      }

      if (method === 'POST' && pathname === '/api/v1/tasks/clear-completed') {
        const result = await service.clearCompleted();
        sendJson(res, 200, result);
        return;
      }

      if (method === 'PUT' && pathname === '/api/v1/tasks/sync') {
        const body = parseSyncTasksBody(await readJsonBody(req));
        const tasks = await service.replaceAllTasks(body.tasks);
        sendJson(res, 200, { tasks, count: tasks.length, dataFile: store.filePath });
        return;
      }

      const taskActionMatch = /^\/api\/v1\/tasks\/([^/]+)(?:\/([^/]+))?$/.exec(pathname);
      if (taskActionMatch) {
        const taskId = decodeURIComponent(taskActionMatch[1] ?? '');
        const action = taskActionMatch[2];

        if (!action) {
          if (method === 'GET') {
            const task = await service.getTask(taskId);
            sendJson(res, 200, { task });
            return;
          }
          if (method === 'PATCH') {
            const body = parseUpdateTaskBody(await readJsonBody(req));
            const task = await service.updateTask(taskId, body);
            sendJson(res, 200, { task });
            return;
          }
          if (method === 'DELETE') {
            const deleted = await service.deleteTask(taskId);
            sendJson(res, 200, { deleted });
            return;
          }
        }

        if (method === 'POST' && action === 'status') {
          const body = parseSetStatusBody(await readJsonBody(req));
          const task = await service.setTaskStatus(taskId, body.status);
          sendJson(res, 200, { task });
          return;
        }

        if (method === 'POST' && action === 'toggle') {
          const task = await service.toggleTask(taskId);
          sendJson(res, 200, { task });
          return;
        }

        if (method === 'POST' && action === 'jump') {
          const body = parseJumpBody(await readJsonBody(req));
          const task = await service.jumpTask(taskId, body.position ?? 0);
          sendJson(res, 200, { task });
          return;
        }

        if (method === 'POST' && action === 'release') {
          const task = await service.releaseTask(taskId);
          sendJson(res, 200, { task });
          return;
        }

        if (method === 'POST' && action === 'move') {
          const body = parseMoveBody(await readJsonBody(req));
          const task = await service.moveTask(taskId, body.delta);
          sendJson(res, 200, { task });
          return;
        }
      }

      if (method === 'GET' && !pathname.startsWith('/api/')) {
        if (await tryServeWebAsset(webDir, pathname, res)) {
          return;
        }
      }

      sendJson(res, 404, {
        error: { code: 'NOT_FOUND', message: `未找到路由：${method} ${pathname}` },
      });
    } catch (error) {
      if (error instanceof ServiceError) {
        sendJson(res, error.statusCode, {
          error: { code: error.code, message: error.message, details: error.details },
        });
        return;
      }
      sendJson(res, 500, {
        error: {
          code: 'INTERNAL_ERROR',
          message: error instanceof Error ? error.message : '服务器内部错误',
        },
      });
    }
  });

  return { server, service, webDir };
}
