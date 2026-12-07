import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { z } from 'zod';
import { isValidDeadline, normalizeDeadlineInput } from '../domain/deadline.ts';
import { TASK_STATUSES, type TaskFilter, type TaskStatus } from '../domain/task.ts';
import { FileTaskStore, inspectDataFileLocation } from './fileStore.ts';
import { buildOpenApiSpec, renderApiDocsHtml } from './openapi.ts';
import { ScheduleService, ServiceError } from './service.ts';

const taskAttachmentBodySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  mimeType: z.string().min(1),
  size: z.number().int().nonnegative(),
  url: z.string().min(1),
  storageFileName: z.string().min(1).optional(),
  dataUrl: z.string().optional(),
  createdAt: z.string().min(1),
});

const createTaskBodySchema = z.object({
  title: z.string().min(1, '标题不能为空'),
  deadline: z.string().min(1, '截止时间不能为空'),
  status: z.enum(['todo', 'in_progress']).optional(),
  jumpToFront: z.boolean().optional(),
  details: z.string().optional(),
  attachments: z.array(taskAttachmentBodySchema).optional(),
});

const updateTaskBodySchema = z
  .object({
    title: z.string().min(1).optional(),
    deadline: z.string().min(1).optional(),
    status: z.enum(TASK_STATUSES).optional(),
    details: z.string().optional(),
    attachments: z.array(taskAttachmentBodySchema).optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.deadline !== undefined ||
      data.status !== undefined ||
      data.details !== undefined ||
      data.attachments !== undefined,
    '至少需要提供一个要更新的字段（title / deadline / status / details / attachments）',
  );

const uploadAttachmentBodySchema = z.object({
  name: z.string().min(1),
  mimeType: z.string().min(1).optional(),
  dataBase64: z.string().min(1),
});

const setStatusBodySchema = z.object({
  status: z.enum(TASK_STATUSES),
});

const jumpBodySchema = z.object({
  position: z.number().int().nonnegative().optional(),
});

const moveBodySchema = z.object({
  delta: z.union([z.literal(-1), z.literal(1)]),
});

const syncTasksBodySchema = z.object({
  tasks: z.array(
    z.object({
      id: z.string().min(1),
      title: z.string().min(1),
      deadline: z
        .string()
        .refine(isValidDeadline, 'Invalid deadline')
        .transform((value) => normalizeDeadlineInput(value)),
      status: z.enum(TASK_STATUSES),
      previousActiveStatus: z.enum(['todo', 'in_progress']),
      queueOrder: z.number().int().nonnegative().nullable(),
      details: z.string().optional(),
      attachments: z.array(taskAttachmentBodySchema).optional(),
      createdAt: z.string().min(1),
      updatedAt: z.string().min(1),
      completedAt: z.string().nullable(),
    }),
  ),
});

const updateStorageBodySchema = z.object({
  dataFile: z.string().nullable(),
  migrate: z.boolean().optional(),
});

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

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ServiceError('VALIDATION_ERROR', '请求参数校验失败', 400, result.error.flatten());
  }
  return result.data;
}

export function createScheduleServer(options: { dataFile?: string; webDir?: string } = {}): {
  server: Server;
  service: ScheduleService;
} {
  const store = new FileTaskStore(options.dataFile);
  const service = new ScheduleService(store);
  const webDir = options.webDir ?? path.resolve(process.cwd(), 'dist');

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
          const body = parseOrThrow(updateStorageBodySchema, await readJsonBody(req));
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
        const body = parseOrThrow(uploadAttachmentBodySchema, await readJsonBody(req));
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
          const body = parseOrThrow(createTaskBodySchema, await readJsonBody(req));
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
        const body = parseOrThrow(syncTasksBodySchema, await readJsonBody(req));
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
            const body = parseOrThrow(updateTaskBodySchema, await readJsonBody(req));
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
          const body = parseOrThrow(setStatusBodySchema, await readJsonBody(req));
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
          const body = parseOrThrow(jumpBodySchema, await readJsonBody(req));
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
          const body = parseOrThrow(moveBodySchema, await readJsonBody(req));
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

  return { server, service };
}
