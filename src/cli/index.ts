import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  buildMarkdownExportBundle,
  parseScheduleFromMarkdown,
} from '../domain/markdownSchedule.ts';
import { normalizeQueueOrders } from '../domain/scheduleSort.ts';
import type { ScheduleTask, TaskFilter, TaskStatus } from '../domain/task.ts';
import { APP_NAME, APP_VERSION, CLI_NAME } from '../domain/version.ts';
import { FileTaskStore, inspectDataFileLocation } from '../server/fileStore.ts';
import { startScheduleServer } from '../server/index.ts';
import { buildOpenApiSpec } from '../server/openapi.ts';
import { ScheduleService, type ScheduleStats, ServiceError } from '../server/service.ts';
import {
  getDaemonLogFilePath,
  getServerDaemonStatus,
  openUrlInBrowser,
  readDaemonLogTail,
  startServerDaemon,
  stopServerDaemon,
} from './daemon.ts';
import { CLI_HELP_TEXT, formatStatsText, formatTaskLine, formatTaskList } from './formatters.ts';
import { performSelfUpdate } from './selfUpdate.ts';

interface CliRuntime {
  json: boolean;
  dataFile?: string;
  apiUrl?: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

async function callRemoteApi<T>(apiUrl: string, endpoint: string, init?: RequestInit): Promise<T> {
  const base = apiUrl.replace(/\/+$/, '');
  const response = await fetch(`${base}${endpoint}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const payload = (await response.json()) as { error?: { code?: string; message?: string } } & T;
  if (!response.ok) {
    throw new ServiceError(
      payload.error?.code ?? 'API_ERROR',
      payload.error?.message ?? `HTTP ${response.status}`,
      response.status,
    );
  }
  return payload;
}

function requireArg(value: string | undefined, label: string): string {
  if (!value?.trim()) {
    throw new ServiceError('MISSING_ARGUMENT', `缺少必要参数：${label}`, 400);
  }
  return value.trim();
}

export async function runCli(
  argv: string[],
  io: { stdout?: (text: string) => void; stderr?: (text: string) => void } = {},
): Promise<number> {
  const stdout = io.stdout ?? ((text: string) => console.log(text));
  const stderr = io.stderr ?? ((text: string) => console.error(text));

  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: false,
      options: {
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
        check: { type: 'boolean' },
        force: { type: 'boolean', short: 'f' },
        target: { type: 'string' },
        repo: { type: 'string' },
        json: { type: 'boolean' },
        data: { type: 'string' },
        api: { type: 'string' },
        filter: { type: 'string' },
        status: { type: 'string' },
        queued: { type: 'boolean' },
        q: { type: 'string' },
        deadline: { type: 'string', short: 'd' },
        title: { type: 'string', short: 't' },
        jump: { type: 'boolean', short: 'j' },
        position: { type: 'string', short: 'p' },
        out: { type: 'string', short: 'o' },
        replace: { type: 'boolean' },
        daemon: { type: 'boolean', short: 'D' },
        open: { type: 'boolean' },
        stop: { type: 'boolean' },
        web: { type: 'string' },
        port: { type: 'string' },
        host: { type: 'string' },
      },
    });
  } catch (error) {
    stderr(error instanceof Error ? error.message : '参数解析失败');
    return 1;
  }

  const values = parsed.values;
  const positionals = parsed.positionals;
  const command = positionals[0] ?? (values.daemon || values.stop ? 'serve' : undefined);

  if (values.version || command === 'version') {
    stdout(
      values.json
        ? JSON.stringify({ name: CLI_NAME, package: APP_NAME, version: APP_VERSION })
        : `${CLI_NAME} v${APP_VERSION}`,
    );
    return 0;
  }

  if (values.help || !command || command === 'help') {
    stdout(CLI_HELP_TEXT);
    return 0;
  }

  const runtime: CliRuntime = {
    json: Boolean(values.json),
    dataFile: typeof values.data === 'string' ? values.data : undefined,
    apiUrl:
      typeof values.api === 'string'
        ? values.api
        : process.env.SCHEDULE_API_URL?.trim() || undefined,
    stdout,
    stderr,
  };

  if (command === 'serve') {
    const sub = positionals[1]?.toLowerCase();
    const port = typeof values.port === 'string' ? Number(values.port) : undefined;
    const host = typeof values.host === 'string' ? values.host : undefined;
    const webDir = typeof values.web === 'string' ? values.web : undefined;
    const shouldOpen = Boolean(values.open);

    if (sub === 'status') {
      const status = await getServerDaemonStatus();
      stdout(
        runtime.json
          ? JSON.stringify(status, null, 2)
          : status.running
            ? [
                `Status:    running (PID ${status.pid})`,
                `Web UI:    ${status.url}/`,
                `Data file: ${status.dataFile ?? ''}`,
                `Log file:  ${status.logFile}`,
              ].join('\n')
            : `Status:    stopped\nLog file:  ${status.logFile}`,
      );
      return 0;
    }

    if (sub === 'stop' || values.stop) {
      const res = await stopServerDaemon();
      stdout(
        runtime.json
          ? JSON.stringify(res, null, 2)
          : res.stopped
            ? `已停止后台服务（PID ${res.pid}）`
            : '当前没有运行中的后台服务',
      );
      return 0;
    }

    if (sub === 'logs') {
      const tail = await readDaemonLogTail(40);
      stdout(
        runtime.json
          ? JSON.stringify({ logFile: getDaemonLogFilePath(), tail }, null, 2)
          : tail || `暂无日志（${getDaemonLogFilePath()}）`,
      );
      return 0;
    }

    if (sub === 'restart') {
      await stopServerDaemon();
      const started = await startServerDaemon({
        port,
        host,
        dataFile: runtime.dataFile,
        webDir,
        open: shouldOpen,
      });
      stdout(
        runtime.json
          ? JSON.stringify(started, null, 2)
          : [
              `Project Schedule daemon restarted (PID ${started.pid})`,
              `Web UI:    ${started.url}/`,
              `Data file: ${started.dataFile}`,
              `Log file:  ${started.logFile}`,
            ].join('\n'),
      );
      return 0;
    }

    if ((values.daemon || sub === 'start') && process.env.SCHEDULE_DAEMON_CHILD !== '1') {
      const res = await startServerDaemon({
        port,
        host,
        dataFile: runtime.dataFile,
        webDir,
        open: shouldOpen,
      });
      stdout(
        runtime.json
          ? JSON.stringify(res, null, 2)
          : [
              res.alreadyRunning
                ? `Project Schedule already running${res.pid ? ` (PID ${res.pid})` : ''}`
                : `Project Schedule daemon started (PID ${res.pid})`,
              `Web UI:    ${res.url}/`,
              `Data file: ${res.dataFile}`,
              `Log file:  ${res.logFile}`,
              'Stop:      sch serve stop',
            ].join('\n'),
      );
      return 0;
    }

    startScheduleServer({
      port,
      host,
      dataFile: runtime.dataFile,
      webDir,
    });
    if (shouldOpen) {
      openUrlInBrowser(
        `http://${host ?? process.env.HOST ?? '127.0.0.1'}:${port ?? Number(process.env.PORT ?? 3456)}`,
      );
    }
    return 0;
  }

  if (command === 'openapi') {
    const serverUrl = runtime.apiUrl ?? 'http://127.0.0.1:3456';
    const specJson = `${JSON.stringify(buildOpenApiSpec(serverUrl), null, 2)}\n`;
    if (typeof values.out === 'string' && values.out.trim()) {
      const outPath = path.resolve(values.out.trim());
      await writeFile(outPath, specJson, 'utf8');
      stdout(
        runtime.json
          ? JSON.stringify({ ok: true, outPath })
          : `OpenAPI 3.1.0 规范已写入：${outPath}`,
      );
    } else {
      stdout(specJson.trimEnd());
    }
    return 0;
  }

  const service = new ScheduleService(new FileTaskStore(runtime.dataFile));
  const emit = (data: unknown, text: string) => {
    runtime.stdout(runtime.json ? JSON.stringify(data, null, 2) : text);
  };

  try {
    switch (command) {
      case 'list': {
        const filter =
          typeof values.filter === 'string' ? (values.filter as TaskFilter) : undefined;
        const status =
          typeof values.status === 'string' ? (values.status as TaskStatus) : undefined;
        const queued = values.queued ? true : undefined;
        const q = typeof values.q === 'string' ? values.q : undefined;

        let tasks: ScheduleTask[];
        if (runtime.apiUrl) {
          const params = new URLSearchParams();
          if (filter) params.set('filter', filter);
          if (status) params.set('status', status);
          if (queued !== undefined) params.set('queued', String(queued));
          if (q) params.set('q', q);
          const query = params.toString();
          const res = await callRemoteApi<{ tasks: ScheduleTask[] }>(
            runtime.apiUrl,
            `/api/v1/tasks${query ? `?${query}` : ''}`,
          );
          tasks = res.tasks;
        } else {
          tasks = await service.listTasks({ filter, status, queued, q });
        }
        emit({ tasks, count: tasks.length }, formatTaskList(tasks));
        return 0;
      }

      case 'add': {
        const title = requireArg(
          positionals.slice(1).join(' ') || (typeof values.title === 'string' ? values.title : ''),
          'title',
        );
        const deadline = requireArg(
          typeof values.deadline === 'string' ? values.deadline : undefined,
          '--deadline',
        );
        const status =
          typeof values.status === 'string' ? (values.status as 'todo' | 'in_progress') : undefined;
        const jumpToFront = Boolean(values.jump);

        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(runtime.apiUrl, '/api/v1/tasks', {
                method: 'POST',
                body: JSON.stringify({ title, deadline, status, jumpToFront }),
              })
            ).task
          : await service.createTask({ title, deadline, status, jumpToFront });

        emit({ task }, `已创建：${formatTaskLine(task)}`);
        return 0;
      }

      case 'get': {
        const id = requireArg(positionals[1], 'id');
        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}`,
              )
            ).task
          : await service.getTask(id);
        emit({ task }, formatTaskLine(task));
        return 0;
      }

      case 'self-update':
      case 'upgrade':
      case 'update': {
        const hasTaskPatchFlags =
          typeof values.title === 'string' ||
          typeof values.deadline === 'string' ||
          typeof values.status === 'string';
        const firstArg = positionals[1];
        const looksLikeVersionTag =
          typeof firstArg === 'string' && /^v?\d+\.\d+\.\d+/.test(firstArg);

        // Backward compatibility: `sch update <taskId> --title/--deadline/--status` edits a task
        if (command === 'update' && firstArg && !looksLikeVersionTag && hasTaskPatchFlags) {
          const id = requireArg(firstArg, 'id');
          const patch = {
            title: typeof values.title === 'string' ? values.title : undefined,
            deadline: typeof values.deadline === 'string' ? values.deadline : undefined,
            status: typeof values.status === 'string' ? (values.status as TaskStatus) : undefined,
          };
          const task = runtime.apiUrl
            ? (
                await callRemoteApi<{ task: ScheduleTask }>(
                  runtime.apiUrl,
                  `/api/v1/tasks/${encodeURIComponent(id)}`,
                  { method: 'PATCH', body: JSON.stringify(patch) },
                )
              ).task
            : await service.updateTask(id, patch);
          emit({ task }, `已更新：${formatTaskLine(task)}`);
          return 0;
        }

        const targetVersion =
          typeof values.target === 'string'
            ? values.target
            : looksLikeVersionTag
              ? firstArg
              : undefined;
        const result = await performSelfUpdate({
          checkOnly: Boolean(values.check),
          force: Boolean(values.force),
          targetVersion,
          repo: typeof values.repo === 'string' ? values.repo : undefined,
          installPath: typeof values.out === 'string' ? values.out : undefined,
        });

        let summary: string;
        if (result.checkedOnly) {
          summary = result.upToDate
            ? `当前已是最新版本 v${result.currentVersion}`
            : `发现新版本：v${result.currentVersion} -> v${result.latestVersion}\n运行 \`${CLI_NAME} update\` 即可升级（${result.releaseUrl}）`;
        } else if (result.updated) {
          summary = `已更新 ${CLI_NAME}：v${result.currentVersion} -> v${result.latestVersion}\n安装路径：${result.binaryPath}`;
        } else {
          summary = `当前已是最新版本 v${result.currentVersion}（如需强制重装可加 --force）`;
        }

        emit(result, summary);
        return 0;
      }

      case 'edit': {
        const id = requireArg(positionals[1], 'id');
        const patch = {
          title: typeof values.title === 'string' ? values.title : undefined,
          deadline: typeof values.deadline === 'string' ? values.deadline : undefined,
          status: typeof values.status === 'string' ? (values.status as TaskStatus) : undefined,
        };
        if (!patch.title && !patch.deadline && !patch.status) {
          throw new ServiceError(
            'MISSING_ARGUMENT',
            '请至少指定 --title / --deadline / --status 之一',
            400,
          );
        }
        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}`,
                { method: 'PATCH', body: JSON.stringify(patch) },
              )
            ).task
          : await service.updateTask(id, patch);
        emit({ task }, `已更新：${formatTaskLine(task)}`);
        return 0;
      }

      case 'status': {
        const id = requireArg(positionals[1], 'id');
        const status = requireArg(positionals[2], 'status (todo|in_progress|done)') as TaskStatus;
        if (status !== 'todo' && status !== 'in_progress' && status !== 'done') {
          throw new ServiceError('VALIDATION_ERROR', '状态必须是 todo / in_progress / done', 400);
        }
        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}/status`,
                { method: 'POST', body: JSON.stringify({ status }) },
              )
            ).task
          : await service.setTaskStatus(id, status);
        emit({ task }, `状态已变更：${formatTaskLine(task)}`);
        return 0;
      }

      case 'done':
      case 'reopen':
      case 'toggle': {
        const id = requireArg(positionals[1], 'id');
        let task: ScheduleTask;
        if (command === 'done') {
          task = runtime.apiUrl
            ? (
                await callRemoteApi<{ task: ScheduleTask }>(
                  runtime.apiUrl,
                  `/api/v1/tasks/${encodeURIComponent(id)}/status`,
                  { method: 'POST', body: JSON.stringify({ status: 'done' }) },
                )
              ).task
            : await service.setTaskStatus(id, 'done');
        } else {
          task = runtime.apiUrl
            ? (
                await callRemoteApi<{ task: ScheduleTask }>(
                  runtime.apiUrl,
                  `/api/v1/tasks/${encodeURIComponent(id)}/toggle`,
                  { method: 'POST' },
                )
              ).task
            : await service.toggleTask(id);
        }
        emit({ task }, `已更新：${formatTaskLine(task)}`);
        return 0;
      }

      case 'jump': {
        const id = requireArg(positionals[1], 'id');
        const position = typeof values.position === 'string' ? Number(values.position) : 0;
        if (!Number.isInteger(position) || position < 0) {
          throw new ServiceError('VALIDATION_ERROR', '--position 必须是非负整数', 400);
        }
        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}/jump`,
                { method: 'POST', body: JSON.stringify({ position }) },
              )
            ).task
          : await service.jumpTask(id, position);
        emit({ task }, `已插队：${formatTaskLine(task)}`);
        return 0;
      }

      case 'release': {
        const id = requireArg(positionals[1], 'id');
        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}/release`,
                { method: 'POST' },
              )
            ).task
          : await service.releaseTask(id);
        emit({ task }, `已恢复排期：${formatTaskLine(task)}`);
        return 0;
      }

      case 'move': {
        const id = requireArg(positionals[1], 'id');
        const direction = requireArg(positionals[2], 'direction (up|down)');
        const delta = direction === 'up' ? -1 : direction === 'down' ? 1 : null;
        if (delta === null) {
          throw new ServiceError('VALIDATION_ERROR', '方向必须是 up 或 down', 400);
        }
        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}/move`,
                { method: 'POST', body: JSON.stringify({ delta }) },
              )
            ).task
          : await service.moveTask(id, delta);
        emit({ task }, `顺位已调整：${formatTaskLine(task)}`);
        return 0;
      }

      case 'delete': {
        const id = requireArg(positionals[1], 'id');
        const deleted = runtime.apiUrl
          ? (
              await callRemoteApi<{ deleted: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}`,
                { method: 'DELETE' },
              )
            ).deleted
          : await service.deleteTask(id);
        emit({ deleted }, `已删除：${deleted.title}`);
        return 0;
      }

      case 'clear-completed': {
        const result = runtime.apiUrl
          ? await callRemoteApi<{ removedCount: number; tasks: ScheduleTask[] }>(
              runtime.apiUrl,
              '/api/v1/tasks/clear-completed',
              { method: 'POST' },
            )
          : await service.clearCompleted();
        emit(result, `已清理 ${result.removedCount} 条已完成任务`);
        return 0;
      }

      case 'path':
      case 'info':
      case 'where': {
        const sub = positionals[1];
        if (sub === 'set' || sub === 'reset') {
          const targetPath = sub === 'reset' ? null : requireArg(positionals[2], 'path');
          const migrate = true;
          if (runtime.apiUrl) {
            const res = await callRemoteApi<{
              dataFile: string;
              defaultDataFile: string;
              configFile: string;
              source: string;
              migrated: boolean;
              count: number;
            }>(runtime.apiUrl, '/api/v1/storage', {
              method: 'PUT',
              body: JSON.stringify({ dataFile: targetPath, migrate }),
            });
            emit(
              res,
              [
                `Data file updated: ${res.dataFile}`,
                `Source:            ${res.source}`,
                `Migrated tasks:    ${res.migrated ? 'yes' : 'no'}`,
              ].join('\n'),
            );
            return 0;
          }

          const store = new FileTaskStore(runtime.dataFile);
          const switched = await store.switchStorageLocation(targetPath, {
            migrate,
            persistConfig: true,
          });
          const payload = {
            dataFile: switched.dataFile,
            defaultDataFile: switched.defaultDataFile,
            configFile: switched.configFile,
            source: switched.source,
            migrated: switched.migrated,
            exists: true,
            taskCount: switched.tasks.length,
          };
          emit(
            payload,
            [
              `Data file updated: ${payload.dataFile}`,
              `Config file:       ${payload.configFile}`,
              `Source:            ${payload.source}`,
              `Migrated tasks:    ${payload.migrated ? 'yes' : 'no'}`,
              `Tasks:             ${payload.taskCount}`,
            ].join('\n'),
          );
          return 0;
        }

        if (runtime.apiUrl) {
          const storage = await callRemoteApi<{
            dataFile: string;
            defaultDataFile: string;
            configFile: string;
            source: string;
            exists: boolean;
            taskCount: number;
          }>(runtime.apiUrl, '/api/v1/storage');
          const info = { ...storage, apiUrl: runtime.apiUrl };
          emit(
            info,
            [
              `Data file: ${info.dataFile}`,
              `API URL:   ${info.apiUrl}`,
              `Source:    ${info.source}`,
              `Tasks:     ${info.taskCount}`,
            ].join('\n'),
          );
          return 0;
        }
        const info = await inspectDataFileLocation(runtime.dataFile);
        emit(
          info,
          [
            `Data file: ${info.dataFile}`,
            `Default:   ${info.defaultDataFile}`,
            `Config:    ${info.configFile}`,
            `Source:    ${info.source}`,
            `Exists:    ${info.exists ? `yes (${info.taskCount} tasks)` : 'no (will initialize on first command)'}`,
            'Set path:  sch path set <path>  |  sch path reset',
          ].join('\n'),
        );
        return 0;
      }

      case 'export': {
        const format = (positionals[1] ?? 'md').toLowerCase();
        if (format !== 'md' && format !== 'markdown') {
          throw new ServiceError('VALIDATION_ERROR', '仅支持导出格式：md / markdown', 400);
        }
        const tasks = runtime.apiUrl
          ? (await callRemoteApi<{ tasks: ScheduleTask[] }>(runtime.apiUrl, '/api/v1/tasks')).tasks
          : await service.listTasks();
        const bundle = buildMarkdownExportBundle(tasks);
        const rawOut = typeof values.out === 'string' ? values.out.trim() : '';

        if (!rawOut) {
          if (runtime.json) {
            runtime.stdout(
              JSON.stringify(
                {
                  markdown: bundle.markdown,
                  attachmentCount: bundle.attachments.length,
                },
                null,
                2,
              ),
            );
          } else {
            runtime.stdout(bundle.markdown.trimEnd());
          }
          return 0;
        }

        const resolvedOut = path.resolve(rawOut);
        const isMdFile = /\.(?:md|markdown)$/i.test(resolvedOut);
        const mdPath = isMdFile ? resolvedOut : path.join(resolvedOut, 'schedule.md');
        const outDir = path.dirname(mdPath);
        await mkdir(outDir, { recursive: true });
        await writeFile(mdPath, bundle.markdown, 'utf8');

        const copiedFiles: string[] = [];
        if (bundle.attachments.length > 0) {
          const attOutDir = path.join(outDir, 'attachments');
          await mkdir(attOutDir, { recursive: true });
          const sourceAttDir = service.store.getAttachmentsDir();
          for (const item of bundle.attachments) {
            const destPath = path.join(attOutDir, item.fileName);
            if (item.attachment.storageFileName) {
              const srcPath = path.join(
                sourceAttDir,
                path.basename(item.attachment.storageFileName),
              );
              try {
                await copyFile(srcPath, destPath);
                copiedFiles.push(destPath);
                continue;
              } catch {
                // Fall through to dataUrl decoding if file not found on disk
              }
            }
            const rawDataUrl =
              item.attachment.dataUrl ??
              (item.attachment.url.startsWith('data:') ? item.attachment.url : '');
            if (rawDataUrl) {
              const commaIdx = rawDataUrl.indexOf(',');
              if (commaIdx !== -1) {
                const body = rawDataUrl.slice(commaIdx + 1);
                const buf = rawDataUrl.slice(0, commaIdx).includes(';base64')
                  ? Buffer.from(body, 'base64')
                  : Buffer.from(decodeURIComponent(body), 'utf8');
                await writeFile(destPath, buf);
                copiedFiles.push(destPath);
              }
            }
          }
        }

        emit(
          { ok: true, markdownFile: mdPath, copiedAttachments: copiedFiles },
          `已导出 Markdown：${mdPath}${copiedFiles.length > 0 ? `（已复制 ${copiedFiles.length} 个附件至 ${path.join(outDir, 'attachments')}）` : ''}`,
        );
        return 0;
      }

      case 'import': {
        const format = (positionals[1] ?? 'md').toLowerCase();
        if (format !== 'md' && format !== 'markdown') {
          throw new ServiceError('VALIDATION_ERROR', '仅支持导入格式：md / markdown', 400);
        }
        const filePath = requireArg(positionals[2], 'markdown-file-path');
        const rawMd = await readFile(path.resolve(filePath), 'utf8');
        const parsed = parseScheduleFromMarkdown(rawMd);
        const replace = Boolean(values.replace);
        const existing = runtime.apiUrl
          ? (await callRemoteApi<{ tasks: ScheduleTask[] }>(runtime.apiUrl, '/api/v1/tasks')).tasks
          : await service.store.readTasks();
        const nextTasks = replace ? parsed : normalizeQueueOrders([...existing, ...parsed]);

        const saved = runtime.apiUrl
          ? (
              await callRemoteApi<{ tasks: ScheduleTask[] }>(runtime.apiUrl, '/api/v1/tasks/sync', {
                method: 'PUT',
                body: JSON.stringify({ tasks: nextTasks }),
              })
            ).tasks
          : await service.replaceAllTasks(nextTasks);

        emit(
          { importedCount: parsed.length, totalCount: saved.length, replaced: replace },
          `已从 Markdown ${replace ? '覆盖' : '追加'}导入 ${parsed.length} 条任务（当前共 ${saved.length} 条）`,
        );
        return 0;
      }

      case 'stats': {
        const stats = runtime.apiUrl
          ? (await callRemoteApi<{ stats: ScheduleStats }>(runtime.apiUrl, '/api/v1/stats')).stats
          : await service.getStats();
        emit({ stats }, formatStatsText(stats));
        return 0;
      }

      default:
        throw new ServiceError(
          'UNKNOWN_COMMAND',
          `未知命令：${command}（使用 --help 查看帮助）`,
          400,
        );
    }
  } catch (error) {
    if (error instanceof ServiceError) {
      if (runtime.json) {
        runtime.stderr(
          JSON.stringify({
            error: { code: error.code, message: error.message, details: error.details },
          }),
        );
      } else {
        runtime.stderr(`错误 [${error.code}]: ${error.message}`);
      }
      return 1;
    }
    const message = error instanceof Error ? error.message : '执行失败';
    runtime.stderr(
      runtime.json ? JSON.stringify({ error: { code: 'CLI_ERROR', message } }) : `错误: ${message}`,
    );
    return 1;
  }
}
